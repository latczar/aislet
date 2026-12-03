package app.aislet.question

import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the app needs from the question a day: see DailyQuestion and src/dailyQuestion.ts. */
class QuestionModule : Module() {
  private val context get() = appContext.reactContext ?: throw IllegalStateException("The app isn't ready yet.")

  override fun definition() = ModuleDefinition {
    Name("AisletQuestion")

    AsyncFunction("configure") { on: Boolean, hour: Int, minute: Int, questions: List<String> ->
      DailyQuestion.configure(context, on, hour, minute, questions)
    }

    AsyncFunction("askNow") { DailyQuestion.askNow(context) }

    Function("takeAnswers") { DailyQuestion.takeAnswers(context) }

    // Follow-up reminders (Reminders.kt)
    AsyncFunction("remind") { id: String, text: String, at: Double -> Reminders.add(context, id, text, at.toLong()) }

    AsyncFunction("cancelReminder") { id: String -> Reminders.cancel(context, id) }

    Function("reminders") { Reminders.list(context) }

    Function("takeAsked") { DailyQuestion.takeAsked(context) }

    Function("takeShown") { DailyQuestion.takeShown(context) }

    Function("token") { DailyQuestion.token(context) }

    Function("allowed") { DailyQuestion.allowed(context) }

    /** Android's notification settings for Aislet, for when notifications were turned off there. */
    Function("openSettings") {
      val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }
}
