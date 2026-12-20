package app.aislet.messages

import android.annotation.SuppressLint
import android.app.Notification
import android.app.Person
import android.content.Context
import android.content.res.Resources
import android.os.Build
import android.os.Bundle
import android.os.Parcelable
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Android hands this service other apps' notifications once the person switches on notification access for Aislet
 * in Android's settings. It keeps a copy of the chat messages from the apps they chose (MessageRules decides,
 * MessageStore keeps), so Aislet can sum them up when asked. Of any other app it notes at most the app's id, so
 * that app can be offered as a choice. Nothing is sent anywhere.
 *
 * All the work is done on MessageStore.io, off the main thread. Notifications are written by other apps and can be
 * malformed, so everything is wrapped: a bad one is skipped, and must never crash this service (and Aislet with it).
 */
class MessagesListener : NotificationListenerService() {
  private var hiddenId = -1 // only used on MessageStore.io

  override fun onListenerConnected() {
    val context = applicationContext
    later {
      // Catch up after the phone restarts or Aislet is updated: drop what is past its days or no longer chosen.
      MessageStore.get(context).tidy(MessagePrefs.settings(context), System.currentTimeMillis())
    }
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val context = applicationContext
    later { handle(context, sbn) }
  }

  private fun later(work: () -> Unit) {
    try {
      MessageStore.io.execute {
        try {
          work()
        } catch (e: Throwable) {
          // skipped: see the note at the top
        }
      }
    } catch (e: Throwable) {
      // the same
    }
  }

  private fun handle(context: Context, sbn: StatusBarNotification) {
    val app = sbn.packageName ?: return
    val notification = sbn.notification ?: return
    val extras = notification.extras ?: return
    val own = context.packageName
    // Only whether the list of messages is there: nothing is read from it unless the app is a chosen one.
    val note = MessageRules.Note(
      app = app,
      category = notification.category,
      hasMessages = extras.containsKey(Notification.EXTRA_MESSAGES),
      ongoing = sbn.isOngoing,
      groupSummary = (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0,
    )
    if (app != own && MessageRules.isMessage(note)) MessagePrefs.see(context, app)

    val settings = MessagePrefs.settings(context)
    val now = System.currentTimeMillis()
    val store = MessageStore.get(context)
    if (MessageRules.keeps(note, settings, own)) store.add(messages(sbn, notification, extras, settings, now))
    store.tidyIfDue(settings, now)
  }

  /** The messages in a notification that may be kept: one-time codes, hidden and empty ones are left out. */
  private fun messages(
    sbn: StatusBarNotification,
    notification: Notification,
    extras: Bundle,
    settings: MessageRules.Settings,
    now: Long,
  ): List<MessageRules.Message> {
    val app = sbn.packageName
    val hidden = hiddenText()
    val oldest = MessageRules.oldest(now, settings.keepDays)
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()

    // Android's chat style: every message still showing, each with its own text, time and sender.
    @Suppress("DEPRECATION") // the newer call needs Android 13; this one works on all of them
    val listed = extras.getParcelableArray(Notification.EXTRA_MESSAGES)
    if (!listed.isNullOrEmpty()) {
      val conversation =
        extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.takeIf { it.isNotBlank() } ?: title
      val out = ArrayList<MessageRules.Message>()
      for (item in listed.takeLast(MAX_PER_NOTIFICATION)) {
        try {
          val message = item as? Bundle ?: continue
          val at = MessageRules.time(message.getLong(KEY_TIME), notification.`when`, sbn.postTime)
          val text = message.getCharSequence(KEY_TEXT)?.toString()
          MessageRules.styled(app, conversation, sender(message), text, at, hidden, oldest)?.let { out.add(it) }
        } catch (e: Exception) {
          // one unreadable message doesn't lose the others
        }
      }
      return out
    }

    // Any other message notification: the title says who, and the text is the message.
    val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.takeIf { it.isNotBlank() }
      ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
    val at = MessageRules.time(0, notification.`when`, sbn.postTime)
    return listOfNotNull(MessageRules.plain(app, title, text, at, hidden, oldest))
  }

  /** Who sent one message in Android's chat style; null means the person themselves. */
  private fun sender(message: Bundle): String? {
    message.getCharSequence(KEY_SENDER)?.toString()?.takeIf { it.isNotBlank() }?.let { return it }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
    @Suppress("DEPRECATION") // as above
    val person = message.getParcelable<Parcelable>(KEY_SENDER_PERSON) as? Person
    return person?.name?.toString()
  }

  /**
   * The phone's own wording, in its own language, for content Android has hidden from apps like this (Android 15
   * and later do that to one-time codes). Null on a phone that has none.
   */
  @SuppressLint("DiscouragedApi") // the wording isn't public, so it can only be found by its name
  private fun hiddenText(): String? = try {
    val system = Resources.getSystem()
    if (hiddenId == -1) hiddenId = system.getIdentifier("redacted_notification_message", "string", "android")
    if (hiddenId != 0) system.getString(hiddenId) else null
  } catch (e: Exception) {
    null
  }

  private companion object {
    // The names Android gives the parts of one message in its chat style (Notification.MessagingStyle.Message).
    const val KEY_TEXT = "text"
    const val KEY_TIME = "time"
    const val KEY_SENDER = "sender"
    const val KEY_SENDER_PERSON = "sender_person"

    // Android itself shows at most 25 messages in one notification; anything far beyond that isn't a real chat.
    const val MAX_PER_NOTIFICATION = 50
  }
}
