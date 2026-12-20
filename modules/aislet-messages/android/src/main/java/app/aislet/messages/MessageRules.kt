package app.aislet.messages

import java.security.MessageDigest

/**
 * The rules for what Aislet keeps from chat-message notifications. No Android classes here, so every rule can be
 * tested on a laptop (MessageRulesTest). MessagesListener hands each notification to these rules, and MessageStore
 * keeps only what they let through.
 */
object MessageRules {
  /** The sender shown for the person's own messages. */
  const val YOU = "You"

  /** Used when a notification doesn't say who or which conversation a message is from. */
  const val UNKNOWN = "Unknown"

  const val DEFAULT_KEEP_DAYS = 7
  const val MIN_KEEP_DAYS = 1
  const val MAX_KEEP_DAYS = 30
  const val MAX_TEXT = 2000   // characters kept of one message
  const val MAX_NAME = 120    // characters kept of a sender's or conversation's name
  const val MAX_KEPT = 5000   // messages kept in all: the oldest go first
  const val MAX_READ = 500    // messages handed to the app in one go
  const val MAX_APPS = 100    // apps that can be chosen, and other apps remembered as seen
  const val DAY_MS = 24 * 60 * 60 * 1000L
  const val HOUR_MS = 60 * 60 * 1000L

  /** Android's category for a message notification (Notification.CATEGORY_MESSAGE). */
  const val CATEGORY_MESSAGE = "msg"

  /**
   * The messaging apps Aislet knows by name, with the name to show when Android can't give one. The manifest's
   * <queries> lists the same ids, which is what lets Aislet see whether each one is installed.
   */
  val KNOWN: Map<String, String> = linkedMapOf(
    "com.google.android.apps.messaging" to "Google Messages",
    "com.samsung.android.messaging" to "Samsung Messages",
    "com.whatsapp" to "WhatsApp",
    "jp.naver.line.android" to "LINE",
    "com.facebook.orca" to "Messenger",
    "org.telegram.messenger" to "Telegram",
    "org.thoughtcrime.securesms" to "Signal",
    "com.viber.voip" to "Viber",
    "com.tencent.mm" to "WeChat",
    "com.instagram.android" to "Instagram",
    "com.discord" to "Discord",
  )

  /** The person's choices: whether messages are kept at all, from which apps, and for how many days. */
  data class Settings(val on: Boolean = false, val apps: List<String> = emptyList(), val keepDays: Int = DEFAULT_KEEP_DAYS)

  /** What the rules need to know about a notification to decide on it: nothing of what it says. */
  data class Note(
    val app: String,
    val category: String?,
    val hasMessages: Boolean,   // it carries Android's list of chat messages (Notification.EXTRA_MESSAGES)
    val ongoing: Boolean,
    val groupSummary: Boolean,
  )

  /** One kept message. */
  data class Message(val app: String, val conversation: String, val sender: String, val text: String, val at: Long) {
    /** The same for the same message however many times its app posts it, so it is kept once. */
    val key: String get() = key(app, conversation, sender, at, text)
  }

  // --- which notifications are kept ---

  /** A chat message, as far as Android can tell: the app marked it as one, or it carries a list of messages. */
  fun isMessage(note: Note): Boolean = note.category == CATEGORY_MESSAGE || note.hasMessages

  /**
   * Whether anything is kept from this notification. Only when reading messages is on, the app is one the person
   * chose, and it is a new message: not Aislet's own, not an ongoing one (a call, say), and not the summary line
   * an app posts above its separate notifications (which would repeat them).
   */
  fun keeps(note: Note, settings: Settings, own: String): Boolean =
    settings.on &&
      note.app != own &&
      note.app in settings.apps &&
      !note.ongoing &&
      !note.groupSummary &&
      isMessage(note)

  // --- one-time codes and hidden text, which are never kept ---

