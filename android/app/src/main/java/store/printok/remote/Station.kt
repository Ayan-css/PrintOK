package store.printok.remote

import android.content.Context
import android.graphics.BitmapFactory
import android.net.wifi.WifiManager
import android.os.Build
import android.util.Base64
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import store.printok.remote.print.Abilities
import store.printok.remote.print.PrinterAddress
import store.printok.remote.print.PrinterRefused
import store.printok.remote.print.PrinterStatus
import store.printok.remote.print.WifiPrinter
import java.io.File
import java.io.IOException

/** What this phone is printing for its shop, and how that is going. */
data class StationUi(
    val printer: String? = null,
    val status: PrinterStatus? = null,
    /** The order on its way to the printer now. */
    val printing: String? = null,
    /** Set while the printer does not answer. */
    val missing: Boolean = false,
)

/** An order as the server hands it to whoever prints it. */
data class StationJob(val id: String, val token: String, val url: String, val checksum: String, val order: PrintOrder)

/**
 * The shop's PC, without the PC: collects paid orders, sends them to a Wi-Fi
 * printer, watches them come out, and says how it went.
 */
class Station(private val app: RemoteApp) {
    private val _ui = MutableStateFlow(StationUi(app.session.station?.name))
    val ui = _ui.asStateFlow()
    private val session get() = app.session
    private val api get() = app.api
    /** One document at a time, whether it is an order, a test page or a poster. */
    private val desk = Mutex()

    // --- Choosing a printer -------------------------------------------------------

    /** Asks a printer what it can do. Throws [PrinterRefused] with the reason when it is no use to us. */
    suspend fun meet(address: PrinterAddress): Pair<PrinterAddress, Abilities> = withContext(Dispatchers.IO) {
        val p = WifiPrinter(address)
        val a = try { p.abilities() } catch (e: IOException) {
            throw PrinterRefused("Nothing answered as a printer at ${address.host}. Check that it is on, and on the same Wi-Fi as this phone.")
        }
        if (a.way == null) throw PrinterRefused("${a.name} needs a driver, so it can only be used through a PC.")
        p.address to a
    }

    /** Makes this phone the shop's printer. */
    suspend fun open(printerId: String, name: String, address: PrinterAddress, a: Abilities) {
        val old = session.station
        if (old?.printerId != printerId) {
            val code = api.pairingCode(printerId).code
            val (device, token) = api.pair(code, phoneName())
            session.stationToken = token
            session.station = StationSettings(printerId, device, name, address, a.uuid)
        } else session.station = old.copy(name = name, address = address, uuid = a.uuid)
        _ui.value = StationUi(name, a.status)
        WatchService.start(app)
    }

    suspend fun close() {
        session.station?.let { s -> runCatching { api.removeDevice(s.printerId, s.deviceId) } }
        forget()
    }

    fun forget() {
        session.station = null
        session.stationToken = null
        _ui.value = StationUi()
    }

    private fun phoneName() = listOf(Build.MANUFACTURER.replaceFirstChar { it.uppercase() }, Build.MODEL.removePrefix(Build.MANUFACTURER).trim()).joinToString(" ")

    // --- The shop's own pages -------------------------------------------------------

    suspend fun testPage(shop: String): String? {
        val s = session.station ?: return "Choose a printer first."
        return print(null, PrintOrder("PrintOk test page", 1, colour = false, bothSides = false, paper = "A4", range = null, orientation = null), colourIfAble = true) { Papers(app).test(shop, s.name) }
    }

    suspend fun poster(shop: String): String? {
        val s = session.station ?: return "Choose a printer first."
        val (address, picture) = api.poster(s.printerId)
        val bytes = Base64.decode(picture.substringAfter("base64,"), Base64.DEFAULT)
        val code = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return "The poster could not be made. Try again."
        return print(null, PrintOrder("PrintOk poster", 1, colour = false, bothSides = false, paper = "A4", range = null, orientation = null), colourIfAble = true) { Papers(app).poster(shop, code, address.removePrefix("https://")) }
    }

    // --- The working day --------------------------------------------------------------

