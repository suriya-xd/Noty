package com.noetic.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/** Home screen widget: one tap opens a small box over the home screen for a rough note. */
class RoughNoteWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    draw(context, manager, ids)
  }

  companion object {
    fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
      val open = PendingIntent.getActivity(
        context,
        0,
        Intent(context, QuickCaptureActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val workspace = WidgetState.read(context)?.workspace.orEmpty()
      for (id in ids) {
        val views = RemoteViews(context.packageName, R.layout.noetic_widget_rough)
        views.setOnClickPendingIntent(R.id.noetic_rough_root, open)
        views.setTextViewText(
          R.id.noetic_rough_subtitle,
          if (workspace.isEmpty()) context.getString(R.string.noetic_rough_widget_hint) else workspace
        )
        manager.updateAppWidget(id, views)
      }
    }
  }
}