  // A run of 4 to 8 digits, with single spaces or dashes allowed inside ("123 456", "9087-1234"). The checks at
  // each end stop it picking 4 to 8 digits out of a longer number such as a phone number. \p{Nd} is any digit,
  // Thai ones included, and means the same on the phone as in the tests on a laptop (\d doesn't).
  private val DIGITS = Regex("(?<!\\p{Nd})(?<!\\p{Nd}[ -])\\p{Nd}(?:[ -]?\\p{Nd}){3,7}(?![ -]?\\p{Nd})")

  // A word that says the number is a secret. The English words must stand alone as far as English letters go, so
  // "pin" doesn't match inside "shopping" nor "code" inside "postcode", yet "OTPของคุณ" still matches. The Thai
  // word รหัส (code) also covers รหัสผ่าน (password) and รหัสยืนยัน (verification code).
  private val SECRET_WORDS = Regex(
    "(?<![A-Za-z])(?:codes?|otps?|passcodes?|passwords?|pins?|verification|verify|verifying|verified|" +
      "one[- ]?time|2fa|security|log[- ]?in|sign[- ]?in)(?![A-Za-z])|รหัส",
    RegexOption.IGNORE_CASE,
  )

  /**
   * True for a text that looks like a one-time code or other secret number: it has a run of 4 to 8 digits and a
   * word such as "code", "OTP" or "PIN". These are never kept. A number with none of those words ("see you at
   * 1830") is an ordinary message. When unsure this errs towards not keeping the message.
   */
  fun looksLikeCode(text: String): Boolean = DIGITS.containsMatchIn(text) && SECRET_WORDS.containsMatchIn(text)

  // What Android 15 and later puts in place of a notification's text when it hides a sensitive one from apps
  // like this. The phone's own wording, which follows its language, is passed in as `placeholder`.
  private const val HIDDEN_TEXT = "Sensitive notification content hidden"

  /** True when the text is Android's stand-in for content it has hidden: there is no message there to keep. */
  fun isHidden(text: String, placeholder: String?): Boolean {
    val plain = text.trim()
    if (plain.equals(HIDDEN_TEXT, ignoreCase = true)) return true
    return !placeholder.isNullOrBlank() && plain.equals(placeholder.trim(), ignoreCase = true)
  }

  // --- tidying what is kept ---

