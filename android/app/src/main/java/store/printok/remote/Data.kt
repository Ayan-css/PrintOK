package store.printok.remote

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/** An order, with what the server says can be done about it. */
data class Order(
    val id: String,
    val token: String,
    val file: String,
    val pages: Int,
    val copies: Int,
    val colour: Boolean,
    val bothSides: Boolean,
    val paper: String?,
    val pricePaise: Int,
    val customer: String?,
    val state: String,
    val payment: String,
    val problem: String?,
    val created: Instant?,
    val actions: Set<String>,
) {
    val isPaid get() = payment == "Paid"
    val needsCash get() = "approve" in actions
    val isHeld get() = "release" in actions
    val isDone get() = state in setOf("Printed", "ReadyForCollection", "Completed")
    val isProblem get() = state in setOf("Failed", "RequiresShopAction")
    val isPrinting get() = state in setOf("Assigned", "Downloading", "Printing")
}

data class PrinterState(
    val id: String,
    val name: String,
    val online: Boolean,
    val lastSeen: Instant?,
    val paper: String,
    val pausedUntil: Instant?,
    val waiting: Int,
    /** A phone printing to a Wi-Fi printer, rather than a PC. */
    val byPhone: Boolean = false,
) {
    val keeper get() = if (byPhone) "shop phone" else "shop PC"

    /** What is wrong with the printer, or null. The codes are the ones the Windows app sends. */
    val trouble: Trouble?
        get() = if (!online) null else when (paper) {
            "OUT_OF_PAPER" -> Trouble("Out of paper", "Load the tray. Printing carries on by itself.")
            "PAPER_JAM" -> Trouble("Paper is jammed", "Open the printer and clear the paper.")
            "PAPER_PROBLEM" -> Trouble("Paper problem", "Check the tray and the paper path.")
            "DOOR_OPEN" -> Trouble("A cover is open", "Close the printer’s cover.")
            "OFFLINE" -> Trouble("The printer is off", if (byPhone) "The phone is on, but the printer is switched off or has left the Wi-Fi." else "The PC is on, but the printer is switched off or unplugged.")
            "PAUSED" -> Trouble("Paused in Windows", "Open the printer in Windows on the PC and choose Resume.")
            "NO_PRINTER" -> Trouble("No printer chosen", "Choose one on the PC, on the Printer screen.")
            "ERROR" -> Trouble("The printer needs attention", "Look at its own screen or lights.")
            else -> null
        }
}

data class Trouble(val title: String, val fix: String)

data class Today(val orders: Int, val printed: Int, val pages: Int, val valuePaise: Int)

/** Everything on the Shop screen, from one answer, so it can never disagree with itself. */
data class Snapshot(
    val shopId: String,
    val shopName: String,
    val email: String,
    val role: String,
    val printers: List<PrinterState>,
    val today: Today,
    val cash: List<Order>,
    val held: List<Order>,
    val attention: List<Order>,
    val printing: List<Order>,
    val recent: List<Order>,
)

data class Device(val id: String, val name: String, val version: String?, val lastSeen: Instant?)

data class PairingCode(val code: String, val expires: Instant)

object Parse {
    fun snapshot(o: JSONObject): Snapshot {
        val shop = o.getJSONObject("shop")
        val user = o.getJSONObject("user")
        val today = o.getJSONObject("today")
        return Snapshot(
            shopId = shop.getString("id"),
            shopName = shop.getString("name"),
            email = user.optString("email"),
            role = user.optString("role"),
            printers = o.getJSONArray("printers").map { p ->
                PrinterState(
                    id = p.getString("id"),
                    name = p.getString("name"),
                    online = p.getBoolean("isOnline"),
                    lastSeen = p.instant("lastSeen"),
                    paper = p.text("paperStatus") ?: "UNKNOWN",
                    pausedUntil = p.instant("pausedUntil"),
                    waiting = p.optInt("waiting"),
                    byPhone = p.text("printsFrom") == "phone",
                )
            },
            today = Today(today.getInt("orders"), today.getInt("printed"), today.getInt("pages"), today.getInt("valueInCents")),
            cash = orders(o.getJSONArray("cash")),
            held = orders(o.getJSONArray("held")),
            attention = orders(o.getJSONArray("attention")),
            printing = orders(o.getJSONArray("printing")),
            recent = orders(o.getJSONArray("recent")),
        )
    }

    fun orders(a: JSONArray): List<Order> = a.map { j ->
        Order(
            id = j.getString("id"),
            token = j.text("tokenNumber") ?: "",
            file = j.getString("fileName"),
            pages = j.optInt("pageCount", 1),
            copies = j.optInt("copies", 1),
            colour = j.optBoolean("isColor"),
            bothSides = j.optBoolean("isDuplex"),
            paper = j.text("paperSize"),
            pricePaise = j.optInt("totalPriceInCents"),
            customer = j.text("customerName"),
            state = j.optString("printState"),
            payment = j.optString("paymentState"),
            problem = j.text("problem"),
            created = j.instant("createdAt"),
            actions = j.optJSONArray("actions")?.let { x -> (0 until x.length()).map { x.getString(it) }.toSet() } ?: emptySet(),
        )
    }

    fun stationJobs(a: JSONArray): List<StationJob> = a.map { j ->
        StationJob(
            id = j.getString("id"),
            token = j.text("tokenNumber") ?: "",
            url = j.getString("fileUrl"),
            checksum = j.optString("fileChecksum"),
            order = PrintOrder(
                title = listOfNotNull(j.text("tokenNumber"), j.optString("fileName")).joinToString(" "),
                copies = j.optInt("copies", 1).coerceIn(1, 999),
                colour = j.optBoolean("isColor"),
                bothSides = j.optBoolean("isDuplex"),
                paper = j.text("paperSize") ?: "A4",
                range = j.text("pageRange"),
                orientation = j.text("orientation"),
            ),
        )
    }

    fun devices(a: JSONArray): List<Device> = a.map { it }
        .filter { it.optString("status") == "active" }
        .map { d -> Device(d.getString("id"), d.text("deviceName") ?: "Shop PC", d.text("agentVersion"), d.instant("lastSeenAt")) }

    private fun <T> JSONArray.map(f: (JSONObject) -> T): List<T> = (0 until length()).map { f(getJSONObject(it)) }

    /** org.json turns a missing string into "" and a null one into "null". */
    private fun JSONObject.text(key: String): String? = if (isNull(key)) null else optString(key).ifBlank { null }
    private fun JSONObject.instant(key: String): Instant? = text(key)?.let { runCatching { Instant.parse(it) }.getOrNull() }
}
