package com.noetic.app

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What the home screen widgets show, handed over by the page (src/android/androidHandoff.ts)
 * whenever the notes folder, the workspace or its pins change: kept here so the widgets work while
 * the app is closed.
 */
object WidgetState {
  private const val PREFS = "noetic_widgets"
  private const val KEY = "state"

  data class Item(val path: String, val name: String, val kind: String, val parent: String)

  data class State(val vault: String, val workspace: String, val inbox: String, val items: List<Item>)

  fun read(context: Context): State? {
    val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
    return try {
      val json = JSONObject(raw)
      val list = json.optJSONArray("items")
      val items = (0 until (list?.length() ?: 0)).mapNotNull { i ->
        val o = list!!.optJSONObject(i) ?: return@mapNotNull null
        val path = o.optString("path")
        if (path.isEmpty()) null else Item(path, o.optString("name", path), o.optString("kind", "note"), o.optString("parent"))
      }
      val vault = json.optString("vault")
      if (vault.isEmpty()) null else State(vault, json.optString("workspace"), json.optString("inbox", "_local"), items)
    } catch (e: Exception) {
      null
    }
  }

  /** Keeps the page's state and redraws every widget on the home screen. */
  fun update(context: Context, json: String) {
    context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
    redraw(context)
  }

  fun redraw(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val gallery = manager.getAppWidgetIds(ComponentName(context, GalleryWidget::class.java))
    if (gallery.isNotEmpty()) {
      GalleryWidget.draw(context, manager, gallery)
      @Suppress("DEPRECATION")
      manager.notifyAppWidgetViewDataChanged(gallery, R.id.noetic_gallery_list)
    }
    val rough = manager.getAppWidgetIds(ComponentName(context, RoughNoteWidget::class.java))
    if (rough.isNotEmpty()) RoughNoteWidget.draw(context, manager, rough)
  }

  /**
   * Saves a pending rough note into the workspace's inbox, in the same form as the app's own
   * (`newRoughNote` and `serializeRoughNote` in src/rough-notes/roughNotes.ts). The inbox is already
   * left out of git: the app adds it to `.git/info/exclude` when it opens the notes folder.
   */
  fun saveRoughNote(state: State, text: String, now: Date = Date()): File {
    val dir = File(state.vault, ".noetic/inbox/${state.inbox}")
    if (!dir.isDirectory && !dir.mkdirs()) throw IllegalStateException("Couldn't create $dir")
    val name = SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(now)
    var file = File(dir, "$name.md")
    var n = 1
    while (file.exists()) file = File(dir, "$name-${n++}.md")
    val created = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(now)
    file.writeText("---\nstatus: pending\ncreated: $created\n---\n$text")
    return file
  }
}
