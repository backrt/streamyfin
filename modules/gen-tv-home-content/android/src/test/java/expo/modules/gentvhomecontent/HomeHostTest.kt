package expo.modules.gentvhomecontent

import android.content.ComponentName
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.Signature
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class HomeHostTest {
  private val context get() = RuntimeEnvironment.getApplication()
  private val manager get() = context.packageManager
  private val packages get() = shadowOf(manager)
  private val fork = "example.launcher.fork"
  private val forkUid = 12_345

  @Test
  fun acceptsAResignedHomeForkAlongsideTheDefaultLauncher() {
    val defaultLauncher = "example.launcher.default"
    installHome(defaultLauncher, forkUid + 1, isDefault = true)
    installHome()

    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    assertEquals(
      defaultLauncher,
      manager.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName,
    )
    assertEquals(fork, HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsInvalidUnknownAndAmbiguousUids() {
    installHome()
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, 0))
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, -1))
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid + 1))

    packages.setPackagesForUid(forkUid, fork, "example.launcher.sibling")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsASharedUserIdEvenWhenOnlyOnePackageIsVisible() {
    installHome(sharedUser = "example.launcher.shared")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsADisabledApplication() {
    installHome(applicationEnabled = false)
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsDisabledUnexportedAndNonHomeActivitiesEvenWithAnotherHomeInstalled() {
    installHome("example.launcher.other", forkUid + 1)
    installHome("example.launcher.disabled", forkUid + 2, activityEnabled = false)
    installHome("example.launcher.private", forkUid + 3, exported = false)
    installHome("example.launcher.normal", forkUid + 4, category = Intent.CATEGORY_LEANBACK_LAUNCHER)

    for (uid in (forkUid + 2)..(forkUid + 4)) {
      assertNull(HomeContentStore.resolveTrustedHostPackage(context, uid))
    }
  }

  @Suppress("DEPRECATION")
  private fun installHome(
    name: String = fork,
    uid: Int = forkUid,
    category: String = Intent.CATEGORY_HOME,
    isDefault: Boolean = false,
    sharedUser: String? = null,
    applicationEnabled: Boolean = true,
    activityEnabled: Boolean = true,
    exported: Boolean = true,
  ) {
    val app = ApplicationInfo().apply {
      packageName = name
      this.uid = uid
      enabled = applicationEnabled
    }
    val home = ActivityInfo().apply {
      packageName = name
      this.name = "$name.HomeActivity"
      applicationInfo = app
      enabled = activityEnabled
      this.exported = exported
    }
    packages.installPackage(PackageInfo().apply {
      packageName = name
      sharedUserId = sharedUser
      applicationInfo = app
      signatures = arrayOf(Signature(byteArrayOf(uid.toByte())))
    })
    packages.setPackagesForUid(uid, name)
    packages.addOrUpdateActivity(home)
    packages.addIntentFilterForActivity(ComponentName(name, home.name), IntentFilter(Intent.ACTION_MAIN).apply {
      addCategory(category)
      if (isDefault) addCategory(Intent.CATEGORY_DEFAULT)
    })
  }
}
