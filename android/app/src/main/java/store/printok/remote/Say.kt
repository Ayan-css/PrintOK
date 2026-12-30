package store.printok.remote

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** How the app says money, time and orders, in one place. */
object Say {
    /** Grouped the Indian way by hand, because the platform does it on some phones and not on others. */
    fun rupees(paise: Int): String {
        val whole = (paise / 100).toString()
        val head = whole.dropLast(3)
        val grouped = if (head.isEmpty()) whole else head.reversed().chunked(2).joinToString(",").reversed() + "," + whole.takeLast(3)
        return "₹" + grouped + if (paise % 100 == 0) "" else ".%02d".format(paise % 100)
    }

    fun count(n: Int, one: String, many: String = one + "s") = "$n ${if (n == 1) one else many}"

    fun clock(t: Instant, zone: ZoneId = ZoneId.systemDefault()): String =
        DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH).format(t.atZone(zone)).lowercase()

    fun whenAt(t: Instant, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): String {
        val day = t.atZone(zone).toLocalDate()
        val today = now.atZone(zone).toLocalDate()
        return when (day) {
            today -> clock(t, zone)
            today.minusDays(1) -> "Yesterday, ${clock(t, zone)}"
            else -> DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH).format(day) + ", " + clock(t, zone)
        }
    }

    fun ago(t: Instant, now: Instant = Instant.now()): String {
        val s = Duration.between(t, now).seconds
        return when {
            s < 60 -> "just now"
            s < 3600 -> count((s / 60).toInt(), "minute") + " ago"
            s < 86_400 -> count((s / 3600).toInt(), "hour") + " ago"
            else -> count((s / 86_400).toInt(), "day") + " ago"
        }
    }

    fun day(d: LocalDate, today: LocalDate = LocalDate.now()): String = when (d) {
        today -> "Today"
        today.minusDays(1) -> "Yesterday"
        else -> DateTimeFormatter.ofPattern("EEEE, d MMMM", Locale.ENGLISH).format(d)
    }

    fun details(o: Order): String = listOfNotNull(
        count(o.pages, "page"),
        if (o.copies > 1) count(o.copies, "copy", "copies") else null,
        o.paper,
        if (o.colour) "colour" else "black & white",
        if (o.bothSides) "both sides" else null,
    ).joinToString(", ")

    fun state(o: Order): String = when {
        o.needsCash -> "Waiting for cash"
        o.isHeld -> "Waiting for you"
        o.isProblem -> "Problem"
        o.isPrinting -> "Printing"
        o.isDone -> "Printed"
        o.state == "Queued" -> "In the queue"
        o.state == "Cancelled" -> "Cancelled"
        o.state == "RefundReview" -> "Refund to decide"
        else -> "Paying"
    }
}
