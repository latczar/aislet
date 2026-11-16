package app.aislet.actions

import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.AlarmClock
import android.provider.CalendarContract
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Alarms, timers and calendar events, handed to the phone's own Clock and Calendar apps by intent.
 * Aislet only calls these after the person taps the card in the chat. Nothing goes online, and the
 * only permission is SET_ALARM, which Android grants at install.
 */
class ActionsModule : Module() {
  private val context get() = appContext.reactContext ?: throw IllegalStateException("The app isn't ready yet.")

  private fun open(intent: Intent, app: String) {
    val activity = appContext.currentActivity
    if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      (activity ?: context).startActivity(intent)
    } catch (e: ActivityNotFoundException) {
      throw IllegalStateException("This phone has no $app app that can do this.")
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AisletActions")

    /** A new alarm in the Clock app. `days` are java.util.Calendar days (1 = Sunday … 7 = Saturday); empty means once. */
    AsyncFunction("setAlarm") { hour: Int, minutes: Int, label: String, days: List<Int> ->
      val intent = Intent(AlarmClock.ACTION_SET_ALARM)
        .putExtra(AlarmClock.EXTRA_HOUR, hour)
        .putExtra(AlarmClock.EXTRA_MINUTES, minutes)
        .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
      if (label.isNotBlank()) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
      if (days.isNotEmpty()) intent.putExtra(AlarmClock.EXTRA_DAYS, ArrayList(days))
      open(intent, "clock")
    }

    /** A countdown timer in the Clock app. */
    AsyncFunction("setTimer") { seconds: Int, label: String ->
      val intent = Intent(AlarmClock.ACTION_SET_TIMER)
        .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
        .putExtra(AlarmClock.EXTRA_SKIP_UI, false)
      if (label.isNotBlank()) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
      open(intent, "clock")
    }

    /** The calendar's new-event screen, filled in. The person saves it there. Times are milliseconds since 1970. */
    AsyncFunction("addEvent") { title: String, begin: Double, end: Double, allDay: Boolean ->
      val intent = Intent(Intent.ACTION_INSERT)
        .setData(CalendarContract.Events.CONTENT_URI)
        .putExtra(CalendarContract.Events.TITLE, title)
        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin.toLong())
        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.toLong())
        .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay)
      open(intent, "calendar")
    }
  }
}
