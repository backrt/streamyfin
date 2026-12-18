package expo.modules.gentvhomecontent

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Rect
import android.net.Uri
import android.os.SystemClock
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.max
import kotlin.math.min

internal object HomeContentStore {
  const val PREFIX = "com.gentv.tv.home"
  const val MAX_JSON = 64 * 1024
  private const val ORIGINAL_HOST_PACKAGE = "com.gentv.tv"
  private val HOME_CATEGORIES = listOf(
    Intent.CATEGORY_HOME,
    "android.intent.category.COMMON_HOME",
    "android.intent.category.HOME.CC",
  )
  private const val MAX_COVER = 2 * 1024 * 1024L
  private const val MAX_DOWNLOAD = 8 * 1024 * 1024L
  private const val MAX_AGE_MS = 24 * 60 * 60 * 1000L
  private const val ACTION_AGE_MS = 90_000L
  private const val LAUNCH_AGE_MS = 15_000L
  private const val MAX_TICKETS = 64
  private const val GRID_LIMIT = 9
  private const val ROW_LIMIT = 6
  private const val SNAPSHOT_TTL_SECONDS = 45
  private val coverKey = Regex("[a-f0-9]{64}-(portrait|wide)")
  private val ticketKey = Regex("[a-f0-9-]{36}")
  private val contentId = Regex("[a-zA-Z0-9_-]{1,80}")
  private val itemTypes = setOf("Movie", "Episode", "Series", "Season", "Video")

  private data class Ticket(val target: JSONObject?, val expires: Long)
  private data class CoverGrant(val callerPackage: String, val uri: Uri)
  private val actions = linkedMapOf<String, Ticket>()
  private val launches = linkedMapOf<String, Ticket>()
  private val grants = mutableSetOf<CoverGrant>()
  private var revision = 0
  private var loaded = false
  private var current: JSONObject? = null
  private var allowedCovers = emptySet<String>()
  @Volatile var invalidate: ((urgent: Boolean) -> Unit)? = null

  @Suppress("DEPRECATION")
  fun resolveTrustedHostPackage(context: Context, sendingUid: Int): String? {
    if (sendingUid <= 0) return null
    val manager = context.packageManager
    return try {
      val callerPackage = manager.getPackagesForUid(sendingUid)?.singleOrNull()
        ?.takeIf { it.isNotEmpty() } ?: return null
      val info = manager.getPackageInfo(callerPackage, 0)
      val app = info.applicationInfo ?: return null
      if (info.sharedUserId != null || app.uid != sendingUid || !app.enabled) return null

      // Some TV ROMs hide HOME handlers even while the original GenTV host is running.
      if (callerPackage == ORIGINAL_HOST_PACKAGE) return callerPackage

      for (category in HOME_CATEGORIES) {
        val home = Intent(Intent.ACTION_MAIN).addCategory(category)
        for (result in manager.queryIntentActivities(home, 0)) {
          val activity = result.activityInfo ?: continue
          val name = activity.name
          if (activity.packageName != callerPackage || !activity.exported || name.isNullOrEmpty()) continue

          val component = ComponentName(callerPackage, name)
          val enabledSetting = manager.getComponentEnabledSetting(component)
          if (enabledSetting == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
            (enabledSetting == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && activity.enabled)
          ) return callerPackage
        }
      }
      null
    } catch (_: PackageManager.NameNotFoundException) {
      null
    } catch (_: IllegalArgumentException) {
      null
    } catch (_: SecurityException) {
      null
    }
  }

  private fun folder(context: Context) = File(context.noBackupFilesDir, "gentv")
  private fun snapshotFile(context: Context) = AtomicFile(File(folder(context), "snapshot.json"))
  private fun coverFile(context: Context, key: String) = File(folder(context), "$key.jpg")

  @Synchronized
  fun beginUpdate(): Int = ++revision

  private fun read(context: Context): JSONObject? {
    if (!loaded) {
      loaded = true
      current = runCatching {
        snapshotFile(context).openRead().use { input ->
          if (input.channel.size() > MAX_JSON) return@use null
          JSONObject(input.readBytes().toString(Charsets.UTF_8))
        }
      }.getOrNull()
      allowedCovers = coverKeys(current)
    }
    val age = System.currentTimeMillis() - (current?.optLong("storedAt") ?: 0L)
    return current?.takeIf { age in 0 until MAX_AGE_MS }
  }

  private fun coverKeys(snapshot: JSONObject?): Set<String> = buildSet {
    for (template in listOf("grid", "row")) {
      val items = snapshot?.optJSONArray(template) ?: continue
      for (index in 0 until items.length()) {
        val key = items.optJSONObject(index)?.optString("coverKey").orEmpty()
        if (coverKey.matches(key)) add(key)
      }
    }
  }

