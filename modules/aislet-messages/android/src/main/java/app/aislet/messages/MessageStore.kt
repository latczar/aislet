package app.aislet.messages

import android.content.ContentValues
import android.content.Context
import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The messages Aislet keeps: a database in the app's private storage (aislet_messages.db), which no other app can
 * open and which never goes into a backup (plugins/withBackupOff.js). Nothing here goes online or into a file
 * anywhere else.
 *
 * Every call must be made on `io`, the one thread for database work. That keeps it off the main thread, and it
 * means a delete asked for before a read is always finished before that read.
 */
class MessageStore private constructor(context: Context) : SQLiteOpenHelper(context, FILE, null, VERSION) {
  private var lastTidy = 0L // only used on `io`

  /** How many messages a conversation holds in the time asked about, and when its newest one came. */
  data class Conversation(val app: String, val name: String, val count: Int, val latest: Long)

  override fun onConfigure(db: SQLiteDatabase) {
    // Have a deleted message overwritten in the file, not just marked as free space.
    try {
      db.rawQuery("PRAGMA secure_delete = ON", null).use { it.moveToFirst() }
    } catch (e: Exception) {
      // the database works without it
    }
  }

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
      "CREATE TABLE $TABLE (" +
        "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
        "unique_key TEXT NOT NULL UNIQUE, " +  // MessageRules.key: the same message is only kept once
        "app TEXT NOT NULL, " +
        "conversation TEXT NOT NULL, " +
        "sender TEXT NOT NULL, " +
        "text TEXT NOT NULL, " +
        "at INTEGER NOT NULL)",
    )
    db.execSQL("CREATE INDEX ${TABLE}_at ON $TABLE (at)")
    db.execSQL("CREATE INDEX ${TABLE}_conversation ON $TABLE (app, conversation, at)")
  }

  // Kept messages are a short-lived copy, so a different version of the database simply starts again.
  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = startAgain(db)

  // Android's own answer to an older app finding a newer database is to crash: start again instead.
  override fun onDowngrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = startAgain(db)

  private fun startAgain(db: SQLiteDatabase) {
    db.execSQL("DROP TABLE IF EXISTS $TABLE")
    onCreate(db)
  }

  /** Keeps the messages that aren't kept already, then drops the oldest beyond MessageRules.MAX_KEPT. */
  fun add(messages: List<MessageRules.Message>) {
    if (messages.isEmpty()) return
    val db = writableDatabase
    db.beginTransaction()
    try {
      for (message in messages) {
        val values = ContentValues().apply {
          put("unique_key", message.key)
          put("app", message.app)
          put("conversation", message.conversation)
          put("sender", message.sender)
          put("text", message.text)
          put("at", message.at)
        }
        // "Ignore" leaves the row already there alone when the key is one we have: that is the de-duplication.
        db.insertWithOnConflict(TABLE, null, values, SQLiteDatabase.CONFLICT_IGNORE)
      }
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
    cap(db)
  }

  private fun cap(db: SQLiteDatabase) {
    if (DatabaseUtils.queryNumEntries(db, TABLE) <= MessageRules.MAX_KEPT) return
    db.execSQL(
      "DELETE FROM $TABLE WHERE id NOT IN " +
        "(SELECT id FROM $TABLE ORDER BY at DESC, id DESC LIMIT ${MessageRules.MAX_KEPT})",
    )
  }

  /**
   * Makes what is kept match the person's choices: nothing at all when reading messages is off, nothing from an
   * app they haven't chosen, nothing older than their number of days, and never more than MessageRules.MAX_KEPT.
   */
  fun tidy(settings: MessageRules.Settings, now: Long) {
    val db = writableDatabase
    if (!settings.on || settings.apps.isEmpty()) {
      db.delete(TABLE, null, null)
    } else {
      db.delete(TABLE, "app NOT IN (${marks(settings.apps.size)})", settings.apps.toTypedArray())
      db.delete(TABLE, "at < ?", arrayOf(MessageRules.oldest(now, settings.keepDays).toString()))
      cap(db)
    }
    lastTidy = now
  }

  /** The same tidy, at most once an hour: called as notifications come in. */
  fun tidyIfDue(settings: MessageRules.Settings, now: Long) {
    if (MessageRules.tidyDue(lastTidy, now)) tidy(settings, now)
  }

  /** Deletes every kept message. */
  fun clear() {
    writableDatabase.delete(TABLE, null, null)
  }

  fun count(): Int = DatabaseUtils.queryNumEntries(readableDatabase, TABLE).toInt()

  /** How many messages are kept for each app that has any. */
  fun kept(): Map<String, Int> {
    val out = HashMap<String, Int>()
    readableDatabase.rawQuery("SELECT app, COUNT(*) FROM $TABLE GROUP BY app", null).use { rows ->
      while (rows.moveToNext()) out[rows.getString(0)] = rows.getInt(1)
    }
    return out
  }

  /** Conversations in the chosen `apps` with messages at or after `since`, the most recent first. */
  fun conversations(apps: List<String>, since: Long): List<Conversation> {
    if (apps.isEmpty()) return emptyList()
    val out = ArrayList<Conversation>()
    val sql = "SELECT app, conversation, COUNT(*), MAX(at) AS latest FROM $TABLE " +
      "WHERE at >= ? AND app IN (${marks(apps.size)}) GROUP BY app, conversation ORDER BY latest DESC, conversation"
    readableDatabase.rawQuery(sql, arrayOf(since.toString()) + apps).use { rows ->
      while (rows.moveToNext()) out.add(Conversation(rows.getString(0), rows.getString(1), rows.getInt(2), rows.getLong(3)))
    }
    return out
  }

  /**
   * The newest `limit` messages at or after `since`, oldest first. `app` "" means every one of the chosen `apps`,
   * and `name` "" means every conversation. An app that isn't chosen gives nothing.
   */
  fun read(apps: List<String>, app: String, name: String, since: Long, limit: Int): List<MessageRules.Message> {
    if (apps.isEmpty() || (app.isNotEmpty() && app !in apps)) return emptyList()
    val where = StringBuilder("at >= ?")
    val args = arrayListOf(since.toString())
    if (app.isNotEmpty()) {
      where.append(" AND app = ?")
      args.add(app)
    } else {
      where.append(" AND app IN (${marks(apps.size)})")
      args.addAll(apps)
    }
    if (name.isNotEmpty()) {
      where.append(" AND conversation = ?")
      args.add(name)
    }
    val out = ArrayList<MessageRules.Message>()
    // `limit` is a whole number already held between 1 and MAX_READ, so it is safe to write into the query.
    val sql = "SELECT app, conversation, sender, text, at FROM $TABLE WHERE $where ORDER BY at DESC, id DESC LIMIT $limit"
    readableDatabase.rawQuery(sql, args.toTypedArray()).use { rows ->
      while (rows.moveToNext()) {
        out.add(MessageRules.Message(rows.getString(0), rows.getString(1), rows.getString(2), rows.getString(3), rows.getLong(4)))
      }
    }
    out.reverse()
    return out
  }

  private fun marks(count: Int) = List(count) { "?" }.joinToString(",")

  companion object {
    private const val FILE = "aislet_messages.db"
    private const val VERSION = 1
    private const val TABLE = "messages"

    /** The one thread for all database work, shared by the listener and the app. */
    val io: ExecutorService = Executors.newSingleThreadExecutor { work -> Thread(work, "aislet-messages") }

    @Volatile private var instance: MessageStore? = null

    fun get(context: Context): MessageStore =
      instance ?: synchronized(this) {
        instance ?: MessageStore(context.applicationContext).also { instance = it }
      }
  }
}

