package expo.modules.gentvhomecontent

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Message
import android.os.Messenger
import android.os.RemoteException
import android.os.SystemClock

class HomeContentService : Service() {
  private companion object {
    const val REQUEST = 1
    const val SNAPSHOT = 2
    const val INVALIDATE = 3
    const val INVALIDATION_INTERVAL_MS = 1_100L
  }

  private val worker = HandlerThread("GenTV content")
  private lateinit var handler: Handler
  private lateinit var messenger: Messenger
  private var active: Reply? = null
  private data class Reply(val target: Messenger, val token: Int, val uid: Int, val callerPackage: String)
  private var nextInvalidation = 0L
  private val invalidateReply = Runnable {
    val reply = active
    if (reply != null && HomeContentStore.resolveTrustedHostPackage(this, reply.uid) == reply.callerPackage) {
      send(reply, INVALIDATE)
      nextInvalidation = SystemClock.elapsedRealtime() + INVALIDATION_INTERVAL_MS
    }
  }

  override fun onCreate() {
    super.onCreate()
    worker.start()
    handler = Handler(worker.looper, ::handle)
    messenger = Messenger(handler)
    HomeContentStore.invalidate = { urgent ->
      handler.post {
        handler.removeCallbacks(invalidateReply)
        if (urgent) {
          invalidateReply.run()
        } else {
          handler.postDelayed(invalidateReply, (nextInvalidation - SystemClock.elapsedRealtime()).coerceAtLeast(0))
        }
      }
    }
  }

  override fun onBind(intent: Intent): IBinder? =
    messenger.binder.takeIf { intent.action == HomeContentStore.PREFIX + ".BIND_CONTENT" }

  override fun onUnbind(intent: Intent): Boolean {
    handler.post {
      active = null
      handler.removeCallbacks(invalidateReply)
      HomeContentStore.releaseGrants(this)
    }
    return super.onUnbind(intent)
  }

  override fun onDestroy() {
    HomeContentStore.invalidate = null
    worker.quitSafely()
    super.onDestroy()
  }

  private fun handle(message: Message): Boolean {
    if (message.what != REQUEST) return true
    val callerPackage = HomeContentStore.resolveTrustedHostPackage(this, message.sendingUid) ?: return true
    val target = message.replyTo ?: return true
    val data = message.data
    if (data.getInt("protocolMajor") != 1) return true
    val reply = Reply(target, message.arg1, message.sendingUid, callerPackage)
    active = reply
    // Serialize the send with clear() so a revoked snapshot cannot follow its invalidation.
    synchronized(HomeContentStore) {
      val json = HomeContentStore.snapshot(this, data.getBoolean("mediaGrid"), callerPackage)
      if (json.toByteArray(Charsets.UTF_8).size <= HomeContentStore.MAX_JSON) send(reply, SNAPSHOT, json)
    }
    return true
  }

  private fun send(reply: Reply, kind: Int, json: String? = null) {
    val response = Message.obtain(null, kind).apply {
      arg1 = reply.token
      if (json != null) data = Bundle().apply { putString("snapshot", json) }
    }
    try {
      reply.target.send(response)
    } catch (_: RemoteException) {
      active = null
    }
  }
}
