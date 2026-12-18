package expo.modules.gentvhomecontent

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import java.io.FileNotFoundException

class HomeCoverProvider : ContentProvider() {
  override fun onCreate() = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor = openFile(uri, mode, null)

  override fun openFile(uri: Uri, mode: String, signal: CancellationSignal?): ParcelFileDescriptor {
    signal?.throwIfCanceled()
    val app = context ?: throw FileNotFoundException()
    if (mode != "r") throw FileNotFoundException()
    val callerPackage = HomeContentStore.resolveTrustedHostPackage(app, Binder.getCallingUid())
      ?: throw FileNotFoundException()
    return HomeContentStore.openCover(app, uri, callerPackage) ?: throw FileNotFoundException()
  }

  override fun getType(uri: Uri): String = "image/jpeg"
  override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
    selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun insert(uri: Uri, values: ContentValues?) = throw UnsupportedOperationException()
  override fun update(uri: Uri, values: ContentValues?, selection: String?,
    selectionArgs: Array<out String>?) = throw UnsupportedOperationException()
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) =
    throw UnsupportedOperationException()
}
