package app.aislet.messages

import app.aislet.messages.MessageRules.Note
import app.aislet.messages.MessageRules.Settings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * What is kept from a notification, and what never is. Every message, name and number here is made up.
 * Run: ./gradlew :aislet-messages:testDebugUnitTest in the Android project.
 */
class MessageRulesTest {
  private val own = "app.untethered.assistant"
  private val chat = "com.whatsapp"
  private val now = 1_800_000_000_000L
  private val oldest = MessageRules.oldest(now, 7)

  // --- one-time codes ---

  @Test fun codesAreCaught() {
    val codes = listOf(
      "G-123456 is your Google verification code.",
      "Your OTP is 4821. Do not share it with anyone.",
      "Use 123 456 to sign in to Example Bank.",
      "Your one-time passcode: 9087-1234",
      "Enter PIN 58214 to confirm your login",
      "2FA: 77120045",
      "Security alert: use 314159 to verify it's you",
      "Your password reset number is 20304050",
      "รหัส OTP ของคุณคือ 654321",
      "รหัสยืนยันของคุณคือ 4455",
      "OTPของคุณคือ 246810 ห้ามบอกใคร",
      "รหัสผ่านชั่วคราว ๑๒๓๔๕๖",
      "your Example Shop CODE is\n550 912",
    )
    for (text in codes) assertTrue(text, MessageRules.looksLikeCode(text))
  }

  @Test fun ordinaryMessagesWithNumbersAreKept() {
    val ordinary = listOf(
      "see you at 1830",
      "flat 2045",
      "Call me on 07700 900123 when you land",
      "The total came to 12500 baht, I'll transfer tomorrow",
      "Train leaves 0915 from platform 4",
      "Happy new year 2027!",
      "เจอกัน 1830 นะ",
      "Order 123456789 has shipped",
      "Our postcode is 10110, the shopping centre is opposite: 1200 spaces",
      "In my opinion 2500 is too much for a spinning class",
    )
    for (text in ordinary) assertFalse(text, MessageRules.looksLikeCode(text))
  }

  @Test fun aCodeNeedsBothANumberAndAWord() {
    assertFalse(MessageRules.looksLikeCode("Is the code review done?"))
    assertFalse(MessageRules.looksLikeCode("482913"))
    assertFalse(MessageRules.looksLikeCode(""))
    assertTrue(MessageRules.looksLikeCode("code 482913"))
  }

  @Test fun onlyRunsOfFourToEightDigitsCount() {
    assertFalse(MessageRules.looksLikeCode("code 123"))
    assertTrue(MessageRules.looksLikeCode("code 1234"))
    assertTrue(MessageRules.looksLikeCode("code 12345678"))
    assertFalse(MessageRules.looksLikeCode("code 123456789"))
    // A phone number is longer than a code, and no part of it is taken for one.
    assertFalse(MessageRules.looksLikeCode("New number 07700 900123, the code word is banana"))
    assertFalse(MessageRules.looksLikeCode("Log in and quote order 1234-5678-9012"))
  }

  @Test fun secretWordsMustStandAlone() {
    // "pin" inside "shopping" and "code" inside "barcode" are not the words PIN and code.
    assertFalse(MessageRules.looksLikeCode("The shopping came to 1234 baht"))
    assertFalse(MessageRules.looksLikeCode("barcode 12345 won't scan"))
    assertTrue(MessageRules.looksLikeCode("My pin is 1234"))
    assertTrue(MessageRules.looksLikeCode("LOGIN-CODE:1234"))
    assertTrue(MessageRules.looksLikeCode("log in with 123456"))
  }

  // --- the key that stops a message being kept twice ---

  @Test fun theSameMessageTwiceGivesOneKey() {
    val first = MessageRules.key(chat, "Book club", "Priya", now, "Shall we move to Thursday?")
    val again = MessageRules.key(chat, "Book club", "Priya", now, "Shall we move to Thursday?")
    assertEquals(first, again)
    assertEquals(64, first.length)
    assertTrue(first.matches(Regex("[0-9a-f]{64}")))
  }

