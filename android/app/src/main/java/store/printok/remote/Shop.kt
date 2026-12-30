package store.printok.remote

import java.time.Instant

/** The Shop screen's headline, worked out here so it can be tested without a phone. */
data class Headline(val title: String, val detail: String, val open: Boolean, val main: Main?) {
    enum class Main { Pause, Resume, Connect }
}

object Shop {
    fun headline(s: Snapshot, p: PrinterState?, now: Instant = Instant.now()): Headline {
        if (p == null) return Headline("No printer yet", "Add one in your dashboard on a computer.", false, null)
        val waiting = if (p.waiting > 0) " " + Say.count(p.waiting, "order is", "orders are") + " waiting." else ""
        val paused = p.pausedUntil != null && p.pausedUntil > now

        if (!p.online && p.lastSeen == null)
            return Headline("Connect your printer", "A Wi-Fi printer works straight from this phone. Any other works through a PC.", false, Headline.Main.Connect)
        if (!p.online)
            return Headline(
                "The ${p.keeper} is off",
                "Last seen ${Say.ago(p.lastSeen!!, now)}. Check that it is on${if (p.byPhone) ", charged" else ", awake"} and has internet.$waiting", false,
                if (paused) Headline.Main.Resume else null,
            )
        if (paused)
            return Headline("Printing is paused", "Until ${Say.clock(p.pausedUntil!!)}. Customers can still order, and their orders wait.$waiting", false, Headline.Main.Resume)
        p.trouble?.let { return Headline(it.title, it.fix + waiting, true, Headline.Main.Pause) }
        val printing = s.printing.firstOrNull()
        if (printing != null)
            return Headline("Printing ${printing.token}".trim(), "${printing.file}, ${Say.details(printing)}.", true, Headline.Main.Pause)
        return Headline("Open and ready", "Orders print by themselves.$waiting", true, Headline.Main.Pause)
    }
}

/** Something worth interrupting the owner for. */
data class Alert(val key: String, val title: String, val text: String, val urgent: Boolean)

/**
 * What changed between two looks at the shop.
 *
 * Alerts are for changes, never for states: a printer that has been out of paper
 * for an hour is said once. The first look at a shop is only remembered, so
 * turning alerts on does not deliver yesterday's news.
 */
object Alerts {
    fun between(before: Snapshot?, now: Snapshot): List<Alert> {
        if (before == null) return emptyList()
        val out = mutableListOf<Alert>()

        val knownCash = before.cash.map { it.id }.toSet()
        now.cash.filter { it.id !in knownCash }.forEach {
            out += Alert("cash-${it.id}", "Collect ${Say.rupees(it.pricePaise)} for ${it.token}".trim(),
                listOfNotNull(it.customer, it.file, "It prints when you confirm the cash.").joinToString(". "), true)
        }
        val knownHeld = before.held.map { it.id }.toSet()
        now.held.filter { it.id !in knownHeld }.forEach {
            out += Alert("held-${it.id}", "${it.token} is waiting for you", "${it.file}. It prints when you release it.", true)
        }
        val knownProblems = before.attention.map { it.id }.toSet()
        now.attention.filter { it.id !in knownProblems }.forEach {
            out += Alert("problem-${it.id}", "${it.token} did not print".trim(), it.problem ?: it.file, true)
        }

        for (p in now.printers) {
            val was = before.printers.firstOrNull { it.id == p.id } ?: continue
            val where = if (now.printers.size > 1) "${p.name}: " else ""
            if (was.online && !p.online)
                out += Alert("printer-${p.id}", "The ${p.keeper} went offline", "${where}Orders are kept safe and print when it is back.", true)
            if (!was.online && p.online)
                out += Alert("printer-${p.id}", "The shop is back online", "${where}Orders are printing again.", false)
            val trouble = p.trouble
            if (trouble != null && trouble != was.trouble)
                out += Alert("printer-${p.id}", trouble.title, where + trouble.fix, true)
        }
        return out
    }
}
