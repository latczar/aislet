package app.aislet.messages

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Callable
import java.util.concurrent.TimeUnit

/**
 * What the app needs for reading messages: the person's choices, whether Android has given Aislet notification
 * access, and the kept messages themselves. MessagesListener does the keeping, MessageRules decides what may be
 * kept, and MessageStore holds it. Everything stays on the phone.
 */
class MessagesModule : Module() {
  private val context get() = appContext.reactContext ?: throw IllegalStateException("The app isn't ready yet.")

  private fun listener(context: Context) = ComponentName(context, MessagesListener::class.java)

  /** Whether notification access is switched on for Aislet in Android's settings. */
  private fun access(context: Context): Boolean {
    val listener = listener(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      return context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(listener)
    }
    // Android 8.0 has no call for this: its own list of switched-on listeners is the only place to look.
    val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
    return enabled.split(':').any { ComponentName.unflattenFromString(it) == listener }
  }

  /** Android's notification access page: the one for Aislet where the phone has it, else the list of every app. */
  private fun openAccessSettings(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val detail = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener(context).flattenToString())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(detail)
        return
      } catch (e: Exception) {
        // some phones have no page for a single app: show the list instead
      }
    }
    try {
      context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      throw IllegalStateException("Aislet couldn't open this phone's notification access page. Look for \"Notification access\" in Android's settings.")
    }
  }

  /** The name Android has for an app; null when the app isn't on the phone, or Android won't say. */
  private fun found(context: Context, app: String): String? = try {
    val packages = context.packageManager
    packages.getApplicationLabel(packages.getApplicationInfo(app, 0)).toString()
  } catch (e: Exception) {
    null
  }

  private fun label(context: Context, app: String) = MessageRules.label(found(context, app), app)

  /** The apps whose messages may be read: none while reading messages is off. */
  private fun chosen(settings: MessageRules.Settings) = if (settings.on) settings.apps else emptyList()

  /**
   * Runs database work on its own thread and hands the answer to JavaScript when it's ready, so neither the
   * screen nor the rest of the app waits for it.
   */
  private fun <T> later(promise: Promise, work: () -> T) {
    try {
      MessageStore.io.execute {
        try {
          promise.resolve(work())
        } catch (e: Throwable) {
          promise.reject(ERROR, "Aislet couldn't read the kept messages.", e)
        }
      }
    } catch (e: Exception) {
      promise.reject(ERROR, "Aislet couldn't read the kept messages.", e)
    }
  }

  /**
   * Runs database work on its own thread and waits for it: for the calls that answer straight away, which are
   * all quick. Going through the same thread means they see every change asked for before them.
   */
  private fun <T> atOnce(problem: String, work: () -> T): T =
    try {
      MessageStore.io.submit(Callable { work() }).get(WAIT_SECONDS, TimeUnit.SECONDS)
    } catch (e: Exception) {
      throw IllegalStateException(problem)
    }

  private data class App(val id: String, val label: String, val chosen: Boolean, val kept: Int)

  override fun definition() = ModuleDefinition {
    Name("AisletMessages")

    Function("access") { access(context) }

    Function("openAccessSettings") { openAccessSettings(context) }

    /**
     * Aislet's App info page. An app installed from a file, not a shop, must be allowed "restricted settings"
     * there (Android 13 and later) before its notification access can be switched on.
     */
    Function("openAppInfo") {
      val context = context
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    Function("settings") {
      val settings = MessagePrefs.settings(context)
      mapOf("on" to settings.on, "apps" to settings.apps, "keepDays" to settings.keepDays)
    }

    /**
     * Saves the person's choices, then makes what is kept match them before returning: everything is deleted when
     * `on` is false, as are messages from apps no longer chosen and messages past their days.
     */
    Function("configure") { on: Boolean, apps: List<String>, keepDays: Double ->
      val context = context.applicationContext
      val settings = MessageRules.Settings(on, MessageRules.apps(apps), MessageRules.keepDays(keepDays))
      if (!MessagePrefs.save(context, settings)) throw IllegalStateException("Aislet couldn't save these settings. Try again.")
      atOnce("Aislet saved these settings but couldn't tidy the kept messages. Try again.") {
        MessageStore.get(context).tidy(settings, System.currentTimeMillis())
      }
    }

    /**
     * The apps to choose from: the known messaging apps on this phone, other apps seen posting message
     * notifications, and any app already chosen (so it can always be unchosen). Sorted by name.
     */
    AsyncFunction("apps") { promise: Promise ->
      val context = context.applicationContext
      later(promise) {
        val settings = MessagePrefs.settings(context)
        val kept = MessageStore.get(context).kept()
        val ids = LinkedHashSet<String>()
        MessageRules.KNOWN.keys.filterTo(ids) { found(context, it) != null }
        ids.addAll(MessagePrefs.seen(context))
        ids.addAll(settings.apps)
        ids.remove(context.packageName)
        ids.map { App(it, label(context, it), it in settings.apps, kept[it] ?: 0) }
          .sortedWith(compareBy<App, String>(String.CASE_INSENSITIVE_ORDER) { it.label }.thenBy { it.id })
          .map { mapOf("id" to it.id, "label" to it.label, "chosen" to it.chosen, "kept" to it.kept) }
      }
    }

    AsyncFunction("conversations") { since: Double, promise: Promise ->
      val context = context.applicationContext
      later(promise) {
        val settings = MessagePrefs.settings(context)
        val from = MessageRules.since(since, System.currentTimeMillis(), settings.keepDays)
        val labels = HashMap<String, String>()
        MessageStore.get(context).conversations(chosen(settings), from).map {
          mapOf(
            "app" to it.app,
            "appLabel" to labels.getOrPut(it.app) { label(context, it.app) },
            "name" to it.name,
            "count" to it.count,
            "latest" to it.latest.toDouble(),
          )
        }
      }
    }

    AsyncFunction("read") { app: String, name: String, since: Double, limit: Double, promise: Promise ->
      val context = context.applicationContext
      later(promise) {
        val settings = MessagePrefs.settings(context)
        val from = MessageRules.since(since, System.currentTimeMillis(), settings.keepDays)
        val labels = HashMap<String, String>()
        // The name is tidied the same way kept names are, so one copied from `conversations` always matches.
        MessageStore.get(context).read(chosen(settings), app.trim(), MessageRules.name(name), from, MessageRules.limit(limit)).map {
          mapOf(
            "app" to it.app,
            "appLabel" to labels.getOrPut(it.app) { label(context, it.app) },
            "conversation" to it.conversation,
            "sender" to it.sender,
            "text" to it.text,
            "at" to it.at.toDouble(),
          )
        }
      }
    }

    Function("count") {
      val context = context.applicationContext
      atOnce("Aislet couldn't count the kept messages.") { MessageStore.get(context).count() }
    }

    Function("clear") {
      val context = context.applicationContext
      atOnce("Aislet couldn't delete the kept messages. Try again.") { MessageStore.get(context).clear() }
    }
  }

  private companion object {
    const val ERROR = "ERR_AISLET_MESSAGES"
    const val WAIT_SECONDS = 5L
  }
}
