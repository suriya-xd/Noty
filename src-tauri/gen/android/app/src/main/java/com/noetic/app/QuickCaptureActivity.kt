package com.noetic.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast

/**
 * The rough note widget's box: a small native window over the home screen, so a thought can be
 * written down without waiting for the whole app to start. Saving writes a pending rough note
 * into the open workspace's inbox, where the app lists it.
 *
 * Leaving with text in the box (Back, or a tap outside it) keeps the text, as rough notes in the
 * app are kept as they are typed; only Discard throws it away.
 */
class QuickCaptureActivity : Activity() {
  private lateinit var input: EditText
  private var done = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val state = WidgetState.read(this)
    if (state == null) {
      // The app hasn't opened a notes folder yet, so there is no inbox to write to.
      Toast.makeText(this, R.string.noetic_capture_open_app_first, Toast.LENGTH_LONG).show()
      startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      finish()
      return
    }
    setContentView(R.layout.noetic_quick_capture)
    window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.WRAP_CONTENT)
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    setFinishOnTouchOutside(true)

    findViewById<TextView>(R.id.noetic_capture_workspace).text =
      if (state.workspace.isEmpty()) getString(R.string.noetic_capture_this_device) else state.workspace
    input = findViewById(R.id.noetic_capture_input)
    savedInstanceState?.getString(KEY_TEXT)?.let { input.setText(it) }
    input.requestFocus()

    findViewById<Button>(R.id.noetic_capture_save).setOnClickListener { finish() }
    findViewById<Button>(R.id.noetic_capture_discard).setOnClickListener {
      done = true
      finish()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    if (::input.isInitialized) outState.putString(KEY_TEXT, input.text.toString())
  }

  /** Saves on the way out, however the box is left, unless it was discarded or is empty. */
  override fun finish() {
    if (!done && ::input.isInitialized) save()
    done = true
    super.finish()
  }

  /** Switching away (home button, a call) keeps what was typed too. */
  override fun onPause() {
    super.onPause()
    if (!done && !isChangingConfigurations && ::input.isInitialized) {
      save()
      done = true
      super.finish()
    }
  }

  private fun save() {
    val text = input.text.toString().replace("\r\n", "\n").trim()
    if (text.isEmpty()) return
    val state = WidgetState.read(this) ?: return
    try {
      WidgetState.saveRoughNote(state, text)
      Toast.makeText(this, R.string.noetic_capture_saved, Toast.LENGTH_SHORT).show()
    } catch (e: Exception) {
      Toast.makeText(this, getString(R.string.noetic_capture_failed, e.message ?: ""), Toast.LENGTH_LONG).show()
    }
  }

  private companion object {
    const val KEY_TEXT = "text"
  }
}