  @Test fun anyDifferenceGivesAnotherKey() {
    val key = MessageRules.key(chat, "Book club", "Priya", now, "Shall we move to Thursday?")
    assertNotEquals(key, MessageRules.key(chat, "Book club", "Priya", now + 1, "Shall we move to Thursday?"))
    assertNotEquals(key, MessageRules.key(chat, "Book club", "Priya", now, "Shall we move to Friday?"))
    assertNotEquals(key, MessageRules.key("org.telegram.messenger", "Book club", "Priya", now, "Shall we move to Thursday?"))
    assertNotEquals(key, MessageRules.key(chat, "Film club", "Priya", now, "Shall we move to Thursday?"))
    assertNotEquals(key, MessageRules.key(chat, "Book club", "Sam", now, "Shall we move to Thursday?"))
  }

  @Test fun partsOfAKeyCannotRunTogether() {
    assertNotEquals(MessageRules.key(chat, "ab", "c", now, "hi"), MessageRules.key(chat, "a", "bc", now, "hi"))
    assertNotEquals(MessageRules.key(chat, "a", "b", 12, "3"), MessageRules.key(chat, "a", "b", 1, "23"))
  }

  @Test fun aMessageCarriesItsOwnKey() {
    val message = MessageRules.Message(chat, "Sam", "Sam", "On my way", now)
    assertEquals(MessageRules.key(chat, "Sam", "Sam", now, "On my way"), message.key)
  }

  // --- trimming ---

  @Test fun shortTextIsKeptAsItIs() {
    assertEquals("On my way", MessageRules.trim("  On my way \n"))
    assertEquals("line one\nline two", MessageRules.trim("line one\r\nline two"))
  }

  @Test fun longTextIsCutToTheLimit() {
    val cut = MessageRules.trim("a".repeat(5000))
    assertEquals(MessageRules.MAX_TEXT, cut.length)
    assertEquals(2000, MessageRules.MAX_TEXT)
  }

  @Test fun anEmojiIsNotCutInHalf() {
    val text = "a".repeat(MessageRules.MAX_TEXT - 1) + "😀" + "b".repeat(10)
    val cut = MessageRules.trim(text)
    assertEquals(MessageRules.MAX_TEXT - 1, cut.length)
    assertFalse(Character.isSurrogate(cut.last()))
  }

  @Test fun controlCharactersAreDropped() {
    assertEquals("ab\tc", MessageRules.trim("a\u0000b\tc\u0007"))
  }

  @Test fun namesAreOneLineOfPlainText() {
    assertEquals("Book club", MessageRules.name("  Book\n club "))
    assertEquals("+44 7700 900123", MessageRules.name("\u202A+44 7700 900123\u202C"))
    assertEquals("", MessageRules.name(null))
    val long = MessageRules.name("n".repeat(500))
    assertEquals(MessageRules.MAX_NAME, long.length)
    assertEquals(long, MessageRules.name(long))
  }

  // --- the person's choices ---

  @Test fun keepDaysStaysBetweenOneAndThirty() {
    assertEquals(1, MessageRules.keepDays(0.0))
    assertEquals(1, MessageRules.keepDays(-5.0))
    assertEquals(1, MessageRules.keepDays(1.0))
    assertEquals(7, MessageRules.keepDays(7.0))
    assertEquals(7, MessageRules.keepDays(7.9))
    assertEquals(30, MessageRules.keepDays(30.0))
    assertEquals(30, MessageRules.keepDays(31.0))
    assertEquals(30, MessageRules.keepDays(365.0))
    assertEquals(30, MessageRules.keepDays(Double.POSITIVE_INFINITY))
    assertEquals(7, MessageRules.keepDays(Double.NaN))
  }

  @Test fun theDefaultsAreOffNoAppsSevenDays() {
    assertEquals(Settings(on = false, apps = emptyList(), keepDays = 7), Settings())
  }

  @Test fun limitStaysBetweenOneAndFiveHundred() {
    assertEquals(1, MessageRules.limit(0.0))
    assertEquals(1, MessageRules.limit(-3.0))
    assertEquals(50, MessageRules.limit(50.0))
    assertEquals(500, MessageRules.limit(500.0))
    assertEquals(500, MessageRules.limit(501.0))
    assertEquals(1, MessageRules.limit(Double.NaN))
  }