/**
 * The person's choices for reading messages, and the ids of other apps seen posting message notifications (so they
 * can be offered as a choice). Kept in the app's private preferences. Of an app that isn't chosen, its id is the
 * only thing ever written down: never anything from its notifications.
 */
object MessagePrefs {
  private const val PREFS = "aislet_messages"
  private const val ON = "on"
  private const val APPS = "apps"
  private const val KEEP_DAYS = "keepDays"
  private const val SEEN = "seen"

  private val lock = Any()

  // The listener asks for the settings on every notification, so they are held ready rather than read each time.
  @Volatile private var held: MessageRules.Settings? = null

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun readList(json: String?): List<String> {
    val out = ArrayList<String>()
    try {
      val array = JSONArray(json ?: "[]")
      for (i in 0 until array.length()) out.add(array.getString(i))
    } catch (e: Exception) {
      // a damaged list is treated as empty
    }
    return out
  }

  /** The saved choices. Until any are saved: off, no apps, and the usual number of days. */
  fun settings(context: Context): MessageRules.Settings {
    held?.let { return it }
    synchronized(lock) {
      held?.let { return it }
      val p = prefs(context)
      val read = MessageRules.Settings(
        on = p.getBoolean(ON, false),
        apps = MessageRules.apps(readList(p.getString(APPS, "[]"))),
        keepDays = MessageRules.keepDays(p.getInt(KEEP_DAYS, MessageRules.DEFAULT_KEEP_DAYS).toDouble()),
      )
      held = read
      return read
    }
  }

  /** Saves the choices. False if the phone couldn't write them, in which case the old ones still stand. */
  fun save(context: Context, settings: MessageRules.Settings): Boolean = synchronized(lock) {
    val saved = prefs(context).edit()
      .putBoolean(ON, settings.on)
      .putString(APPS, JSONArray(settings.apps).toString())
      .putInt(KEEP_DAYS, settings.keepDays)
      .commit()
    if (saved) held = settings
    saved
  }

  private var seenHeld: List<String>? = null // only used inside `lock`

  private fun seenList(context: Context): List<String> =
    seenHeld ?: readList(prefs(context).getString(SEEN, "[]")).filter { MessageRules.isAppId(it) }.also { seenHeld = it }

  /** Other apps seen posting message notifications, the earliest seen first. */
  fun seen(context: Context): List<String> = synchronized(lock) { seenList(context) }

  /** Remembers that this app posts message notifications. Only its id, and only if it isn't a known app. */
  fun see(context: Context, app: String) {
    if (app in MessageRules.KNOWN || !MessageRules.isAppId(app)) return
    synchronized(lock) {
      val list = seenList(context)
      if (app in list) return
      val kept = (list + app).takeLast(MessageRules.MAX_APPS)
      seenHeld = kept
      prefs(context).edit().putString(SEEN, JSONArray(kept).toString()).apply()
    }
  }
}
