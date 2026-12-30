package store.printok.remote

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import store.printok.remote.print.PrinterAddress
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class StationSettings(val printerId: String, val deviceId: String, val name: String, val address: PrinterAddress, val uuid: String?) {
    fun write() = JSONObject().put("printerId", printerId).put("deviceId", deviceId).put("name", name).put("uuid", uuid)
        .put("host", address.host).put("port", address.port).put("path", address.path).put("tls", address.tls).put("pin", address.pin).toString()

    companion object {
        fun read(s: String) = JSONObject(s).let { o ->
            fun t(k: String) = if (o.isNull(k)) null else o.getString(k)
            StationSettings(o.getString("printerId"), o.getString("deviceId"), o.getString("name"), PrinterAddress(o.getString("host"), o.getInt("port"), o.getString("path"), o.getBoolean("tls"), t("pin")), t("uuid"))
        }
    }
}

/**
 * Who is signed in, and how this phone likes the app to behave.
 *
 * The session token can approve cash and refund customers, so it is encrypted
 * with a key that lives in the phone's keystore and cannot be copied off it.
 * The password is never kept.
 */
class Session(context: Context) {
    private val prefs = context.getSharedPreferences("printok", Context.MODE_PRIVATE)

    var token: String?
        get() = prefs.getString("token", null)?.let(::open)
        set(value) = prefs.edit().apply { if (value == null) remove("token") else putString("token", seal(value)) }.apply()

    var shopId: String?
        get() = prefs.getString("shopId", null)
        set(value) = prefs.edit().putString("shopId", value).apply()

    /** For the sign-in box, so only the password is typed again. */
    var email: String?
        get() = prefs.getString("email", null)
        set(value) = prefs.edit().putString("email", value).apply()

    /** "system", "light" or "dark". */
    var look: String
        get() = prefs.getString("look", "system") ?: "system"
        set(value) = prefs.edit().putString("look", value).apply()

    var watching: Boolean
        get() = prefs.getBoolean("watching", false)
        set(value) = prefs.edit().putBoolean("watching", value).apply()

    /** Debug builds only: an API on the computer the phone is attached to. */
    var api: String
        get() = (if (BuildConfig.DEBUG) prefs.getString("api", null) else null) ?: BuildConfig.API
        set(value) { if (BuildConfig.DEBUG) prefs.edit().putString("api", value).apply() }

    /** The Wi-Fi printer this phone prints to, when it does the PC's job. */
    var station: StationSettings?
        get() = prefs.getString("station", null)?.let { runCatching { StationSettings.read(it) }.getOrNull() }
        set(value) = prefs.edit().apply { if (value == null) remove("station") else putString("station", value.write()) }.apply()

    /** This phone's own key, like a PC's: it can print for the shop and nothing else, and the shop can cancel it. */
    var stationToken: String?
        get() = prefs.getString("stationToken", null)?.let(::open)
        set(value) = prefs.edit().apply { if (value == null) remove("stationToken") else putString("stationToken", seal(value)) }.apply()

    val signedIn get() = shopId != null && token != null

    fun end() {
        prefs.edit().remove("token").remove("shopId").putBoolean("watching", false).apply()
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEY, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build(),
            )
            generateKey()
        }
    }

    private fun seal(text: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(c.iv + c.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    /** Null if the key is gone, which means signing in again and nothing worse. */
    private fun open(sealed: String): String? = runCatching {
        val b = Base64.decode(sealed, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12)) }
        String(c.doFinal(b, 12, b.size - 12))
    }.getOrNull()

    private companion object { const val KEY = "printok-session" }
}
