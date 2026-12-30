package store.printok.remote.print

import java.io.DataOutputStream
import java.io.OutputStream

/** A page as rows of pixels, given a few at a time so a whole A3 sheet is never held in memory. */
interface PageRows {
    val width: Int
    val height: Int
    /** Fills [into] with [rows] rows of 0xAARRGGBB starting at [top]. */
    fun read(top: Int, rows: Int, into: IntArray)
}

enum class Turn { None, Around, Mirror }

/** The page as the back of a sheet needs it. Printers differ in how they flip paper, and say so. */
class Turned(private val page: PageRows, private val turn: Turn) : PageRows {
    override val width = page.width
    override val height = page.height
    override fun read(top: Int, rows: Int, into: IntArray) {
        if (turn == Turn.None) return page.read(top, rows, into)
        page.read(height - top - rows, rows, into)
        // Both turn the page upside down; Around also reverses each row.
        if (turn == Turn.Around) into.reverseFirst(rows * width)
        else for (r in 0 until rows / 2) for (x in 0 until width) {
            val a = r * width + x; val b = (rows - 1 - r) * width + x
            val t = into[a]; into[a] = into[b]; into[b] = t
        }
    }
    private fun IntArray.reverseFirst(n: Int) { for (i in 0 until n / 2) { val t = this[i]; this[i] = this[n - 1 - i]; this[n - 1 - i] = t } }
}

/**
 * Writes pages as PWG Raster (PWG 5102.4) or as Apple's URF. Two headers around
 * the same simple compression; between them, every driverless printer takes one.
 */
class RasterWriter(private val out: OutputStream, private val apple: Boolean, private val sheet: Sheet, pageCount: Int) {
    private val d = DataOutputStream(out)
    private val total = pageCount
    private val bytesPerPixel = if (sheet.colour) 3 else 1

    init {
        if (apple) { out.write("UNIRAST".toByteArray()); out.write(0); d.writeInt(pageCount) } else out.write("RaS2".toByteArray())
    }

    fun page(page: PageRows, back: Turn = Turn.None) {
        if (apple) appleHeader(page) else pwgHeader(page, back)
        rows(Turned(page, back))
    }

    fun finish() = d.flush()

    private fun appleHeader(p: PageRows) {
        val h = java.nio.ByteBuffer.allocate(32)
        h.put((bytesPerPixel * 8).toByte())
        h.put((if (sheet.colour) 1 else 0).toByte()) // sRGB, or grey
        h.put((if (sheet.bothSides) 3 else 1).toByte()) // turned on the long edge, or one side
        h.put(4.toByte()) // normal quality
        h.putInt(12, p.width).putInt(16, p.height).putInt(20, sheet.dpi)
        d.write(h.array())
    }

    private fun pwgHeader(p: PageRows, back: Turn) {
        val h = java.nio.ByteBuffer.allocate(1796)
        fun words(at: Int, text: String) { text.toByteArray().forEachIndexed { i, b -> h.put(at + i, b) } }
        words(0, "PwgRaster")
        h.putInt(272, if (sheet.bothSides) 1 else 0)
        h.putInt(276, sheet.dpi).putInt(280, sheet.dpi)
        h.putInt(340, 1) // copies are sent as copies, not asked for
        h.putInt(352, Math.round(p.width * 72f / sheet.dpi)).putInt(356, Math.round(p.height * 72f / sheet.dpi))
        h.putInt(372, p.width).putInt(376, p.height)
        h.putInt(384, 8).putInt(388, bytesPerPixel * 8).putInt(392, p.width * bytesPerPixel)
        h.putInt(400, if (sheet.colour) 19 else 18) // sRGB, or sGray
        h.putInt(420, bytesPerPixel)
        h.putInt(452, total)
        h.putInt(456, if (back == Turn.Around) -1 else 1).putInt(460, if (back == Turn.None) 1 else -1)
        h.putInt(472, p.width).putInt(476, p.height)
        h.putInt(480, 0xFFFFFF)
        words(1732, sheet.media)
        d.write(h.array())
    }