  @Synchronized
  fun publish(context: Context, update: Int, json: String): Boolean {
    if (update != revision) return false
    val payload = runCatching { JSONObject(json) }.getOrNull() ?: return false
    if (!contentId.matches(payload.optString("userId"))) return false
    val grid = payload.optJSONArray("grid") ?: return false
    val row = payload.optJSONArray("row") ?: return false
    if (grid.length() !in 0..GRID_LIMIT || row.length() !in 0..ROW_LIMIT) return false

    payload.put("storedAt", System.currentTimeMillis())
    val bytes = payload.toString().toByteArray(Charsets.UTF_8)
    if (bytes.size > MAX_JSON) return false
    val previous = read(context)
    val changed = previous?.optJSONArray("grid")?.toString() != grid.toString()
    val file = snapshotFile(context)
    try {
      val output = file.startWrite()
      try {
        output.write(bytes)
        file.finishWrite(output)
      } catch (error: IOException) {
        file.failWrite(output)
        throw error
      }
    } catch (_: IOException) {
      return false
    }
    current = payload
    allowedCovers = coverKeys(payload)
    for (grant in grants.toList()) {
      if (grant.uri.lastPathSegment !in allowedCovers) revoke(context, grant)
    }
    folder(context).listFiles()?.forEach {
      if (it.extension == "jpg" && it.nameWithoutExtension !in allowedCovers) it.delete()
    }
    if (changed) invalidate?.invoke(false)
    return true
  }

  @Synchronized
  fun clear(context: Context) {
    ++revision
    val hadContent = current != null || actions.isNotEmpty() || launches.isNotEmpty()
    loaded = true
    current = null
    allowedCovers = emptySet()
    actions.clear()
    launches.clear()
    snapshotFile(context).delete()
    releaseGrants(context)
    folder(context).listFiles()?.forEach { it.delete() }
    if (hadContent) invalidate?.invoke(true)
  }

  @Synchronized
  fun releaseGrants(context: Context) {
    grants.toList().forEach { revoke(context, it) }
  }