    /** Runs until the shop takes this phone's key away. */
    suspend fun work() = coroutineScope {
        val wifi = app.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "printok:station").apply { setReferenceCounted(false); acquire() }
        try {
            val beat = launch { heartbeat() }
            while (session.station != null) {
                try {
                    for (job in api.pendingJobs()) one(job)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Refused) {
                    if (e.status == 401) { dismissed(); break }
                } catch (e: Exception) {
                    // No connection. The orders are safe on the server.
                }
                delay(4_000)
            }
            beat.cancel()
        } finally {
            wifi.release()
        }
    }

    private fun dismissed() {
        val name = session.station?.name ?: return
        forget()
        Notify.send(app, Alert("station", "This phone no longer prints for your shop", "It was removed from the shop, so orders have stopped going to $name.", true))
    }

    private suspend fun heartbeat() {
        var silent = 0
        while (true) {
            val s = session.station ?: return
            val status = withContext(Dispatchers.IO) { runCatching { WifiPrinter(s.address).status() }.getOrNull() }
            silent = if (status == null) silent + 1 else 0
            // A long page can leave a small printer too busy to answer. Twice is a different matter.
            val missing = silent >= 2 && _ui.value.printing == null
            _ui.update { it.copy(printer = s.name, status = status ?: it.status, missing = missing) }
            if (missing) findAgain(s)
            runCatching { api.heartbeat(if (missing) "OFFLINE" else status?.code ?: "OK") }
            delay(15_000)
        }
    }

    private suspend fun findAgain(s: StationSettings) {
        val moved = runCatching { Discover(app).again(s.name) }.getOrNull() ?: return
        if (moved.host == s.address.host && moved.port == s.address.port) return
        // The same name is not proof. Two of the same model announce the same one.
        val same = withContext(Dispatchers.IO) { runCatching { WifiPrinter(moved.copy(pin = s.address.pin)).abilities().uuid }.getOrNull() }
        if (s.uuid != null && same == s.uuid) session.station = s.copy(address = moved.copy(tls = s.address.tls, pin = s.address.pin))
    }

    private suspend fun one(job: StationJob) {
        api.report(job.id, "Printing")
        _ui.update { it.copy(printing = job.token) }
        val problem = try {
            print(job.id, job.order) {
                val f = File(app.cacheDir, "order")
                try { api.download(job.url, f) } catch (e: IOException) { throw PrinterRefused("The document could not be fetched. Check this phone’s internet, then print it again.") }
                val sum = java.security.MessageDigest.getInstance("SHA-256").digest(f.readBytes()).joinToString("") { "%02x".format(it) }
                if (!sum.equals(job.checksum, true)) throw PrinterRefused("The file arrived damaged (checksum), so it was not printed. Ask the customer to send it again.")
                f
            }
        } finally {
            _ui.update { it.copy(printing = null) }
            // Customers' papers do not stay on the phone.
            app.cacheDir.listFiles()?.forEach { it.deleteRecursively() }
        }
        // The printing is done either way. Only the telling is retried.
        for (wait in listOf(0L, 2_000, 5_000, 15_000, 60_000)) {
            delay(wait)
            try { api.report(job.id, if (problem == null) "Printed" else "Failed", problem); return }
            catch (e: Refused) { return }
            catch (e: IOException) { /* again */ }
        }
    }

    /** @return null when it came out, otherwise what went wrong. */
    private suspend fun print(id: String?, order: PrintOrder, colourIfAble: Boolean = false, fetch: suspend () -> File): String? = desk.withLock {
        withContext(Dispatchers.IO) {
            val s = session.station ?: return@withContext "This phone is not connected to a printer."
            val folder = File(app.cacheDir, "print-${id ?: "own"}").apply { deleteRecursively(); mkdirs() }
            try {
                val file = fetch()
                val printer = WifiPrinter(s.address)
                val can = try { printer.abilities() } catch (e: IOException) {
                    return@withContext "${s.name} did not answer. Check that the printer is on and connected to the Wi-Fi."
                }
                val o = if (colourIfAble) order.copy(colour = can.colour) else order
                val ready = Document(file).use { Prepare.ready(it, o, can, folder) }
                repeat(ready.times) {
                    for (f in ready.files) {
                        val number = printer.print(order.title, ready.way, ready.sheet, f, ready.copies, ready.spans)
                        watch(printer, number)?.let { return@withContext it }
                    }
                }
                null
            } catch (e: PrinterRefused) {
                e.message
            } catch (e: IOException) {
                // Cut off part-way through sending. Some of it may be in the tray.
                "The connection to the printer broke while printing. Check the tray before printing it again."
            } catch (e: OutOfMemoryError) {
                "This document is too large for this phone to print."
            } finally {
                folder.deleteRecursively()
            }
        }
    }

    /** Waits for paper, and for somebody to load some if it has run out. */
    private suspend fun watch(printer: WifiPrinter, number: Int): String? {
        val started = System.currentTimeMillis()
        var heard = started
        while (true) {
            delay(1_500)
            val now = System.currentTimeMillis()
            val j = try { printer.job(number).also { heard = now } } catch (e: IOException) { null } catch (e: PrinterRefused) { null }
            if (j != null && j.finished) return if (j.printed) null else "The printer cancelled this before it finished. Look at its screen, and check the tray."
            if (now - heard > 90_000) return "The printer stopped answering before it finished. Check the tray before printing it again."
            if (now - started > 18 * 60_000) {
                printer.cancel(number)
                return "The printer has been waiting too long, for paper or for attention, so the order was stopped. Check the tray before printing it again."
            }
        }
    }
}
