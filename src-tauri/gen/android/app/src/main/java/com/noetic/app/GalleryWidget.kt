package com.noetic.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import android.widget.RemoteViewsService

/**
 * Home screen widget: the open workspace's pinned notes, canvases and folders, as a list that
 * resizes. A tap opens the item in the app (MainActivity.OPEN_ITEM); the title opens the app and
 * the floating pen bubble (bottom right) opens the rough note box.
 */
class GalleryWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    draw(context, manager, ids)
  }

  companion object {
    fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val state = WidgetState.read(context)
      val openApp = PendingIntent.getActivity(
        context,
        1,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val capture = PendingIntent.getActivity(
        context,
        2,
        Intent(context, QuickCaptureActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      // Each row fills in the item's path; mutable so the fill-in reaches MainActivity.
      val openItem = PendingIntent.getActivity(
        context,
        3,
        Intent(context, MainActivity::class.java).setAction(MainActivity.OPEN_ITEM).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
      )
      for (id in ids) {
        val views = RemoteViews(context.packageName, R.layout.noetic_widget_gallery)
        val list = Intent(context, GalleryWidgetService::class.java)
          .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        // A distinct address per widget, so Android doesn't hand two widgets the same list.
        list.data = Uri.parse(list.toUri(Intent.URI_INTENT_SCHEME))
        @Suppress("DEPRECATION")
        views.setRemoteAdapter(R.id.noetic_gallery_list, list)
        views.setEmptyView(R.id.noetic_gallery_list, R.id.noetic_gallery_empty)
        views.setPendingIntentTemplate(R.id.noetic_gallery_list, openItem)
        views.setOnClickPendingIntent(R.id.noetic_gallery_title, openApp)
        views.setOnClickPendingIntent(R.id.noetic_gallery_empty, openApp)
        views.setOnClickPendingIntent(R.id.noetic_gallery_capture, capture)
        views.setTextViewText(R.id.noetic_gallery_workspace, state?.workspace.orEmpty())
        views.setTextViewText(
          R.id.noetic_gallery_empty,
          context.getString(if (state == null) R.string.noetic_gallery_open_app else R.string.noetic_gallery_empty)
        )
        manager.updateAppWidget(id, views)
      }
    }
  }
}

/** Supplies the gallery widget's rows. */
class GalleryWidgetService : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Rows(applicationContext)

  private class Rows(private val context: Context) : RemoteViewsService.RemoteViewsFactory {
    private var items: List<WidgetState.Item> = emptyList()

    override fun onCreate() {}

    override fun onDataSetChanged() {
      items = WidgetState.read(context)?.items.orEmpty()
    }

    override fun onDestroy() {}

    override fun getCount() = items.size

    override fun getViewAt(position: Int): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.noetic_widget_gallery_item)
      val item = items.getOrNull(position) ?: return views
      views.setTextViewText(R.id.noetic_item_name, item.name)
      val kind = when (item.kind) {
        "folder" -> context.getString(R.string.noetic_kind_folder)
        "canvas" -> context.getString(R.string.noetic_kind_canvas)
        else -> context.getString(R.string.noetic_kind_note)
      }
      views.setTextViewText(R.id.noetic_item_detail, if (item.parent.isEmpty()) kind else "$kind · ${item.parent}")
      views.setImageViewResource(
        R.id.noetic_item_icon,
        when (item.kind) {
          "folder" -> R.drawable.noetic_ic_folder
          "canvas" -> R.drawable.noetic_ic_canvas
          else -> R.drawable.noetic_ic_note
        }
      )
      // The icon sits on a faint tile of its own colour, as in the app.
      views.setInt(
        R.id.noetic_item_icon,
        "setBackgroundResource",
        when (item.kind) {
          "folder" -> R.drawable.noetic_tile_folder
          "canvas" -> R.drawable.noetic_tile_canvas
          else -> R.drawable.noetic_tile_note
        }
      )
      views.setOnClickFillInIntent(
        R.id.noetic_item_root,
        Intent()
          .putExtra(MainActivity.EXTRA_PATH, item.path)
          .putExtra(MainActivity.EXTRA_IS_FOLDER, item.kind == "folder")
      )
      return views
    }

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount() = 1

    override fun getItemId(position: Int) = items.getOrNull(position)?.path?.hashCode()?.toLong() ?: position.toLong()

    override fun hasStableIds() = true
  }
}
