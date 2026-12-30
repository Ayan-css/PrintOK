package store.printok.remote.print

import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.security.MessageDigest
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

/** Where a printer is. [pin] is its certificate, remembered from the day it was chosen. */
data class PrinterAddress(val host: String, val port: Int = 631, val path: String = "/ipp/print", val tls: Boolean = false, val pin: String? = null) {
    val uri get() = "${if (tls) "ipps" else "ipp"}://${if (':' in host) "[$host]" else host}:$port$path"
}

/** The printer said no, or cannot do it. The message is for the shop. */
class PrinterRefused(message: String) : Exception(message)

data class Abilities(
    val name: String,
    val formats: Set<String>,
    val colour: Boolean,
    val bothSides: Boolean,
    val media: Set<String>,
    val dpi: Int,
    val greyRaster: Boolean,
    val colourRaster: Boolean,
    val back: Turn,
    val pageRanges: Boolean,
    /** The same for the printer's whole life, whatever address the router gives it today. */
    val uuid: String?,
    val status: PrinterStatus
) {
    /** The best way to send pages, or null when the printer needs a driver after all. */
    val way: Way? get() = when {
        "image/pwg-raster" in formats -> Way.Pwg
        "image/urf" in formats -> Way.Urf
        "application/pdf" in formats -> Way.Pdf
        "image/jpeg" in formats -> Way.Jpeg
        else -> null
    }
    val papers: List<String> get() = Sheet.PAPER.filterValues { it in media }.keys.toList()
}

enum class Way(val mime: String) { Pwg("image/pwg-raster"), Urf("image/urf"), Pdf("application/pdf"), Jpeg("image/jpeg") }

/** The codes are the ones the Windows app sends, so the shop sees one vocabulary. */
data class PrinterStatus(val code: String, val stopped: Boolean, val low: String? = null)

data class JobStatus(val finished: Boolean, val printed: Boolean, val stopped: Boolean)

/** One printer on the Wi-Fi. */
class WifiPrinter(var address: PrinterAddress, private val who: String = "PrintOk") {

    fun abilities(): Abilities {
        val a = ask(Ipp.request(Ipp.GET_PRINTER, address.uri).add(Ipp.KEYWORD, "requested-attributes", "all", "media-col-database"))
        val resolutions = (a["pwg-raster-document-resolution-supported"] + a["printer-resolution-supported"]).filterIsInstance<Resolution>().filter { it.x == it.y }.map { it.x }
        val urf = a.texts("urf-supported").flatMap { it.split(',') }
        val urfDpi = urf.firstOrNull { it.startsWith("RS") }?.drop(2)?.split('-')?.mapNotNull { it.toIntOrNull() }.orEmpty()
        val formats = a.texts("document-format-supported").map { it.lowercase() }.toSet()
        val all = if ("image/pwg-raster" in formats || urfDpi.isEmpty()) resolutions else urfDpi
        val types = a.texts("pwg-raster-document-type-supported")
        val colourModes = a.texts("print-color-mode-supported")
        val pwg = "image/pwg-raster" in formats
        val back = a.text("pwg-raster-document-sheet-back") ?: when { "DM2" in urf -> "flipped"; "DM3" in urf -> "rotated"; else -> "normal" }
        return Abilities(
            name = a.text("printer-make-and-model") ?: a.text("printer-name") ?: "Wi-Fi printer",
            formats = formats,
            colour = a["color-supported"].firstOrNull() == true || "color" in colourModes,
            bothSides = a.texts("sides-supported").contains("two-sided-long-edge"),
            media = (a.texts("media-supported") + a.texts("media-ready")).toSet(),
            // 300 is what a page of text needs. More is asked for only of a printer that has no 300.
            dpi = when { all.isEmpty() || 300 in all -> 300; else -> all.filter { it in 200..720 }.minOrNull() ?: all.minOrNull() ?: 300 },
            greyRaster = if (pwg) types.isEmpty() || "sgray_8" in types else urf.isEmpty() || "W8" in urf,
            colourRaster = if (pwg) "srgb_8" in types else "SRGB24" in urf,
            back = when (back) { "rotated" -> Turn.Around; "flipped" -> Turn.Mirror; else -> Turn.None },
            pageRanges = a["page-ranges-supported"].firstOrNull() == true,
            uuid = a.text("printer-uuid"),
            status = status(a)
        )
    }

    fun status(): PrinterStatus = status(ask(Ipp.request(Ipp.GET_PRINTER, address.uri)
        .add(Ipp.KEYWORD, "requested-attributes", "printer-state", "printer-state-reasons", "printer-is-accepting-jobs")))

