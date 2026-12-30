package store.printok.remote

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.util.TimeZone

/** The server answered and said no. The message is the server's, written for a shop to read. */
class Refused(val status: Int, message: String) : Exception(message)

/** Every call the app makes. The same routes, and the same rights, as the web dashboard. */
class Api(private val session: Session) {

    suspend fun signIn(email: String, password: String) {
        val a = call("POST", "/api/merchant/login", JSONObject().put("email", email).put("password", password))
        session.token = a.getString("token")
        session.shopId = a.getJSONObject("user").getString("shopId")
        session.email = email
    }

    suspend fun snapshot(): Snapshot {
        val offset = TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000
        return Parse.snapshot(call("GET", "/api/shops/${shop()}/remote?utcOffsetMinutes=$offset"))
    }

    suspend fun orders(search: String, bucket: String): List<Order> {
        val q = URLEncoder.encode(search, "UTF-8")
        return Parse.orders(call("GET", "/api/shops/${shop()}/jobs?view=remote&limit=150&status=$bucket&q=$q").getJSONArray("jobs"))
    }

    suspend fun approveCash(id: String) = call("POST", "/api/print-jobs/$id/manual-override", JSONObject())
    suspend fun release(id: String) = call("POST", "/api/shops/${shop()}/jobs/$id/release", JSONObject())

    /** The server's own words on what happens to the customer's money, if there is any to return. */
    suspend fun decline(id: String, reason: String): String? =
        call("POST", "/api/shops/${shop()}/jobs/$id/decline", JSONObject().put("reason", reason)).optString("message").ifBlank { null }

    /** @param minutes null for as long as the server allows. */
    suspend fun pause(printer: String, minutes: Int?) =
        call("POST", "/api/printers/$printer/pause", JSONObject().apply { if (minutes != null) put("minutes", minutes) })

    suspend fun resume(printer: String) = call("POST", "/api/printers/$printer/resume", JSONObject())

    suspend fun devices(printer: String) = Parse.devices(call("GET", "/api/printers/$printer/devices").getJSONArray("devices"))
    suspend fun removeDevice(printer: String, device: String) =
        call("POST", "/api/printers/$printer/devices/$device/revoke", JSONObject().put("reason", "Removed from the Android app"))

    suspend fun pairingCode(printer: String): PairingCode {
        val a = call("POST", "/api/printers/$printer/pairing-code", JSONObject())
        return PairingCode(a.getString("code"), Instant.parse(a.getString("expiresAt")))
    }

    /** The poster's address and its code, as a picture. */
    suspend fun poster(printer: String): Pair<String, String> {
        val all = call("GET", "/api/merchant/me").getJSONArray("printers")
        val p = (0 until all.length()).map { all.getJSONObject(it) }.first { it.getString("id") == printer }
        return p.getString("qrTargetUrl") to p.getString("qrCodeDataUrl")
    }

    // --- As the shop's printer, with this phone's own key -------------------------

    suspend fun pair(code: String, name: String): Pair<String, String> {
        val a = call("POST", "/api/agent/pair", JSONObject().put("pairingCode", code).put("deviceName", name)
            .put("osVersion", "Android ${android.os.Build.VERSION.RELEASE}").put("agentVersion", VERSION))
        return a.getString("deviceId") to a.getString("deviceToken")
    }

    suspend fun heartbeat(paper: String) = call("POST", "/api/agent/heartbeat", JSONObject().put("paperStatus", paper), station = true)

    suspend fun pendingJobs(): List<StationJob> = Parse.stationJobs(call("GET", "/api/agent/jobs/pending", station = true).getJSONArray("jobs"))

    suspend fun report(job: String, state: String, problem: String? = null) =
        call("POST", "/api/agent/jobs/$job/status", JSONObject().put("printState", state).put("errorMessage", problem), station = true)

    suspend fun download(address: String, into: File) = withContext(Dispatchers.IO) {
        if (address.startsWith("data:")) { into.writeBytes(android.util.Base64.decode(address.substringAfter("base64,"), android.util.Base64.DEFAULT)); return@withContext }
        // Debug builds: "localhost" is the computer the API runs on, and this is not that computer.
        val url = if (BuildConfig.DEBUG) address.replace("//localhost:", "//10.0.2.2:") else address
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 15_000
            c.readTimeout = 60_000
            if (c.responseCode != 200) throw IOException("The document could not be fetched (${c.responseCode}).")
            c.inputStream.use { from -> into.outputStream().use { from.copyTo(it) } }
        } finally { c.disconnect() }
    }

    private fun shop() = session.shopId ?: throw Refused(401, "Sign in again.")

    private suspend fun call(method: String, path: String, body: JSONObject? = null, station: Boolean = false): JSONObject = withContext(Dispatchers.IO) {
        val c = URL(session.api + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 15_000
            c.readTimeout = 25_000
            c.setRequestProperty("Accept", "application/json")
            c.setRequestProperty("User-Agent", "PrintOkRemote/${BuildConfig.VERSION_NAME} (Android)")
            if (station) {
                c.setRequestProperty("x-agent-device-token", session.stationToken ?: throw Refused(401, "This phone is not connected to a printer."))
                c.setRequestProperty("x-agent-version", VERSION)
            } else session.token?.let { c.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }

            val status = c.responseCode
            val text = (if (status < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            val answer = runCatching { JSONObject(text) }.getOrNull()
            if (status >= 400) throw Refused(status, answer?.optString("error")?.ifBlank { null } ?: "PrintOk answered with an error ($status). Try again in a minute.")
            // A Wi-Fi sign-in page answers 200 with a web page.
            if (answer == null) throw IOException("The answer was not from PrintOk.")

            // A session in use renews itself; the same header the dashboard reads.
            c.getHeaderField("x-printok-session-renewed")?.let { session.token = it }
            answer
        } finally {
            c.disconnect()
        }
    }

    private companion object { const val VERSION = "android-${BuildConfig.VERSION_NAME}" }
}