  // Control characters other than tab and new line. Written out as ranges so it means the same on every Android.
  private val CONTROL = Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F]")
  private val NAME_NOISE = Regex("[\\p{Cc}\\p{Cf}\\u2028\\u2029]")
  private val SPACES = Regex("\\s+")

  /** A message's text as kept: no control characters, and at most MAX_TEXT characters. */
  fun trim(text: String): String {
    val clean = text.replace("\r\n", "\n").replace('\r', '\n').replace(CONTROL, "").trim()
    if (clean.length <= MAX_TEXT) return clean
    // Don't cut an emoji (or any other character stored as a pair) in half.
    val end = if (Character.isHighSurrogate(clean[MAX_TEXT - 1])) MAX_TEXT - 1 else MAX_TEXT
    return clean.substring(0, end).trimEnd()
  }

  /**
   * A sender's or conversation's name as kept: one line of plain text, at most MAX_NAME characters. Invisible
   * marks are dropped (some apps wrap phone numbers in them), so a name can be matched by what it looks like.
   */
  fun name(text: String?): String =
    (text ?: "").replace(NAME_NOISE, " ").replace(SPACES, " ").trim().take(MAX_NAME).trim()

  /**
   * When a message was sent: its own time if it has a believable one, else the notification's, else when the
   * notification was posted. A time more than a day ahead isn't believed, since such a message would never get
   * old enough to be dropped.
   */
  fun time(message: Long, notification: Long, posted: Long): Long {
    if (message > 0 && message <= posted + DAY_MS) return message
    if (notification > 0 && notification <= posted + DAY_MS) return notification
    return posted
  }

  /**
   * Apps post their earlier messages again each time a notification changes. This key is the same for the same
   * message (app, conversation, sender, time and text) and different for any other, so each is kept once.
   */
  fun key(app: String, conversation: String, sender: String, at: Long, text: String): String {
    val digest = MessageDigest.getInstance("SHA-256")
    for (part in listOf(app, conversation, sender, at.toString(), text)) {
      val bytes = part.toByteArray(Charsets.UTF_8)
      // Each part goes in with its length, so "ab" then "c" can't give the same key as "a" then "bc".
      digest.update("${bytes.size}:".toByteArray(Charsets.UTF_8))
      digest.update(bytes)
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  /**
   * A message from a notification in Android's chat style, or null if it must not be kept. A message with no
   * sender is the person's own. `title` is the conversation's name, `hidden` is the phone's stand-in for hidden
   * content, and messages from before `oldest` are too old to keep.
   */
  fun styled(app: String, title: String?, sender: String?, text: String?, at: Long, hidden: String?, oldest: Long): Message? {
    val who = name(sender).ifEmpty { YOU }
    val where = name(title).ifEmpty { if (who == YOU) UNKNOWN else who }
    return build(app, where, who, text, at, hidden, oldest)
  }

  /** A message from any other notification: its title is both who sent it and the conversation. */
  fun plain(app: String, title: String?, text: String?, at: Long, hidden: String?, oldest: Long): Message? {
    val who = name(title).ifEmpty { UNKNOWN }
    return build(app, who, who, text, at, hidden, oldest)
  }

  private fun build(app: String, conversation: String, sender: String, text: String?, at: Long, hidden: String?, oldest: Long): Message? {
    val full = text ?: ""
    // The code check reads the whole text, before it is cut to length, so a long message can't hide one.
    if (looksLikeCode(full)) return null
    val body = trim(full)
    if (body.isEmpty() || isHidden(body, hidden) || at < oldest) return null
    return Message(app, conversation, sender, body, at)
  }

  // --- the person's choices, and what the app asks for ---

  /** Days to keep messages for, between MIN_KEEP_DAYS and MAX_KEEP_DAYS. Not a number at all means the usual. */
  fun keepDays(days: Double): Int =
    if (days.isNaN()) DEFAULT_KEEP_DAYS else days.coerceIn(MIN_KEEP_DAYS.toDouble(), MAX_KEEP_DAYS.toDouble()).toInt()

  /** How many messages to hand over at once, between 1 and MAX_READ. */
  fun limit(count: Double): Int = if (count.isNaN()) 1 else count.coerceIn(1.0, MAX_READ.toDouble()).toInt()

  /** The earliest time a kept message may have: anything older has passed its days. */
  fun oldest(now: Long, keepDays: Int): Long = now - keepDays * DAY_MS

  /**
   * The time to read from: the one asked for, but never earlier than the oldest a message may be. A message past
   * its days is not handed over even if the hourly tidy has not removed it yet.
   */
  fun since(asked: Double, now: Long, keepDays: Int): Long {
    val oldest = oldest(now, keepDays)
    return if (asked.isNaN()) oldest else maxOf(asked.toLong(), oldest)
  }

  /** Whether an hour has gone by since kept messages were last tidied (or the clock was put back). */
  fun tidyDue(last: Long, now: Long): Boolean = now - last >= HOUR_MS || now < last

  private val APP_ID = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")

  /** True for text shaped like an Android app's id, such as "com.whatsapp". */
  fun isAppId(id: String): Boolean = id.length <= 255 && APP_ID.matches(id)

  /** The chosen apps as saved: real app ids only, each once, at most MAX_APPS. */
  fun apps(chosen: List<String>): List<String> = chosen.map { it.trim() }.filter { isAppId(it) }.distinct().take(MAX_APPS)

  /** An app's name to show: the one Android gives, else the built-in one, else its id. */
  fun label(found: String?, id: String): String = name(found).ifEmpty { KNOWN[id] ?: id }
}
