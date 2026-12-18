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
  fun acceptsForksThatOnlyDeclareARomHomeCategory() {
    installHome(category = "android.intent.category.COMMON_HOME")
    val coocaa = "example.launcher.coocaa"
    installHome(coocaa, forkUid + 1, category = "android.intent.category.HOME.CC")

    assertEquals(fork, HomeContentStore.resolveTrustedHostPackage(context, forkUid))
    assertEquals(coocaa, HomeContentStore.resolveTrustedHostPackage(context, forkUid + 1))
  }

  @Test
  fun acceptsOriginalGenTvWhenNoHomeCategoryIsVisible() {
    val original = "com.gentv.tv"
    installHome(original, category = Intent.CATEGORY_LEANBACK_LAUNCHER)

    assertEquals(original, HomeContentStore.resolveTrustedHostPackage(context, forkUid))
    packages.setPackagesForUid(forkUid, original, fork)
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun appliesComponentEnabledOverrides() {
    val home = installHome(activityEnabled = false, category = "android.intent.category.COMMON_HOME")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))

    manager.setComponentEnabledSetting(home, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, 0)
    assertEquals(fork, HomeContentStore.resolveTrustedHostPackage(context, forkUid))

    val otherHome = installHome("example.launcher.other", forkUid + 1)
    manager.setComponentEnabledSetting(otherHome, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, 0)
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid + 1))
  }

  @Test
  fun rejectsInvalidUnknownAndAmbiguousUids() {
    installHome()
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, 0))
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, -1))
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid + 1))

    packages.setPackagesForUid(forkUid, fork, "example.launcher.sibling")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))

    packages.setPackagesForUid(forkUid, "")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsASharedUserIdEvenWhenOnlyOnePackageIsVisible() {
    installHome(sharedUser = "example.launcher.shared")
    assertNull(HomeContentStore.resolveTrustedHostPackage(context, forkUid))
  }

  @Test
  fun rejectsADisabledApplication() {
    installHome("com.gentv.tv", applicationEnabled = false)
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
  ): ComponentName {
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
    val component = ComponentName(name, home.name)
    packages.addIntentFilterForActivity(component, IntentFilter(Intent.ACTION_MAIN).apply {
      addCategory(category)
      if (isDefault) addCategory(Intent.CATEGORY_DEFAULT)
    })
    return component
  }
}
