package store.printok.remote

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withTimeoutOrNull
import store.printok.remote.print.PrinterAddress
import java.net.Inet4Address

data class Found(val name: String, val address: PrinterAddress)

/** Printers announce themselves on the Wi-Fi. This listens, which is all that "setting up" needs to be. */
class Discover(context: Context) {
    private val nsd = context.getSystemService(NsdManager::class.java)

    /** The printers heard so far, again each time there is another. */
    @Suppress("DEPRECATION") // The newer calls need Android 14, and most shops' spare phones are older.
    fun printers(): Flow<List<Found>> = callbackFlow {
        val heard = linkedMapOf<String, Found>()
        val queue = ArrayDeque<NsdServiceInfo>()
        var resolving = false

        // Older Androids resolve one at a time and fail the rest.
        fun next() {
            val s = synchronized(queue) { if (resolving) null else queue.removeFirstOrNull()?.also { resolving = true } } ?: return
            nsd.resolveService(s, object : NsdManager.ResolveListener {
                override fun onResolveFailed(info: NsdServiceInfo, error: Int) = done()
                override fun onServiceResolved(info: NsdServiceInfo) {
                    val host = info.host
                    if (host is Inet4Address) {
                        val txt = info.attributes
                        fun t(k: String) = txt[k]?.decodeToString()?.ifBlank { null }
                        val path = "/" + (t("rp") ?: "ipp/print").trimStart('/')
                        synchronized(heard) {
                            heard[info.serviceName] = Found(t("ty") ?: info.serviceName, PrinterAddress(host.hostAddress!!, info.port, path))
                            trySend(heard.values.toList())
                        }
                    }
                    done()
                }
                private fun done() { synchronized(queue) { resolving = false }; next() }
            })
        }

        val listener = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(s: NsdServiceInfo) { synchronized(queue) { queue += s }; next() }
            override fun onServiceLost(s: NsdServiceInfo) { synchronized(heard) { heard.remove(s.serviceName); trySend(heard.values.toList()) } }
            override fun onStartDiscoveryFailed(type: String, error: Int) { close() }
            override fun onStopDiscoveryFailed(type: String, error: Int) = Unit
            override fun onDiscoveryStarted(type: String) = Unit
            override fun onDiscoveryStopped(type: String) = Unit
        }
        nsd.discoverServices("_ipp._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        awaitClose { runCatching { nsd.stopServiceDiscovery(listener) } }
    }

    /** The router gave the printer another address overnight. Finds it again by the name it announces. */
    suspend fun again(name: String): PrinterAddress? = withTimeoutOrNull(8_000) {
        printers().map { all -> all.firstOrNull { it.name == name } }.firstOrNull { it != null }?.address
    }
}
