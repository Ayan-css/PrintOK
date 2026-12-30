package store.printok.remote

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class ShopTest {
    private val now = Instant.parse("2026-12-30T05:00:00Z")
    private val printer = PrinterState("prn", "HP", true, now, "OK", null, 0)
    private fun order(id: String, state: String = "AwaitingPayment", actions: Set<String> = setOf("approve", "decline"), problem: String? = null) =
        Order(id, "#0$id", "notes.pdf", 4, 2, false, true, "A4", 4000, "Rahul", state, "Pending", problem, now, actions)
    private fun shop(p: PrinterState = printer, cash: List<Order> = emptyList(), attention: List<Order> = emptyList(), printing: List<Order> = emptyList()) =
        Snapshot("shp", "Sharma", "o@example.com", "owner", listOf(p), Today(0, 0, 0, 0), cash, emptyList(), attention, printing, emptyList())
    private fun headline(p: PrinterState, s: Snapshot = shop(p)) = Shop.headline(s, p, now)

    @Test fun `the shop is open only when an order would print`() {
        assertTrue(headline(printer).open)
        assertFalse(headline(printer.copy(online = false)).open)
        val paused = headline(printer.copy(pausedUntil = now.plusSeconds(600)))
        assertFalse(paused.open)
        assertEquals(Headline.Main.Resume, paused.main)
        // A pause that has run out is no pause.
        assertTrue(headline(printer.copy(pausedUntil = now.minusSeconds(1))).open)
    }

    @Test fun `a PC that is off outranks everything, and one never seen is offered a code`() {
        assertEquals("The shop PC is off", headline(printer.copy(online = false, paper = "OUT_OF_PAPER")).title)
        assertEquals(Headline.Main.Connect, headline(printer.copy(online = false, lastSeen = null)).main)
        assertEquals("Out of paper", headline(printer.copy(paper = "OUT_OF_PAPER")).title)
        // Most cheap printers tell Windows nothing. Silence is not trouble.
        assertNull(printer.copy(paper = "UNKNOWN").trouble)
    }

    @Test fun `alerts are for changes and are said once`() {
        val a = order("1")
        assertEquals(emptyList<Alert>(), Alerts.between(null, shop(cash = listOf(a))))
        assertEquals(listOf("cash-1"), Alerts.between(shop(), shop(cash = listOf(a))).map { it.key })
        assertEquals(emptyList<Alert>(), Alerts.between(shop(cash = listOf(a)), shop(cash = listOf(a))))
        assertEquals("Collect ₹40 for #01", Alerts.between(shop(), shop(cash = listOf(a))).single().title)

        val failed = order("2", "Failed", emptySet(), "Out of toner.")
        assertEquals("Out of toner.", Alerts.between(shop(), shop(attention = listOf(failed))).single().text)

        val empty = printer.copy(paper = "OUT_OF_PAPER")
        assertEquals("Out of paper", Alerts.between(shop(), shop(empty)).single().title)
        assertEquals(emptyList<Alert>(), Alerts.between(shop(empty), shop(empty)))
        assertEquals("The shop PC went offline", Alerts.between(shop(), shop(printer.copy(online = false))).single().title)
        assertFalse(Alerts.between(shop(printer.copy(online = false)), shop()).single().urgent)
    }

    @Test fun `the server's nulls stay nulls`() {
        val o = JSONObject("""{"id":"j1","tokenNumber":null,"fileName":"a.pdf","pageCount":2,"copies":1,"isColor":true,"isDuplex":false,"paperSize":null,
            "totalPriceInCents":1250,"customerName":null,"printState":"Printed","paymentState":"Paid","problem":null,"createdAt":"2026-12-30T04:00:00.000Z","actions":[]}""")
        val order = Parse.orders(org.json.JSONArray().put(o)).single()
        assertEquals("", order.token)
        assertNull(order.customer)
        assertNull(order.problem)
        assertTrue(order.isDone)
        assertEquals("2 pages, colour", Say.details(order))
    }

    @Test fun `money and time read the way a shop says them`() {
        assertEquals("₹40", Say.rupees(4000))
        assertEquals("₹12.50", Say.rupees(1250))
        assertEquals("₹1,00,000", Say.rupees(1_00_000_00))
        assertEquals("10:30 am", Say.clock(now, ZoneId.of("Asia/Kolkata")))
        assertEquals("Yesterday, 10:30 am", Say.whenAt(now.minusSeconds(86_400), now, ZoneId.of("Asia/Kolkata")))
        assertEquals("1 minute ago", Say.ago(now.minusSeconds(75), now))
    }

    @Test fun `a shop that prints from a phone is told about its phone`() {
        assertEquals("The shop phone is off", headline(printer.copy(online = false, byPhone = true)).title)
        assertEquals("The shop phone went offline", Alerts.between(shop(printer.copy(byPhone = true)), shop(printer.copy(online = false, byPhone = true))).single().title)
    }
}
