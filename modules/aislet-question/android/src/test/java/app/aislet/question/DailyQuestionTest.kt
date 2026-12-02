package app.aislet.question

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

/** When the next question is due. Run: ./gradlew :aislet-question:testDebugUnitTest in the Android project. */
class DailyQuestionTest {
  private val zone = TimeZone.getTimeZone("Europe/London")

  private fun at(y: Int, m: Int, d: Int, h: Int, min: Int): Calendar =
    Calendar.getInstance(zone).apply { clear(); set(y, m - 1, d, h, min, 0) }

  private fun next(now: Calendar, lastDay: Int = 0, ignored: Int = 0, hour: Int = 19, minute: Int = 0): Calendar =
    Calendar.getInstance(zone).apply { timeInMillis = DailyQuestion.nextAt(hour, minute, lastDay, ignored, now) }

  private fun assertAt(expected: Calendar, actual: Calendar) =
    assertEquals(expected.time.toString(), actual.time.toString())

  @Test fun laterTodayWhenNotAskedYet() = assertAt(at(2026, 12, 3, 19, 0), next(at(2026, 12, 3, 9, 30)))

  @Test fun tomorrowWhenTheTimeHasPassed() = assertAt(at(2026, 12, 4, 19, 0), next(at(2026, 12, 3, 20, 0)))

  @Test fun tomorrowAtTheExactTime() = assertAt(at(2026, 12, 4, 19, 0), next(at(2026, 12, 3, 19, 0)))

  @Test fun tomorrowWhenAlreadyAskedToday() =
    assertAt(at(2026, 12, 4, 21, 30), next(at(2026, 12, 3, 9, 0), lastDay = 20261203, hour = 21, minute = 30))

  @Test fun everyFewDaysAfterThreeUnanswered() =
    assertAt(at(2026, 12, 6, 19, 0), next(at(2026, 12, 3, 19, 1), lastDay = 20261203, ignored = 3))

  @Test fun twoUnansweredIsStillDaily() =
    assertAt(at(2026, 12, 4, 19, 0), next(at(2026, 12, 3, 19, 1), lastDay = 20261203, ignored = 2))

  @Test fun easedGapAlreadyPassedMeansTheNextUsualTime() =
    assertAt(at(2026, 12, 10, 19, 0), next(at(2026, 12, 10, 8, 0), lastDay = 20261201, ignored = 5))

  @Test fun acrossTheEndOfTheYear() = assertAt(at(2027, 1, 1, 8, 0), next(at(2026, 12, 31, 9, 0), hour = 8))

  @Test fun acrossTheClocksGoingForward() = assertAt(at(2027, 3, 28, 19, 0), next(at(2027, 3, 27, 20, 0)))
}
