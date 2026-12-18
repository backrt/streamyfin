package expo.modules.gentvhomecontent

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle

class HomeClickActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    open(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    open(intent)
  }

  private fun open(intent: Intent) {
    try {
      if (intent.action != Intent.ACTION_VIEW) return
      val action = intent.getStringExtra(HomeContentStore.PREFIX + ".ACTION_ID")
      val ticket = HomeContentStore.consumeAction(this, action) ?: return
      val uri = if (ticket.isEmpty()) Uri.parse("streamyfin:///")
        else Uri.Builder().scheme("streamyfin").authority("ghcp").appendPath("item")
          .appendQueryParameter("ticket", ticket).build()
      // The launcher class can live in a different namespace than the application ID.
      val launcher = packageManager.getLeanbackLaunchIntentForPackage(packageName)?.component
        ?: packageManager.getLaunchIntentForPackage(packageName)?.component
        ?: return
      startActivity(Intent(Intent.ACTION_VIEW, uri)
        .setComponent(launcher)
        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    } finally {
      finish()
    }
  }
}