  private fun revoke(context: Context, grant: CoverGrant) {
    grants.remove(grant)
    runCatching {
      context.revokeUriPermission(grant.callerPackage, grant.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
  }

  @Synchronized
  fun snapshot(context: Context, grid: Boolean, callerPackage: String): String {
    val stored = read(context)
    val userId = stored?.optString("userId").orEmpty()
    val source = stored?.optJSONArray(if (grid) "grid" else "row")
    val items = JSONArray()
    val seen = mutableSetOf<String>()
    if (source != null) {
      for (index in 0 until min(source.length(), if (grid) GRID_LIMIT else ROW_LIMIT)) {
        val item = source.optJSONObject(index) ?: continue
        val id = item.optString("id")
        val title = item.optString("title")
        val type = item.optString("type")
        if (!contentId.matches(id) || title.isBlank() || title.length > 80 || type !in itemTypes || !seen.add(id)) continue
        val route = JSONObject().put("id", id).put("type", type)
          .put("userId", userId)
        val seriesId = item.optString("seriesId")
        if (contentId.matches(seriesId)) route.put("seriesId", seriesId)
        val seasonIndex = item.optInt("seasonIndex", -1)
        if (seasonIndex >= 0) route.put("seasonIndex", seasonIndex)

        val destination = clickable(context, id, title, route)
        val subtitle = item.optString("subtitle")
        if (subtitle.isNotBlank() && subtitle.length <= 160) destination.put("subtitle", subtitle)
        val progress = item.optDouble("progress")
        if (progress in 0.0..1.0) destination.put("progress", progress)
        if (grid) {
          if (index in 1..2 && item.optBoolean("showCaption")) destination.put("showCaption", true)
          val group = item.optString("group")
          if (index >= 3 && group.isNotBlank() && group.length <= 24) destination.put("group", group)
        }

        val key = item.optString("coverKey")
        if (key in allowedCovers && coverFile(context, key).isFile) {
          val uri = Uri.Builder().scheme("content").authority(authority(context))
            .appendPath("v1").appendPath(key).build()
          if (grant(context, CoverGrant(callerPackage, uri))) {
            destination.put("image", uri.toString())
          }
        }
        items.put(destination)
      }
    }
    val hasMedia = items.length() > 0
    if (!hasMedia) {
      val image = if (grid) R.drawable.gentv_placeholder_portrait else R.drawable.gentv_placeholder_wide
      items.put(clickable(context, "open-app", context.getString(R.string.gentv_open_app), null)
        .put("image", "android.resource://" + context.packageName + "/" + image))
    }
    return JSONObject()
      .put("protocolMajor", 1)
      .put("snapshotId", UUID.randomUUID().toString())
      .put("template", if (grid) "media_grid" else "media_row")
      .put("title", "Streamyfin")
      .put("privacy", if (hasMedia) "personal" else "public")
      .put("ttlSeconds", SNAPSHOT_TTL_SECONDS)
      .put("items", items)
      .toString()
  }

  private fun grant(context: Context, grant: CoverGrant): Boolean {
    if (grant in grants) return true
    return runCatching {
      context.grantUriPermission(grant.callerPackage, grant.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      grants.add(grant)
    }.getOrDefault(false)
  }

  private fun clickable(context: Context, id: String, title: String, route: JSONObject?): JSONObject =
    JSONObject().put("id", id).put("title", title)
      .put("activity", context.packageName + "/" + HomeClickActivity::class.java.name)
      .put("actionId", issue(actions, route, ACTION_AGE_MS))

  private fun issue(tickets: MutableMap<String, Ticket>, target: JSONObject?, maxAge: Long): String {
    val now = SystemClock.elapsedRealtime()
    tickets.entries.removeAll { it.value.expires <= now }
    if (tickets.size >= MAX_TICKETS) tickets.remove(tickets.keys.first())
    val id = UUID.randomUUID().toString()
    tickets[id] = Ticket(target, now + maxAge)
    return id
  }

  private fun take(tickets: MutableMap<String, Ticket>, key: String?): Ticket? =
    key?.takeIf(ticketKey::matches)?.let(tickets::remove)
      ?.takeIf { it.expires > SystemClock.elapsedRealtime() }

  @Synchronized
  fun consumeAction(context: Context, action: String?): String? {
    val ticket = take(actions, action) ?: return null
    val target = ticket.target ?: return ""
    if (read(context)?.optString("userId") != target.optString("userId")) return null
    return issue(launches, target, LAUNCH_AGE_MS)
  }

  @Synchronized
  fun consumeLaunch(context: Context, ticket: String): String? {
    val target = take(launches, ticket)?.target ?: return null
    return target.takeIf { read(context)?.optString("userId") == it.optString("userId") }?.toString()
  }

  fun authority(context: Context): String = context.packageName + ".gentv.covers"

  @Synchronized
  fun openCover(context: Context, uri: Uri, callerPackage: String): android.os.ParcelFileDescriptor? {
    val parts = uri.pathSegments
    if (uri.scheme != "content" || uri.authority != authority(context) ||
      uri.encodedQuery != null || uri.encodedFragment != null || uri.userInfo != null ||
      parts.size != 2 || parts[0] != "v1" || !coverKey.matches(parts[1]) ||
      CoverGrant(callerPackage, uri) !in grants || read(context) == null || parts[1] !in allowedCovers
    ) return null
    val file = coverFile(context, parts[1])
    if (!file.isFile || file.length() !in 1..MAX_COVER) return null
    return android.os.ParcelFileDescriptor.open(file, android.os.ParcelFileDescriptor.MODE_READ_ONLY)
  }

  @Synchronized
  fun needsCover(context: Context, update: Int, key: String): Boolean =
    update == revision && key in allowedCovers && !coverFile(context, key).isFile

  @Synchronized
  fun artworkReady(update: Int) {
    if (update == revision) invalidate?.invoke(false)
  }

  fun cacheCover(context: Context, update: Int, key: String, uri: String): Boolean {
    if (!needsCover(context, update, key)) return false
    return runCatching {
      val source = File(Uri.parse(uri).path ?: return false).canonicalFile
      if (source.parentFile != context.cacheDir.canonicalFile ||
        !source.name.startsWith("gentv-cover-") || source.length() !in 1..MAX_DOWNLOAD
      ) return false
      val width = 480
      val height = if (key.endsWith("-portrait")) 600 else 300
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(source.path, bounds)
      if (bounds.outWidth !in 1..8192 || bounds.outHeight !in 1..8192) return false
      var sample = 1
      while (max(bounds.outWidth, bounds.outHeight) / sample > 1600) sample *= 2
      val bitmap = BitmapFactory.decodeFile(source.path, BitmapFactory.Options().apply {
        inSampleSize = sample
      }) ?: return false
      try {
        val ratio = width.toFloat() / height
        val cropWidth = min(bitmap.width, max(1, (bitmap.height * ratio).toInt()))
        val cropHeight = min(bitmap.height, max(1, (bitmap.width / ratio).toInt()))
        val left = (bitmap.width - cropWidth) / 2
        val top = (bitmap.height - cropHeight) / 2
        val dest = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val temp = File.createTempFile("cover-", ".tmp", folder(context))
        try {
          android.graphics.Canvas(dest).drawBitmap(bitmap, Rect(left, top, left + cropWidth, top + cropHeight),
            Rect(0, 0, width, height), android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
          val written = temp.outputStream().use { dest.compress(Bitmap.CompressFormat.JPEG, 84, it) }
          synchronized(this) {
            written && temp.length() in 1..MAX_COVER && needsCover(context, update, key) &&
              temp.renameTo(coverFile(context, key))
          }
        } finally {
          temp.delete()
          dest.recycle()
        }
      } finally {
        bitmap.recycle()
      }
    }.getOrDefault(false)
  }
}
