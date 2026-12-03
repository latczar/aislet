package app.aislet.question

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import org.json.JSONArray
import org.json.JSONObject

/**
 * Follow-up reminders: when they say they need to do something, the app offers a reminder (src/todos.ts), and a tap
 * sets one here. At its time a notification shows it, with "Done" and "Tomorrow". Everything stays on the phone.
 * Each reminder has a slot (0 until MAX), which keeps its alarm and notification apart from the others'.
 */
object Reminders {
  const val ACTION_DUE = "app.aislet.question.REMINDER_DUE"
  const val ACTION_DONE = "app.aislet.question.REMINDER_DONE"
  const val ACTION_TOMORROW = "app.aislet.question.REMINDER_TOMORROW"
  const val EXTRA_ID = "id"

  private const val PREFS = "aislet_reminders"
  private const val LIST = "list"
  private const val CHANNEL = "aislet_reminders"
  private const val MAX = 50
  private const val MAX_TEXT = 120
  private const val DAY_MS = 24 * 60 * 60 * 1000L
  private const val WINDOW_MS = 10 * 60 * 1000L // Android won't make it shorter without the exact-alarm permission

  private val lock = Any()

  private data class Item(val id: String, val text: String, val at: Long, val slot: Int, val shown: Boolean)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun read(context: Context): MutableList<Item> {
    val out = mutableListOf<Item>()
    try {
      val array = JSONArray(prefs(context).getString(LIST, "[]"))
      for (i in 0 until array.length()) {
        val o = array.getJSONObject(i)
        out.add(Item(o.getString("id"), o.getString("text"), o.getLong("at"), o.getInt("slot"), o.optBoolean("shown", false)))
      }
    } catch (e: Exception) {
      // a damaged list is treated as empty
    }
    return out
  }

  private fun write(context: Context, items: List<Item>) {
    val array = JSONArray()
    for (r in items) {
      array.put(JSONObject().put("id", r.id).put("text", r.text).put("at", r.at).put("slot", r.slot).put("shown", r.shown))
    }
    prefs(context).edit().putString(LIST, array.toString()).commit()
  }

  private fun pending(context: Context, action: String, item: Item, base: Int): PendingIntent {
    val intent = Intent(context, QuestionReceiver::class.java).setAction(action).putExtra(EXTRA_ID, item.id)
    return PendingIntent.getBroadcast(context, base + item.slot, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  private fun alarm(context: Context, item: Item) {
    val alarms = context.getSystemService(AlarmManager::class.java)
    alarms.setWindow(AlarmManager.RTC_WAKEUP, item.at, WINDOW_MS, pending(context, ACTION_DUE, item, 2000))
  }

  private fun unalarm(context: Context, item: Item) {
    context.getSystemService(AlarmManager::class.java).cancel(pending(context, ACTION_DUE, item, 2000))
    manager(context).cancel(5000 + item.slot)
  }

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  /** Sets (or moves) the reminder `id`. False when it can't: no text, a time gone by, or too many reminders. */
  fun add(context: Context, id: String, text: String, at: Long): Boolean {
    val clean = DailyQuestion.clean(text, MAX_TEXT)
    if (id.isBlank() || clean.isEmpty() || at < System.currentTimeMillis() - 60_000) return false
    val item = synchronized(lock) {
      val items = read(context)
      val old = items.firstOrNull { it.id == id }
      if (old != null) unalarm(context, old)
      items.removeAll { it.id == id }
      val used = items.map { it.slot }.toSet()
      val slot = old?.slot ?: (0 until MAX).firstOrNull { it !in used } ?: return false
      Item(id, clean, at, slot, false).also { items.add(it); write(context, items) }
    }
    alarm(context, item)
    return true
  }

  /** Removes the reminder `id`, and its alarm and notification. */
  fun cancel(context: Context, id: String) {
    val gone = synchronized(lock) {
      val items = read(context)
      val found = items.filter { it.id == id }
      items.removeAll { it.id == id }
      write(context, items)
      found
    }
    gone.forEach { unalarm(context, it) }
  }

  /** Every reminder, soonest first: id, text, at (ms) and whether it has gone off. */
  fun list(context: Context): List<Map<String, Any>> = synchronized(lock) {
    read(context).sortedBy { it.at }.map { mapOf("id" to it.id, "text" to it.text, "at" to it.at.toDouble(), "due" to it.shown) }
  }

  /** After a restart, an update or a clock change: set every alarm again; one whose time went by goes off now. */
  fun scheduleAll(context: Context) {
    val now = System.currentTimeMillis()
    val items = synchronized(lock) { read(context) }
    for (item in items) {
      if (item.shown) continue
      if (item.at <= now) due(context, item.id) else alarm(context, item)
    }
  }

  /** Its time came: show it, with Done and Tomorrow. It stays listed until Done (or cancelled in the app). */
  fun due(context: Context, id: String) {
    val item = synchronized(lock) {
      val items = read(context)
      val i = items.indexOfFirst { it.id == id }
      if (i < 0) return
      items[i] = items[i].copy(shown = true)
      write(context, items)
      items[i]
    }
    val nm = manager(context)
    if (!nm.areNotificationsEnabled()) return
    val channel = NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH)
    channel.description = "Reminders you asked Aislet for"
    nm.createNotificationChannel(channel)
    val icon = Icon.createWithResource(context, R.drawable.aislet_question_icon)
    val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 6000 + item.slot, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val builder = Notification.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.aislet_question_icon)
      .setContentTitle("Reminder")
      .setContentText(item.text)
      .setStyle(Notification.BigTextStyle().bigText(item.text))
      .setCategory(Notification.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .addAction(Notification.Action.Builder(icon, "Done", pending(context, ACTION_DONE, item, 3000)).build())
      .addAction(Notification.Action.Builder(icon, "Tomorrow", pending(context, ACTION_TOMORROW, item, 4000)).build())
    if (open != null) builder.setContentIntent(open)
    nm.notify(5000 + item.slot, builder.build())
  }

  /** "Done": it's off the list. */
  fun done(context: Context, id: String) = cancel(context, id)

  /** "Tomorrow": the same time tomorrow (or a day from now, if that's later). */
  fun tomorrow(context: Context, id: String) {
    val item = synchronized(lock) { read(context).firstOrNull { it.id == id } } ?: return
    manager(context).cancel(5000 + item.slot)
    var next = item.at + DAY_MS
    val now = System.currentTimeMillis()
    while (next <= now) next += DAY_MS
    add(context, id, item.text, next)
  }
}
