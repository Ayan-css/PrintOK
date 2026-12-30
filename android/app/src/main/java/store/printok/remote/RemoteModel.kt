package store.printok.remote

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant

data class Ui(
    val signedIn: Boolean,
    val email: String,
    val look: String,
    val watching: Boolean,
    val signingIn: Boolean = false,
    val signInProblem: String? = null,
    val shop: Snapshot? = null,
    val printerId: String? = null,
    /** When the picture on screen was true. */
    val seenAt: Instant? = null,
    /** Set while the shop cannot be reached, with the last picture still showing. */
    val offline: String? = null,
    val busy: Set<String> = emptySet(),
    val orders: List<Order>? = null,
    val ordersProblem: String? = null,
    val search: String = "",
    val bucket: String = "all",
    val devices: Map<String, List<Device>> = emptyMap(),
    val code: PairingCode? = null,
) {
    val printer: PrinterState? get() = shop?.printers?.let { all -> all.firstOrNull { it.id == printerId } ?: all.firstOrNull() }
}

class RemoteModel(app: Application) : AndroidViewModel(app) {
    private val session = (app as RemoteApp).session
    private val api = (app as RemoteApp).api

    private val _ui = MutableStateFlow(Ui(session.signedIn, session.email.orEmpty(), session.look, session.watching))
    val ui = _ui.asStateFlow()

    private val _news = Channel<String>(Channel.BUFFERED)
    /** One line for the bottom of the screen, said once. */
    val news = _news.receiveAsFlow()

    private var search: Job? = null

    // --- Signing in ---------------------------------------------------------------

    fun signIn(email: String, password: String) {
        if (email.isBlank() || password.isEmpty()) {
            _ui.update { it.copy(signInProblem = "Enter the email and password you use for your dashboard.") }
            return
        }
        _ui.update { it.copy(signingIn = true, signInProblem = null) }
        viewModelScope.launch {
            val problem = attempt { api.signIn(email.trim(), password) }
            _ui.update { it.copy(signingIn = false, signInProblem = problem, signedIn = session.signedIn, email = session.email.orEmpty()) }
        }
    }

    fun signOut(why: String? = null) {
        WatchService.stop(getApplication())
        session.end()
        _ui.value = Ui(false, session.email.orEmpty(), session.look, false, signInProblem = why)
    }

    // --- Looking ------------------------------------------------------------------

    /** Runs for as long as the app is on screen. */
    suspend fun follow() {
        while (true) {
            if (_ui.value.signedIn) look()
            delay(if (_ui.value.offline == null) 5_000 else 8_000)
        }
    }

    suspend fun look() {
        try {
            val shop = api.snapshot()
            _ui.update { it.copy(shop = shop, seenAt = Instant.now(), offline = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Refused) {
            if (e.status == 401) signOut("Your session has ended. Sign in again.") else _ui.update { it.copy(offline = e.message) }
        } catch (e: Exception) {
            _ui.update { it.copy(offline = "No connection to PrintOk.") }
        }
    }

    fun choosePrinter(id: String) = _ui.update { it.copy(printerId = id) }

    // --- Doing --------------------------------------------------------------------

    fun approve(o: Order) = act(o.id, "${o.token} is on its way to the printer.") { api.approveCash(o.id) }
    fun release(o: Order) = act(o.id, "${o.token} is on its way to the printer.") { api.release(o.id) }

    fun decline(o: Order, reason: String) {
        var said: String? = null
        act(o.id, { said ?: "${o.token} was refused." }) { said = api.decline(o.id, reason) }
    }

    fun pause(p: PrinterState, minutes: Int?) = act(p.id, "Printing is paused.") { api.pause(p.id, minutes) }
    fun resume(p: PrinterState) = act(p.id, "Printing again.") { api.resume(p.id) }

    private fun act(id: String, done: String, what: suspend () -> Unit) = act(id, { done }, what)

    private fun act(id: String, done: () -> String, what: suspend () -> Unit) {
        // A second tap while the first is on its way must not be a second order.
        if (id in _ui.value.busy) return
        _ui.update { it.copy(busy = it.busy + id) }
        viewModelScope.launch {
            val problem = attempt { what() }
            // Looked at before the button comes back, so it never offers what was just done.
            look()
            if (_ui.value.orders != null) loadOrders()
            _ui.update { it.copy(busy = it.busy - id) }
            _news.send(problem ?: done())
        }
    }

    /** @return null if it worked, otherwise what to tell the person. */
    private suspend fun attempt(what: suspend () -> Unit): String? = try {
        what()
        null
    } catch (e: CancellationException) {
        throw e
    } catch (e: Refused) {
        e.message
    } catch (e: Exception) {
        "PrintOk could not be reached, so this may not have gone through. Check the connection and look again before repeating it."
    }

    // --- Orders -------------------------------------------------------------------

    fun find(text: String = _ui.value.search, bucket: String = _ui.value.bucket) {
        _ui.update { it.copy(search = text, bucket = bucket) }
        search?.cancel()
        search = viewModelScope.launch {
            delay(250)
            loadOrders()
        }
    }

    private suspend fun loadOrders() {
        var found: List<Order>? = null
        val problem = attempt { found = api.orders(_ui.value.search.trim(), _ui.value.bucket) }
        _ui.update { it.copy(orders = found ?: it.orders, ordersProblem = if (problem == null) null else "The list could not be loaded. Check the connection.") }
    }

    // --- PCs ----------------------------------------------------------------------

    fun loadDevices() {
        viewModelScope.launch {
            _ui.value.shop?.printers?.forEach { p ->
                attempt {
                    val list = api.devices(p.id)
                    _ui.update { it.copy(devices = it.devices + (p.id to list)) }
                }
            }
        }
    }

    fun removeDevice(p: PrinterState, d: Device) = act(d.id, "${d.name} can no longer print for this shop.") {
        api.removeDevice(p.id, d.id)
        val list = api.devices(p.id)
        _ui.update { it.copy(devices = it.devices + (p.id to list)) }
    }

    fun newCode(p: PrinterState) {
        viewModelScope.launch {
            val problem = attempt { val code = api.pairingCode(p.id); _ui.update { it.copy(code = code) } }
            if (problem != null) _news.send(problem)
        }
    }

    fun closeCode() { _ui.update { it.copy(code = null) }; loadDevices() }

    // --- Settings -----------------------------------------------------------------

    fun setLook(look: String) { session.look = look; _ui.update { it.copy(look = look) } }

    fun setWatching(on: Boolean) {
        session.watching = on
        if (on) WatchService.start(getApplication()) else WatchService.stop(getApplication())
        _ui.update { it.copy(watching = on) }
    }

    fun say(text: String) { _news.trySend(text) }
}
