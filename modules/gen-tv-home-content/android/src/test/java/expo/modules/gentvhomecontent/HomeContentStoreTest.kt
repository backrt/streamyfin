package expo.modules.gentvhomecontent

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class HomeContentStoreTest {
  private val context: Context get() = RuntimeEnvironment.getApplication()
  private val callerPackage = "example.launcher.fork"

  @Before
  @After
  fun clear() {
    HomeContentStore.invalidate = null
    HomeContentStore.clear(context)
  }

  @Test
  fun missingSessionShowsPublicOnboardingForBothTemplates() {
    for (grid in listOf(true, false)) {
      val snapshot = JSONObject(HomeContentStore.snapshot(context, grid, callerPackage))
      assertEquals(if (grid) "media_grid" else "media_row", snapshot.getString("template"))
      assertEquals("public", snapshot.getString("privacy"))
      val items = snapshot.getJSONArray("items")
      assertEquals(1, items.length())
      val card = items.getJSONObject(0)
      assertEquals("open-app", card.getString("id"))
      assertEquals(context.getString(R.string.gentv_open_app), card.getString("title"))
      assertTrue(card.getString("image").startsWith("android.resource://"))
      assertEquals("", HomeContentStore.consumeAction(context, card.getString("actionId")))
      assertNull(HomeContentStore.consumeAction(context, card.getString("actionId")))
    }
  }

  @Test
  fun replacesAnAlreadyServedOnboardingGridAfterLogin() {
    val serviceContext = ContextWrapper(context)
    val before = JSONObject(HomeContentStore.snapshot(serviceContext, true, callerPackage))
    assertEquals("open-app", before.getJSONArray("items").getJSONObject(0).getString("id"))

    val file = File(context.noBackupFilesDir, "gentv/snapshot.json")
    val invalidations = mutableListOf<Boolean>()
    HomeContentStore.invalidate = { urgent ->
      assertEquals("account", JSONObject(file.readText()).getString("userId"))
      invalidations.add(urgent)
    }
    val update = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(context, update, payload()))

    assertEquals(listOf(false), invalidations)
    val grid = JSONObject(HomeContentStore.snapshot(serviceContext, true, callerPackage))
    assertEquals("media_grid", grid.getString("template"))
    assertEquals("personal", grid.getString("privacy"))
    val items = grid.getJSONArray("items")
    assertEquals(9, items.length())
    assertEquals("item-0", items.getJSONObject(0).getString("id"))
  }

  @Test
  fun grantsCachedCoversToEachRequestingHostAndRevokesThemByPackage() {
    val grants = mutableListOf<Triple<String, Uri, Int>>()
    val revocations = mutableListOf<Triple<String, Uri, Int>>()
    val serviceContext = object : ContextWrapper(context) {
      override fun grantUriPermission(toPackage: String, uri: Uri, modeFlags: Int) {
        grants.add(Triple(toPackage, uri, modeFlags))
      }

      override fun revokeUriPermission(targetPackage: String, uri: Uri, modeFlags: Int) {
        revocations.add(Triple(targetPackage, uri, modeFlags))
      }
    }
    val keys = listOf("a".repeat(64) + "-portrait", "b".repeat(64) + "-wide", "c".repeat(64) + "-wide")
    val data = JSONObject(payload())
    keys.forEachIndexed { index, key -> data.getJSONArray("grid").getJSONObject(index).put("coverKey", key) }
    val update = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(context, update, data.toString()))

    val before = JSONObject(HomeContentStore.snapshot(serviceContext, true, callerPackage)).getJSONArray("items")
    keys.indices.forEach { assertFalse(before.getJSONObject(it).has("image")) }
    assertTrue(grants.isEmpty())

    val source = File(context.cacheDir, "gentv-cover-test.jpg")
    val bitmap = Bitmap.createBitmap(480, 600, Bitmap.Config.ARGB_8888)
    try {
      source.outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 84, it)) }
      for (key in keys) assertTrue(HomeContentStore.cacheCover(context, update, key, Uri.fromFile(source).toString()))
    } finally {
      bitmap.recycle()
      source.delete()
    }
    val invalidations = mutableListOf<Boolean>()
    HomeContentStore.invalidate = { invalidations.add(it) }
    HomeContentStore.artworkReady(update)
    assertEquals(listOf(false), invalidations)

    val otherPackage = "example.launcher.other"
    val readMode = Intent.FLAG_GRANT_READ_URI_PERMISSION
    val after = JSONObject(HomeContentStore.snapshot(serviceContext, true, callerPackage)).getJSONArray("items")
    val uris = mutableListOf<Uri>()
    keys.forEachIndexed { index, key ->
      val uri = Uri.parse(after.getJSONObject(index).getString("image"))
      uris.add(uri)
      assertEquals("content://${HomeContentStore.authority(context)}/v1/$key", uri.toString())
      assertEquals(Triple(callerPackage, uri, readMode), grants[index])
      assertNull(HomeContentStore.openCover(context, uri, otherPackage))
      assertTrue(File(context.noBackupFilesDir, "gentv/$key.jpg").length() in 1..(2 * 1024 * 1024L))
    }

    HomeContentStore.snapshot(serviceContext, true, callerPackage)
    assertEquals(keys.size, grants.size)
    val otherItems = JSONObject(HomeContentStore.snapshot(serviceContext, true, otherPackage)).getJSONArray("items")
    uris.forEachIndexed { index, uri ->
      assertEquals(uri.toString(), otherItems.getJSONObject(index).getString("image"))
      assertEquals(Triple(otherPackage, uri, readMode), grants[keys.size + index])
    }

    val removed = uris.first()
    data.getJSONArray("grid").getJSONObject(0).remove("coverKey")
    val nextUpdate = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(serviceContext, nextUpdate, data.toString()))
    assertEquals(listOf(Triple(callerPackage, removed, readMode), Triple(otherPackage, removed, readMode)), revocations)

    HomeContentStore.releaseGrants(serviceContext)
    assertEquals(grants.toSet(), revocations.toSet())
    assertEquals(grants.size, revocations.size)
    assertNull(HomeContentStore.openCover(context, uris.last(), callerPackage))
  }

  @Test
  fun negotiatesTemplateAndConsumesOnlyOneActionAndLaunch() {
    val update = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(context, update, payload()))
    val grid = JSONObject(HomeContentStore.snapshot(context, true, callerPackage))
    val row = JSONObject(HomeContentStore.snapshot(context, false, callerPackage))
    assertEquals("personal", grid.getString("privacy"))
    assertEquals(9, grid.getJSONArray("items").length())
    assertEquals(6, row.getJSONArray("items").length())
    val action = row.getJSONArray("items").getJSONObject(0).getString("actionId")
    val ticket = HomeContentStore.consumeAction(context, action)
    assertNotNull(ticket)
    assertNull(HomeContentStore.consumeAction(context, action))
    val target = JSONObject(HomeContentStore.consumeLaunch(context, ticket!!)!!)
    assertEquals("item-0", target.getString("id"))
    assertEquals("account", target.getString("userId"))
    assertNull(HomeContentStore.consumeLaunch(context, ticket))
  }

  @Test
  fun logoutInvalidatesAnIssuedActionAndRejectsLatePublication() {
    val update = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(context, update, payload()))
    val item = JSONObject(HomeContentStore.snapshot(context, true, callerPackage)).getJSONArray("items").getJSONObject(0)
    var invalidations = 0
    HomeContentStore.invalidate = { invalidations++ }
    HomeContentStore.clear(context)
    assertEquals(1, invalidations)
    assertFalse(HomeContentStore.publish(context, update, payload()))
    assertNull(HomeContentStore.consumeAction(context, item.getString("actionId")))
    assertEquals("public", JSONObject(HomeContentStore.snapshot(context, false, callerPackage)).getString("privacy"))
  }

  private fun payload(): String {
    fun cards(count: Int) = JSONArray().apply {
      repeat(count) { index ->
        put(JSONObject().put("id", "item-$index").put("type", "Movie").put("title", "Movie"))
      }
    }
    return JSONObject().put("userId", "account").put("grid", cards(9)).put("row", cards(6)).toString()
  }
}