  @Test fun readingNeverGoesBackPastTheDaysKept() {
    assertEquals(oldest, MessageRules.since(0.0, now, 7))
    assertEquals(oldest, MessageRules.since(Double.NaN, now, 7))
    assertEquals(now - 1000, MessageRules.since((now - 1000).toDouble(), now, 7))
    assertEquals(now - 7 * MessageRules.DAY_MS, oldest)
  }

  @Test fun chosenAppsAreRealIdsEachOnce() {
    val saved = MessageRules.apps(listOf(" com.whatsapp ", "com.whatsapp", "", "not an app", "com..broken", "1abc.def", "single", "org.telegram.messenger"))
    assertEquals(listOf("com.whatsapp", "org.telegram.messenger"), saved)
    assertEquals(MessageRules.MAX_APPS, MessageRules.apps(List(300) { "com.example.app$it" }).size)
  }

  @Test fun anAppIsNamedByAndroidThenByUsThenByItsId() {
    assertEquals("WhatsApp Business", MessageRules.label("WhatsApp Business", "com.whatsapp"))
    assertEquals("WhatsApp", MessageRules.label(null, "com.whatsapp"))
    assertEquals("Signal", MessageRules.label("  ", "org.thoughtcrime.securesms"))
    assertEquals("com.example.chat", MessageRules.label(null, "com.example.chat"))
  }

  @Test fun theManifestAsksAboutTheKnownAppsAndNoOthers() {
    // Gradle runs these tests from the module's android folder.
    val manifest = File("src/main/AndroidManifest.xml").readText()
    val asked = Regex("<package android:name=\"([^\"]+)\"").findAll(manifest).map { it.groupValues[1] }.toList()
    assertEquals(MessageRules.KNOWN.keys.toList(), asked)
    assertEquals(11, asked.size)
    assertFalse(manifest.contains("QUERY_ALL_PACKAGES"))
    assertFalse(manifest.contains("<intent>"))
  }

  // --- which notifications are kept ---

  private val on = Settings(on = true, apps = listOf(chat, "org.telegram.messenger"), keepDays = 7)

  private fun note(
    app: String = chat,
    category: String? = "msg",
    hasMessages: Boolean = true,
    ongoing: Boolean = false,
    groupSummary: Boolean = false,
  ) = Note(app, category, hasMessages, ongoing, groupSummary)

  @Test fun aMessageFromAChosenAppIsKept() {
    assertTrue(MessageRules.keeps(note(), on, own))
    assertTrue(MessageRules.keeps(note(category = null, hasMessages = true), on, own))
    assertTrue(MessageRules.keeps(note(category = "msg", hasMessages = false), on, own))
  }

  @Test fun nothingIsKeptWhenReadingMessagesIsOff() {
    assertFalse(MessageRules.keeps(note(), on.copy(on = false), own))
    assertFalse(MessageRules.keeps(note(), Settings(), own))
  }

  @Test fun nothingIsKeptFromAnAppThatIsNotChosen() {
    assertFalse(MessageRules.keeps(note(app = "com.discord"), on, own))
    assertFalse(MessageRules.keeps(note(), on.copy(apps = emptyList()), own))
  }

  @Test fun ongoingNotificationsAreNotKept() = assertFalse(MessageRules.keeps(note(ongoing = true), on, own))

  @Test fun groupSummariesAreNotKept() = assertFalse(MessageRules.keeps(note(groupSummary = true), on, own))

  @Test fun onlyMessagesAreKept() {
    assertFalse(MessageRules.keeps(note(category = "email", hasMessages = false), on, own))
    assertFalse(MessageRules.keeps(note(category = null, hasMessages = false), on, own))
    assertFalse(MessageRules.keeps(note(category = "call", hasMessages = false), on, own))
  }

  @Test fun aisletsOwnNotificationsAreNotKept() {
    assertFalse(MessageRules.keeps(note(app = own), on.copy(apps = listOf(own)), own))
  }

  // --- turning a notification's parts into a kept message ---

  @Test fun aChatStyleMessageKeepsItsSenderAndConversation() {
    val message = MessageRules.styled(chat, "Book club", "Priya", "Shall we move to Thursday?", now, null, oldest)
    assertEquals(MessageRules.Message(chat, "Book club", "Priya", "Shall we move to Thursday?", now), message)
  }

