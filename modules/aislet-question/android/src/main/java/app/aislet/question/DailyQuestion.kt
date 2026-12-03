package app.aislet.question

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.Calendar

/**
 * A question a day: one notification at the time they picked, asking something about them. They can answer in
 * the notification, tap it to answer in a chat, or tap "Not now". Everything stays on the phone: the questions
 * come from the app (src/questions.ts), and answers wait here until the app next opens and learns from them.
 *
 * The alarm comes within 10 minutes of the time (setWindow), so it needs no exact-alarm permission. After
 * EASE_AFTER questions in a row go unanswered, it asks every EASE_DAYS days instead, until one is answered.
 */
object DailyQuestion {
  const val ACTION_ASK = "app.aislet.question.ASK"
  const val ACTION_REPLY = "app.aislet.question.REPLY"
  const val ACTION_NOT_NOW = "app.aislet.question.NOT_NOW"
  const val KEY_ANSWER = "answer"

  private const val PREFS = "aislet_question"
  private const val ON = "on"
  private const val HOUR = "hour"
  private const val MINUTE = "minute"
  private const val QUEUE = "queue"       // questions still to ask, in order (set by the app)
  private const val SHOWN = "shown"       // the question in the notification now, or ""
  private const val LAST_DAY = "lastDay"  // yyyyMMdd of the last question shown
  private const val IGNORED = "ignored"   // questions in a row shown and left unanswered
  private const val ASKED = "asked"       // questions shown since the app last looked
  private const val ANSWERS = "answers"   // answers given in the notification, waiting for the app
  private const val TOKEN = "token"

  private const val CHANNEL = "aislet_question"
  private const val NOTIFICATION_ID = 4201
  private const val EASE_AFTER = 3
  private const val EASE_DAYS = 3
  private const val MAX_QUEUE = 14
  private const val MAX_QUESTION = 200
  private const val MAX_ANSWER = 2000
  private const val MAX_WAITING = 30
  private const val WINDOW_MS = 10 * 60 * 1000L

  private val lock = Any()

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Plain text of at most `max` characters, on one line. */
  fun clean(text: String, max: Int): String =
    text.replace(Regex("[\\p{Cc}\\p{Cf}\\u2028\\u2029]"), " ").replace(Regex("\\s+"), " ").trim().take(max).trim()

  private fun readList(json: String?): MutableList<String> {
    val out = mutableListOf<String>()
    try {
      val array = JSONArray(json ?: "[]")
      for (i in 0 until array.length()) out.add(array.getString(i))
    } catch (e: Exception) {
      // a damaged list is treated as empty
    }
    return out
  }

  private fun dayOf(c: Calendar) = c.get(Calendar.YEAR) * 10000 + (c.get(Calendar.MONTH) + 1) * 100 + c.get(Calendar.DAY_OF_MONTH)

  /** This install's secret for the notification's link into the app, made once. */
  fun token(context: Context): String {
    synchronized(lock) {
      val p = prefs(context)
      p.getString(TOKEN, null)?.let { return it }
      val made = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
      p.edit().putString(TOKEN, made).commit()
      return made
    }
  }

  /**
   * Turns the question a day on or off, at `hour`:`minute`, with the questions to ask next. The app calls this each
   * time it opens, which also puts the alarm back if Android dropped it (a force stop clears an app's alarms).
   */
  fun configure(context: Context, on: Boolean, hour: Int, minute: Int, questions: List<String>) {
    require(hour in 0..23 && minute in 0..59) { "That isn't a real time." }
    synchronized(lock) {
      val edit = prefs(context).edit().putBoolean(ON, on).putInt(HOUR, hour).putInt(MINUTE, minute)
      edit.putString(QUEUE, JSONArray(cleanQueue(questions)).toString())
      if (!on) edit.putString(SHOWN, "").putInt(IGNORED, 0)
      edit.commit()
    }
    if (!on) manager(context).cancel(NOTIFICATION_ID)
    schedule(context)
  }

  private fun cleanQueue(questions: List<String>) =
    questions.map { clean(it, MAX_QUESTION) }.filter { it.isNotEmpty() }.distinct().take(MAX_QUEUE)

