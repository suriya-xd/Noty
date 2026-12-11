package com.noetic.app

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.view.WindowManager
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject

// Kept in the repository on purpose: `tauri android init` only creates this file when it is
// missing, so this version is used instead of Tauri's template (which is the same minus the
// keyboard handling below).
class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    makeRoomForKeyboard()
    // Opened from another app's share sheet: the page picks the text up once it has started.
    takeSharedText(intent)
    // Opened from a pinned item in the gallery widget: likewise.
    takeOpenItem(intent)
  }

  /** "Share to Noetic" while the app is already running (the activity is single-task). */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (takeSharedText(intent)) {
      webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event('noetic-shared-text'))", null) }
    }
    if (takeOpenItem(intent)) {
      webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event('noetic-open-item'))", null) }
    }
  }

  /**
   * A pinned item tapped in the gallery widget (GalleryWidget.kt), kept until the page takes it
   * (`window.NoeticAndroid.takeOpenItem()`) and opens it. Only the latest tap counts.
   */
  private fun takeOpenItem(received: Intent?): Boolean {
    val intent = received ?: return false
    if (intent.action != OPEN_ITEM) return false
    val path = intent.getStringExtra(EXTRA_PATH)
    // Taken once: a later rotation recreates the activity with the same intent.
    intent.action = null
    if (path.isNullOrEmpty()) return false
    val item = JSONObject().put("path", path).put("isFolder", intent.getBooleanExtra(EXTRA_IS_FOLDER, false))
    synchronized(SHARED) { openItem = item.toString() }
    return true
  }

  /**
   * Text shared from another app is queued here until the page takes it
   * (`window.NoeticAndroid.takeSharedText()`), which makes each one a rough note in the open
   * workspace's inbox. The page may not be running yet when the share arrives, so it isn't pushed.
   */
  private fun takeSharedText(received: Intent?): Boolean {
    val intent = received ?: return false
    if (intent.action != Intent.ACTION_SEND || intent.type?.startsWith("text/") != true) return false
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)
    // Taken once: a later rotation recreates the activity with the same intent.
    intent.action = null
    val shared = when {
      text.isNullOrBlank() -> subject
      subject.isNullOrBlank() || text.contains(subject) -> text
      else -> "$subject\n\n$text"
    }
    if (shared.isNullOrBlank()) return false
    synchronized(SHARED) { SHARED.add(shared) }
    return true
  }

  /**
   * Leaving the screen: the page commits and uploads what is waiting, but Android may pause or
   * close the app before that finishes, or there may be no connection. The background job then
   * finishes it once the phone is online (it does nothing if everything got through).
   */
  override fun onStop() {
    super.onStop()
    SyncJobService.schedule(applicationContext)
  }

  /**
   * The web clipboard API can't read the clipboard inside an Android WebView (the permission is
   * never granted), so the page asks the app instead: `window.NoeticAndroid.readClipboardImage()`.
   */
  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    webView.addJavascriptInterface(ClipboardBridge(applicationContext), "NoeticAndroid")
  }

  companion object {
    /** Shared text waiting for the page. */
    private val SHARED = mutableListOf<String>()

    /** A pinned item from the gallery widget waiting for the page, as JSON. Guarded by SHARED. */
    private var openItem: String? = null

    const val OPEN_ITEM = "com.noetic.app.OPEN_ITEM"
    const val EXTRA_PATH = "path"
    const val EXTRA_IS_FOLDER = "isFolder"
  }

  private class ClipboardBridge(private val context: Context) {
    /** Text shared to the app since the page last asked, as a JSON list of strings; taken once. */
    @JavascriptInterface
    fun takeSharedText(): String {
      val texts = synchronized(SHARED) { SHARED.toList().also { SHARED.clear() } }
      return JSONArray(texts).toString()
    }

    /** The pinned item last tapped in the gallery widget as JSON `{path, isFolder}`, or ""; taken once. */
    @JavascriptInterface
    fun takeOpenItem(): String = synchronized(SHARED) { (openItem ?: "").also { openItem = null } }

    /** What the home screen widgets show (src/utils/androidWidgets.ts); redraws them. */
    @JavascriptInterface
    fun updateWidgets(json: String) {
      WidgetState.update(context, json)
    }

    /**
     * The image at the top of the clipboard as "mime/type;base64data", or "" when there is none.
     * Copied images are on the clipboard as a link to the image (a content:// address), which is
     * read here.
     */
    @JavascriptInterface
    fun readClipboardImage(): String {
      return try {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = clipboard.primaryClip ?: return ""
        for (i in 0 until clip.itemCount) {
          val uri = clip.getItemAt(i).uri ?: continue
          val type = context.contentResolver.getType(uri)
            ?: (0 until clip.description.mimeTypeCount)
              .map { clip.description.getMimeType(it) }
              .firstOrNull { it.startsWith("image/") }
            ?: continue
          if (!type.startsWith("image/")) continue
          val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: continue
          if (bytes.size > MAX_BYTES) continue
          return type + ";" + Base64.encodeToString(bytes, Base64.NO_WRAP)
        }
        ""
      } catch (e: Exception) {
        ""
      }
    }

    private companion object {
      const val MAX_BYTES = 40 * 1024 * 1024
    }
  }

  /**
   * The app draws edge to edge (under the status and navigation bars), and in that mode Android
   * draws the keyboard over the app instead of making the app shorter. The page then never learns
   * the keyboard is there: the formatting bar stays at the bottom of the screen behind it, and the
   * line being typed on can sit under it.
   *
   * So the app is made shorter by the height of the keyboard, whatever that is on this device.
   * The navigation bar's part is left out: the page already keeps clear of that itself (CSS
   * safe-area padding), and the keyboard's height includes it.
   */
  private fun makeRoomForKeyboard() {
    @Suppress("DEPRECATION")
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val navigationBar = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
      view.setPadding(0, 0, 0, maxOf(0, keyboard - navigationBar))
      // Passed on unchanged, so the page still gets the system bar sizes for its safe areas.
      insets
    }
  }
}
