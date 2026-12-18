package expo.modules.gentvhomecontent

import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class HomeClickActivityTest {
  @Test
  fun forwardsToTheTvLauncherWhenItsClassIsOutsideTheApplicationId() {
    val context = RuntimeEnvironment.getApplication()
    val launcher = ComponentName(context.packageName, "com.fredrikburmester.streamyfin.MainActivity")
    val pm = shadowOf(context.packageManager)
    pm.addActivityIfNotPresent(launcher)
    pm.addIntentFilterForActivity(launcher, IntentFilter(Intent.ACTION_MAIN).apply {
      addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
    })

    val update = HomeContentStore.beginUpdate()
    assertTrue(HomeContentStore.publish(context, update, """
      {"userId":"account","grid":[],"row":[{"id":"movie","title":"Movie","type":"Movie"}]}
    """.trimIndent()))
    val card = JSONObject(HomeContentStore.snapshot(context, false, "example.launcher.fork"))
      .getJSONArray("items").getJSONObject(0)
    val click = Intent(Intent.ACTION_VIEW)
      .putExtra(HomeContentStore.PREFIX + ".ACTION_ID", card.getString("actionId"))
    val activity = Robolectric.buildActivity(HomeClickActivity::class.java, click).create().get()

    val forwarded = shadowOf(activity).nextStartedActivity
    assertEquals(launcher, forwarded.component)
    assertEquals(Intent.ACTION_VIEW, forwarded.action)
    val uri = requireNotNull(forwarded.data)
    assertEquals("streamyfin", uri.scheme)
    assertEquals("ghcp", uri.authority)
    assertEquals("/item", uri.path)
    val ticket = requireNotNull(uri.getQueryParameter("ticket"))
    val route = JSONObject(requireNotNull(HomeContentStore.consumeLaunch(context, ticket)))
    assertEquals("movie", route.getString("id"))
  }
}