    private fun status(a: Ipp): PrinterStatus {
        val reasons = a.texts("printer-state-reasons")
        fun any(vararg words: String) = reasons.any { r -> !r.endsWith("-report") && words.any { it in r } }
        val stopped = a.number("printer-state") == 5
        // Some printers warn long before they stop. "media-low" is not "out of paper".
        return PrinterStatus(
            when {
                any("media-jam") -> "PAPER_JAM"
                any("media-empty", "media-needed") -> "OUT_OF_PAPER"
                any("cover-open", "door-open", "interlock-open") -> "DOOR_OPEN"
                any("toner-empty", "marker-supply-empty", "ink-empty") && stopped -> "ERROR"
                stopped && any("paused") -> "PAUSED"
                stopped -> "ERROR"
                a["printer-is-accepting-jobs"].firstOrNull() == false -> "ERROR"
                else -> "OK"
            },
            stopped,
            when { any("toner-low", "marker-supply-low") -> "Toner or ink is low"; any("media-low") -> "Paper is running low"; else -> null }
        )
    }

    /** @return the printer's number for the job. */
    fun print(title: String, way: Way, sheet: Sheet, file: File, copies: Int = 1, pages: List<IntRange> = emptyList()): Int {
        val r = Ipp.request(Ipp.PRINT_JOB, address.uri)
            .add(Ipp.NAME, "requesting-user-name", who)
            .add(Ipp.NAME, "job-name", title.take(120))
            .add(Ipp.MIME, "document-format", way.mime)
            .group(Ipp.JOB)
            .add(Ipp.KEYWORD, "media", sheet.media)
            .add(Ipp.KEYWORD, "sides", if (sheet.bothSides) "two-sided-long-edge" else "one-sided")
            .add(Ipp.KEYWORD, "print-color-mode", if (sheet.colour) "color" else "monochrome")
        if (copies > 1) r.add(Ipp.INTEGER, "copies", copies)
        if (pages.isNotEmpty()) r.add(Ipp.RANGE, "page-ranges", *pages.toTypedArray())
        val a = ask(r, file)
        return a.number("job-id") ?: throw PrinterRefused("The printer took the pages but gave no job number.")
    }

    fun job(id: Int): JobStatus {
        val a = try {
            ask(Ipp.request(Ipp.GET_JOB, address.uri).add(Ipp.INTEGER, "job-id", id).add(Ipp.KEYWORD, "requested-attributes", "job-state", "job-state-reasons"))
        } catch (e: NotFound) {
            // Many printers forget a job the moment it is done.
            return JobStatus(true, true, false)
        }
        // 3 waiting, 4 held, 5 printing, 6 stopped, 7 cancelled, 8 aborted, 9 done
        val s = a.number("job-state") ?: 5
        return JobStatus(s >= 7, s == 9, s == 6)
    }

    fun cancel(id: Int) { runCatching { ask(Ipp.request(Ipp.CANCEL_JOB, address.uri).add(Ipp.INTEGER, "job-id", id).add(Ipp.NAME, "requesting-user-name", who)) } }

    private class NotFound : Exception()

    private fun ask(request: Ipp, file: File? = null): Ipp {
        val answer = try {
            post(request, file)
        } catch (e: NeedsTls) {
            // Newer printers insist on it. Their certificates are their own, so the
            // first one seen is remembered and nothing else is accepted after it.
            address = address.copy(tls = true)
            post(Ipp.request(request.code, address.uri).also { r ->
                request.groups.forEachIndexed { i, g -> if (i == 0) g.second.drop(3).forEach { r.copy(it, request) } else { r.group(g.first); g.second.forEach { r.copy(it, request) } } }
            }, file)
        }
        if (answer.ok) return answer
        throw when (answer.code) {
            0x0406 -> NotFound()
            0x0401, 0x0402, 0x0403 -> PrinterRefused("The printer wants a password. Turn off printing restrictions in its settings, then try again.")
            0x040A -> PrinterRefused("The printer does not take this kind of page. Update its software, or use a PC for it.")
            0x040B -> PrinterRefused("The printer cannot print this job’s paper or settings.")
            0x0506, 0x0507, 0x0503 -> PrinterRefused("The printer is busy or not taking jobs.")
            else -> PrinterRefused("The printer refused the job (${Integer.toHexString(answer.code)}${answer.text("status-message")?.let { ": $it" } ?: ""}).")
        }
    }