  @Test fun aChatStyleMessageWithNoSenderIsYours() {
    assertEquals("You", MessageRules.styled(chat, "Book club", null, "Thursday works", now, null, oldest)?.sender)
    assertEquals("You", MessageRules.styled(chat, "Book club", "  ", "Thursday works", now, null, oldest)?.sender)
  }

  @Test fun aConversationWithNoNameTakesItsSenders() {
    assertEquals("Sam", MessageRules.styled(chat, null, "Sam", "On my way", now, null, oldest)?.conversation)
    assertEquals("Unknown", MessageRules.styled(chat, null, null, "On my way", now, null, oldest)?.conversation)
  }

  @Test fun anyOtherNotificationUsesItsTitleForBoth() {
    val message = MessageRules.plain("jp.naver.line.android", "Sam", "Running ten minutes late", now, null, oldest)
    assertEquals(MessageRules.Message("jp.naver.line.android", "Sam", "Sam", "Running ten minutes late", now), message)
    assertEquals("Unknown", MessageRules.plain(chat, null, "hello", now, null, oldest)?.sender)
  }

  @Test fun oneTimeCodesAreNeverKept() {
    assertNull(MessageRules.styled(chat, "Example Bank", "Example Bank", "Your OTP is 4821", now, null, oldest))
    assertNull(MessageRules.plain(chat, "Example Bank", "G-123456 is your verification code", now, null, oldest))
    // The check reads the whole text, so a code past the length limit is still caught.
    assertNull(MessageRules.plain(chat, "Example Bank", "a".repeat(2100) + " your code is 123456", now, null, oldest))
    assertNotNull(MessageRules.plain(chat, "Sam", "see you at 1830", now, null, oldest))
  }

  @Test fun emptyAndHiddenTextIsNotKept() {
    assertNull(MessageRules.plain(chat, "Sam", null, now, null, oldest))
    assertNull(MessageRules.plain(chat, "Sam", "  \n ", now, null, oldest))
    assertNull(MessageRules.styled(chat, "Sam", "Sam", "", now, null, oldest))
    assertNull(MessageRules.plain(chat, "WhatsApp", "Sensitive notification content hidden", now, null, oldest))
    // The phone's own wording for it, whatever its language.
    assertNull(MessageRules.plain(chat, "WhatsApp", "เนื้อหาถูกซ่อน", now, "เนื้อหาถูกซ่อน", oldest))
    assertTrue(MessageRules.isHidden(" sensitive notification content hidden ", null))
    assertFalse(MessageRules.isHidden("Nothing hidden here", null))
    assertFalse(MessageRules.isHidden("hello", ""))
  }

  @Test fun aMessagePastItsDaysIsNotKept() {
    assertNull(MessageRules.plain(chat, "Sam", "old news", oldest - 1, null, oldest))
    assertNotNull(MessageRules.plain(chat, "Sam", "just in time", oldest, null, oldest))
  }

  @Test fun aKeptMessageIsTrimmed() {
    val message = MessageRules.plain(chat, " Sam \n", "  " + "a".repeat(3000), now, null, oldest)
    assertEquals("Sam", message?.sender)
    assertEquals(MessageRules.MAX_TEXT, message?.text?.length)
  }

  // --- times ---

  @Test fun aMessagesOwnTimeComesFirst() {
    assertEquals(now - 5000, MessageRules.time(now - 5000, now - 100, now))
    assertEquals(now - 100, MessageRules.time(0, now - 100, now))
    assertEquals(now, MessageRules.time(0, 0, now))
  }

  @Test fun aTimeFarAheadIsNotBelieved() {
    val farAhead = now + 2 * MessageRules.DAY_MS
    assertEquals(now - 100, MessageRules.time(farAhead, now - 100, now))
    assertEquals(now, MessageRules.time(farAhead, farAhead, now))
  }

  @Test fun tidyingIsDueOnceAnHour() {
    assertTrue(MessageRules.tidyDue(0, now))
    assertFalse(MessageRules.tidyDue(now - 59 * 60 * 1000L, now))
    assertTrue(MessageRules.tidyDue(now - MessageRules.HOUR_MS, now))
    // The clock was put back: tidy now, not when it catches up.
    assertTrue(MessageRules.tidyDue(now + MessageRules.DAY_MS, now))
  }
}