    private fun rows(p: PageRows) {
        val band = minOf(p.height, maxOf(16, 3_000_000 / p.width))
        val pixels = IntArray(band * p.width)
        var held: ByteArray? = null
        var repeats = 0
        var row = ByteArray(p.width * bytesPerPixel)
        var spare = ByteArray(row.size)
        var top = 0
        while (top < p.height) {
            val n = minOf(band, p.height - top)
            p.read(top, n, pixels)
            for (r in 0 until n) {
                line(pixels, r * p.width, row)
                val h = held
                if (h != null && repeats < 256 && h.contentEquals(row)) { repeats++; continue }
                if (h != null) { emit(h, repeats); spare = h }
                held = row; row = spare; repeats = 1
                if (h == null) row = ByteArray(row.size)
            }
            top += n
        }
        held?.let { emit(it, repeats) }
    }

    private fun line(px: IntArray, from: Int, into: ByteArray) {
        var o = 0
        for (i in from until from + into.size / bytesPerPixel) {
            val c = px[i]
            val r = c shr 16 and 255; val g = c shr 8 and 255; val b = c and 255
            if (bytesPerPixel == 3) { into[o++] = r.toByte(); into[o++] = g.toByte(); into[o++] = b.toByte() }
            // The same weights the Windows app uses, so a grey print matches from either.
            else into[o++] = ((r * 299 + g * 587 + b * 114 + 500) / 1000).toByte()
        }
    }

    /** One row and how often it repeats, as runs of the same pixel and runs of different ones. */
    private val packed = java.io.ByteArrayOutputStream(1 shl 16)
    private fun emit(row: ByteArray, times: Int) {
        packed.reset()
        packed.write(times - 1)
        val n = row.size / bytesPerPixel
        fun same(a: Int, b: Int): Boolean {
            for (k in 0 until bytesPerPixel) if (row[a * bytesPerPixel + k] != row[b * bytesPerPixel + k]) return false
            return true
        }
        var i = 0
        while (i < n) {
            var run = 1
            while (i + run < n && run < 128 && same(i, i + run)) run++
            if (run > 1 || i == n - 1) {
                packed.write(run - 1)
                packed.write(row, i * bytesPerPixel, bytesPerPixel)
                i += run
            } else {
                var end = i + 1
                while (end < n && end - i < 128 && !(end + 1 < n && same(end, end + 1))) end++
                val count = end - i
                if (count == 1) packed.write(0) else packed.write(257 - count)
                packed.write(row, i * bytesPerPixel, count * bytesPerPixel)
                i = end
            }
        }
        packed.writeTo(d)
    }
}

/** The paper and how to mark it. */
data class Sheet(val media: String, val dpi: Int, val colour: Boolean, val bothSides: Boolean) {
    /** Millimetres, from the name: iso_a4_210x297mm, na_letter_8.5x11in. */
    val size: Pair<Double, Double> get() {
        val m = Regex("""_([\d.]+)x([\d.]+)(mm|in)$""").find(media) ?: return 210.0 to 297.0
        val k = if (m.groupValues[3] == "in") 25.4 else 1.0
        return m.groupValues[1].toDouble() * k to m.groupValues[2].toDouble() * k
    }
    val widthPx get() = Math.round(size.first / 25.4 * dpi).toInt()
    val heightPx get() = Math.round(size.second / 25.4 * dpi).toInt()

    companion object {
        /** What the shop sells, by the names printers use. */
        val PAPER = mapOf("A4" to "iso_a4_210x297mm", "A3" to "iso_a3_297x420mm", "A5" to "iso_a5_148x210mm", "Letter" to "na_letter_8.5x11in", "Legal" to "na_legal_8.5x14in")
    }
}