    // ---------------------------------------------------------------------- wire ---

    private class NeedsTls : IOException()

    /**
     * HTTP by hand, because a printer on the Wi-Fi is not a website: it has no
     * name, no certificate anyone else would trust, and often no encryption.
     * Android rightly forbids all of that for ordinary connections, and the rest
     * of the app keeps to it.
     */
    private fun post(request: Ipp, file: File?): Ipp {
        val plain = Socket()
        try {
            plain.connect(InetSocketAddress(address.host, address.port), 8_000)
            // A small printer can think about a full page for a long time.
            plain.soTimeout = if (file == null) 15_000 else 180_000
            val socket = if (address.tls) secure(plain) else plain
            val out = socket.getOutputStream().buffered(1 shl 16)
            val head = request.bytes()
            out.write(("POST ${address.path} HTTP/1.1\r\nHost: ${address.host}:${address.port}\r\nUser-Agent: PrintOk\r\nContent-Type: application/ipp\r\n" +
                "Content-Length: ${head.size + (file?.length() ?: 0)}\r\nConnection: close\r\n\r\n").toByteArray())
            out.write(head)
            try {
                file?.inputStream()?.use { it.copyTo(out, 1 shl 16) }
                out.flush()
            } catch (e: IOException) {
                // It hung up part-way. If it said why first, that is the better answer.
                return runCatching { answer(BufferedInputStream(socket.getInputStream())) }.getOrElse { throw e }
            }
            return answer(BufferedInputStream(socket.getInputStream()))
        } finally {
            plain.close()
        }
    }

    private fun answer(input: InputStream): Ipp {
        while (true) {
            val status = line(input).split(' ').getOrNull(1)?.toIntOrNull() ?: throw IOException("That is not a printer.")
            var length = -1L
            var chunked = false
            while (true) {
                val h = line(input)
                if (h.isEmpty()) break
                val value = h.substringAfter(':').trim()
                when (h.substringBefore(':').lowercase()) {
                    "content-length" -> length = value.toLongOrNull() ?: -1
                    "transfer-encoding" -> chunked = value.contains("chunked", true)
                }
            }
            when {
                status == 100 -> { /* and now the real one */ }
                status == 426 || status in 301..308 -> throw NeedsTls()
                status == 401 || status == 403 -> throw PrinterRefused("The printer wants a password. Turn off printing restrictions in its settings, then try again.")
                status == 404 -> throw PrinterRefused("There is a device at that address, but it is not answering as a printer.")
                status != 200 -> throw IOException("The printer answered with an error ($status).")
                else -> return Ipp.read(ByteArrayInputStream(if (chunked) chunks(input) else if (length >= 0) exactly(input, length.toInt()) else input.readBytes()))
            }
        }
    }

    private fun line(input: InputStream): String {
        val b = StringBuilder()
        while (b.length < 8192) {
            val c = input.read()
            if (c < 0) { if (b.isEmpty()) throw IOException("The printer hung up."); break }
            if (c == '\n'.code) break
            if (c != '\r'.code) b.append(c.toChar())
        }
        return b.toString()
    }

    private fun exactly(input: InputStream, n: Int): ByteArray {
        if (n > 8_000_000) throw IOException("That answer is too long to be a printer’s.")
        val b = ByteArray(n)
        java.io.DataInputStream(input).readFully(b)
        return b
    }

    private fun chunks(input: InputStream): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        while (true) {
            val n = line(input).substringBefore(';').trim().toInt(16)
            if (n == 0) return out.toByteArray()
            out.write(exactly(input, n))
            line(input)
        }
    }

    private fun secure(plain: Socket): SSLSocket {
        var seen: String? = null
        val trust = object : X509TrustManager {
            override fun checkClientTrusted(c: Array<X509Certificate>, t: String) = Unit
            override fun checkServerTrusted(c: Array<X509Certificate>, t: String) {
                seen = MessageDigest.getInstance("SHA-256").digest(c[0].encoded).joinToString("") { "%02x".format(it) }
                if (address.pin != null && address.pin != seen) throw java.security.cert.CertificateException("Another device is answering at the printer’s address.")
            }
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        val context = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), null) }
        val s = context.socketFactory.createSocket(plain, address.host, address.port, true) as SSLSocket
        try {
            s.startHandshake()
        } catch (e: IOException) {
            if (address.pin != null && seen != null && address.pin != seen) throw PrinterRefused("A different device is answering at this printer’s address. Choose the printer again.")
            throw e
        }
        address = address.copy(pin = seen)
        return s
    }
}
