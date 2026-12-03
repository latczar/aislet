package app.aislet.question

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * The question a day's alarm and notification buttons, and Android's "the phone restarted / the app was updated /
 * the clock changed" broadcasts, which mean the alarm must be set again. Not exported, so other apps can't reach it.
 */
class QuestionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      DailyQuestion.ACTION_ASK -> DailyQuestion.ask(context)
      DailyQuestion.ACTION_REPLY -> DailyQuestion.reply(context, intent)
      DailyQuestion.ACTION_NOT_NOW -> DailyQuestion.notNow(context)
      Reminders.ACTION_DUE -> intent.getStringExtra(Reminders.EXTRA_ID)?.let { Reminders.due(context, it) }
      Reminders.ACTION_DONE -> intent.getStringExtra(Reminders.EXTRA_ID)?.let { Reminders.done(context, it) }
      Reminders.ACTION_TOMORROW -> intent.getStringExtra(Reminders.EXTRA_ID)?.let { Reminders.tomorrow(context, it) }
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED -> {
        DailyQuestion.schedule(context)
        Reminders.scheduleAll(context)
      }
    }
  }
}