  /** Answers given in the notification since the app last looked, oldest first, and forgets them here. */
  fun takeAnswers(context: Context): List<Map<String, Any>> = synchronized(lock) {
    val p = prefs(context)
    val out = mutableListOf<Map<String, Any>>()
    try {
      val array = JSONArray(p.getString(ANSWERS, "[]"))
      for (i in 0 until array.length()) {
        val o = array.getJSONObject(i)
        out.add(mapOf("question" to o.getString("question"), "answer" to o.getString("answer"), "at" to o.getLong("at").toDouble()))
      }
    } catch (e: Exception) {
      // a damaged list is dropped rather than read wrongly
    }
    p.edit().putString(ANSWERS, "[]").commit()
    out
  }

  /** Questions shown since the app last looked, and forgets them here. */
  fun takeAsked(context: Context): List<String> = synchronized(lock) {
    val p = prefs(context)
    val out = readList(p.getString(ASKED, "[]"))
    p.edit().putString(ASKED, "[]").commit()
    out
  }

  /** The question in the notification, when they tapped it to answer in the app; null if there's none. */
  fun takeShown(context: Context): String? {
    val shown = synchronized(lock) {
      val p = prefs(context)
      val s = p.getString(SHOWN, "") ?: ""
      if (s.isNotEmpty()) p.edit().putString(SHOWN, "").putInt(IGNORED, 0).commit()
      s
    }
    if (shown.isEmpty()) return null
    manager(context).cancel(NOTIFICATION_ID)
    return shown
  }

  fun allowed(context: Context): Boolean = manager(context).areNotificationsEnabled()

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  private fun mutableFlag() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0

