package expo.modules.gentvhomecontent

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GenTvHomeContentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GenTvHomeContent")

    Function("isAvailable") {
      appContext.reactContext?.let { context ->
        context.packageManager.resolveContentProvider(HomeContentStore.authority(context), 0) != null
      } ?: false
    }
    Function("beginUpdate") { HomeContentStore.beginUpdate() }
    Function("publish") { update: Int, json: String ->
      appContext.reactContext?.let { HomeContentStore.publish(it, update, json) } ?: false
    }
    Function("clear") {
      appContext.reactContext?.let(HomeContentStore::clear)
      Unit
    }
    Function("needsCover") { update: Int, key: String ->
      appContext.reactContext?.let { HomeContentStore.needsCover(it, update, key) } ?: false
    }
    AsyncFunction("cacheCover") { update: Int, key: String, uri: String ->
      appContext.reactContext?.let { HomeContentStore.cacheCover(it, update, key, uri) } ?: false
    }
    Function("artworkReady") { update: Int -> HomeContentStore.artworkReady(update) }
    Function("consumeLaunch") { ticket: String ->
      appContext.reactContext?.let { HomeContentStore.consumeLaunch(it, ticket) }
    }
  }
}