  private fun broadcast(context: Context, action: String, request: Int, mutable: Boolean = false): PendingIntent {
    val intent = Intent(context, QuestionReceiver::class.java).setAction(action)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (mutable) mutableFlag() else PendingIntent.FLAG_IMMUTABLE)
    return PendingIntent.getBroadcast(context, request, intent, flags)
  }

  /** Sets the alarm for the next question, or cancels it when the question a day is off. */
  fun schedule(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    val pending = broadcast(context, ACTION_ASK, 1)
    alarms.cancel(pending)
    val at = synchronized(lock) {
      val p = prefs(context)
      if (!p.getBoolean(ON, false)) return
      nextAt(p.getInt(HOUR, 19), p.getInt(MINUTE, 0), p.getInt(LAST_DAY, 0), p.getInt(IGNORED, 0), Calendar.getInstance())
    }
    // A 10-minute window: an inexact alarm (setAndAllowWhileIdle) may come up to an hour late, and exact ones need
    // a permission Android 14+ denies by default. Only when the phone is fast asleep in Doze can it come later.
    alarms.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, pending)
  }

  /**
   * When the next question is due: today at the chosen time if none was asked today and that time is still to
   * come, otherwise tomorrow; after several unanswered in a row, no sooner than EASE_DAYS after the last one.
   */
  fun nextAt(hour: Int, minute: Int, lastDay: Int, ignored: Int, now: Calendar): Long {
    val at = (now.clone() as Calendar).apply {
      set(Calendar.HOUR_OF_DAY, hour)
      set(Calendar.MINUTE, minute)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
    }
    if (lastDay == dayOf(now) || !at.after(now)) at.add(Calendar.DAY_OF_MONTH, 1)
    if (ignored >= EASE_AFTER && lastDay > 0) {
      val eased = (at.clone() as Calendar).apply {
        set(lastDay / 10000, (lastDay / 100) % 100 - 1, lastDay % 100)
        add(Calendar.DAY_OF_MONTH, EASE_DAYS)
      }
      if (eased.after(at)) return eased.timeInMillis
    }
    return at.timeInMillis
  }

  /** The alarm went off: show the next question (once a day at most), then set the next alarm. */
  fun ask(context: Context) {
    val question = synchronized(lock) {
      val p = prefs(context)
      if (!p.getBoolean(ON, false)) return
      val today = dayOf(Calendar.getInstance())
      val queue = readList(p.getString(QUEUE, "[]"))
      if (p.getInt(LAST_DAY, 0) == today || queue.isEmpty() || !allowed(context)) {
        null
      } else {
        val next = queue.removeAt(0)
        val asked = readList(p.getString(ASKED, "[]")).apply { add(next) }.takeLast(MAX_QUEUE)
        val unanswered = !p.getString(SHOWN, "").isNullOrEmpty()
        p.edit()
          .putString(QUEUE, JSONArray(queue).toString())
          .putString(ASKED, JSONArray(asked).toString())
          .putString(SHOWN, next)
          .putInt(LAST_DAY, today)
          .putInt(IGNORED, if (unanswered) p.getInt(IGNORED, 0) + 1 else 0)
          .commit()
        next
      }
    }
    if (question != null) show(context, question)
    schedule(context)
  }

  /** "Ask now", to see what it's like: the next question straight away, leaving the daily one as it is. */
  fun askNow(context: Context): Boolean {
    val question = synchronized(lock) {
      val p = prefs(context)
      if (!p.getBoolean(ON, false) || !allowed(context)) return false
      val queue = readList(p.getString(QUEUE, "[]"))
      if (queue.isEmpty()) return false
      val next = queue.removeAt(0)
      val asked = readList(p.getString(ASKED, "[]")).apply { add(next) }.takeLast(MAX_QUEUE)
      p.edit()
        .putString(QUEUE, JSONArray(queue).toString())
        .putString(ASKED, JSONArray(asked).toString())
        .putString(SHOWN, next)
        .commit()
      next
    }
    show(context, question)
    return true
  }

  private fun ensureChannel(context: Context) {
    val channel = NotificationChannel(CHANNEL, "Question of the day", NotificationManager.IMPORTANCE_DEFAULT)
    channel.description = "One question a day, so Aislet gets to know you"
    manager(context).createNotificationChannel(channel)
  }

  private fun openApp(context: Context): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("aislet://question?k=${token(context)}"))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 10, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun show(context: Context, question: String) {
    ensureChannel(context)
    val icon = Icon.createWithResource(context, R.drawable.aislet_question_icon)
    val input = RemoteInput.Builder(KEY_ANSWER).setLabel("Your answer").build()
    val answer = Notification.Action.Builder(icon, "Answer", broadcast(context, ACTION_REPLY, 11, mutable = true))
      .addRemoteInput(input)
      .setAllowGeneratedReplies(false)
      .build()
    val notNow = Notification.Action.Builder(icon, "Not now", broadcast(context, ACTION_NOT_NOW, 12)).build()
    val notification = Notification.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.aislet_question_icon)
      .setContentTitle("A question for you")
      .setContentText(question)
      .setStyle(Notification.BigTextStyle().bigText(question))
      .setContentIntent(openApp(context))
      .setAutoCancel(true)
      .addAction(answer)
      .addAction(notNow)
      .build()
    manager(context).notify(NOTIFICATION_ID, notification)
  }

  /** They answered in the notification: keep the answer for the app, and say thanks. */
  fun reply(context: Context, intent: Intent) {
    val text = clean(RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KEY_ANSWER)?.toString() ?: "", MAX_ANSWER)
    val saved = synchronized(lock) {
      val p = prefs(context)
      val question = p.getString(SHOWN, "") ?: ""
      if (text.isEmpty() || question.isEmpty()) {
        false
      } else {
        val waiting = try { JSONArray(p.getString(ANSWERS, "[]")) } catch (e: Exception) { JSONArray() }
        waiting.put(JSONObject().put("question", question).put("answer", text).put("at", System.currentTimeMillis()))
        val kept = JSONArray()
        for (i in maxOf(0, waiting.length() - MAX_WAITING) until waiting.length()) kept.put(waiting.get(i))
        p.edit().putString(ANSWERS, kept.toString()).putString(SHOWN, "").putInt(IGNORED, 0).commit()
        true
      }
    }
    if (!saved) {
      // Nothing to keep (an empty answer, or the question had already gone): don't leave the reply spinning.
      manager(context).cancel(NOTIFICATION_ID)
      return
    }
    ensureChannel(context)
    val thanks = Notification.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.aislet_question_icon)
      .setContentTitle("Thanks")
      .setContentText("Aislet will learn from your answer when you next open it.")
      .setContentIntent(openApp(context))
      .setAutoCancel(true)
      .setTimeoutAfter(8000)
      .build()
    manager(context).notify(NOTIFICATION_ID, thanks)
  }

  /** "Not now": put this one away without counting it as ignored. */
  fun notNow(context: Context) {
    synchronized(lock) { prefs(context).edit().putString(SHOWN, "").putInt(IGNORED, 0).commit() }
    manager(context).cancel(NOTIFICATION_ID)
  }
}
