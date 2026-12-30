package store.printok.remote

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import store.printok.remote.print.Ipp
import store.printok.remote.print.PageRows
import store.printok.remote.print.Pages
import store.printok.remote.print.RasterWriter
import store.printok.remote.print.Resolution
import store.printok.remote.print.Sheet
import store.printok.remote.print.Turn
import java.io.ByteArrayOutputStream
import java.io.DataInputStream

class PrintTest {
    @Test fun `page ranges read as the server priced them`() {
        assertEquals(listOf(1, 2, 4), Pages.chosen("1-2, 4", 5))
        assertEquals(listOf(3, 4, 5), Pages.chosen("9-3", 5))
        assertEquals(listOf(1, 2, 3), Pages.chosen(null, 3))
        // Names no real page: all of them, which is what was charged for.
        assertEquals(listOf(1, 2, 3), Pages.chosen("12", 3))
        assertEquals(listOf(1, 2), Pages.chosen("2,1,2,x", 3))
        assertEquals(listOf(1..2, 4..4), Pages.spans(listOf(1, 2, 4)))
    }

    @Test fun `a request comes back as it was written`() {
        val r = Ipp.request(Ipp.PRINT_JOB, "ipp://10.0.0.5:631/ipp/print").group(Ipp.JOB)
            .add(Ipp.KEYWORD, "media", "iso_a4_210x297mm").add(Ipp.RESOLUTION, "printer-resolution", Resolution(300, 300)).add(Ipp.RANGE, "page-ranges", 1..2, 4..4).add(Ipp.INTEGER, "copies", 3)
        val back = Ipp.read(r.bytes().inputStream())
        assertEquals(Ipp.PRINT_JOB, back.code)
        assertEquals("iso_a4_210x297mm", back.text("media"))
        assertEquals(listOf(1..2, 4..4), back["page-ranges"])
        assertEquals(listOf(Resolution(300, 300)), back["printer-resolution"])
        assertEquals(3, back.number("copies"))
    }

    @Test fun `every pixel survives, whichever way the page is turned`() {
        val w = 300; val h = 700
        // Runs, singles, repeats and noise, because each is packed differently.
        fun pixel(x: Int, y: Int) = when { y in 100..400 -> 0xFFFFFF; x < 140 -> 0x112233; y % 3 == 0 -> (x * 7919 + y * 104729) and 0xFFFFFF; x % 2 == 0 -> 0; else -> 0xFFFFFF }
        val page = object : PageRows {
            override val width = w; override val height = h
            override fun read(top: Int, rows: Int, into: IntArray) { for (r in 0 until rows) for (x in 0 until w) into[r * w + x] = pixel(x, top + r) or (0xFF shl 24) }
        }
        for (apple in listOf(false, true)) for (turn in Turn.values()) {
            val out = ByteArrayOutputStream()
            RasterWriter(out, apple, Sheet("iso_a4_210x297mm", 300, colour = true, bothSides = true), 1).apply { page(page, turn); finish() }
            val got = unpack(out.toByteArray(), if (apple) 12 + 32 else 4 + 1796, w, h)
            val want = ByteArray(w * h * 3)
            var o = 0
            for (y in 0 until h) for (x in 0 until w) {
                val c = when (turn) { Turn.None -> pixel(x, y); Turn.Around -> pixel(w - 1 - x, h - 1 - y); Turn.Mirror -> pixel(x, h - 1 - y) }
                want[o++] = (c shr 16).toByte(); want[o++] = (c shr 8).toByte(); want[o++] = c.toByte()
            }
            assertArrayEquals("apple=$apple $turn", want, got)
        }
    }

    private fun unpack(b: ByteArray, from: Int, w: Int, h: Int): ByteArray {
        val d = DataInputStream(b.inputStream()).apply { skipBytes(from) }
        val out = ByteArrayOutputStream()
        var y = 0
        while (y < h) {
            val times = d.readUnsignedByte() + 1
            val line = ByteArrayOutputStream()
            while (line.size() < w * 3) {
                val c = d.readUnsignedByte()
                val n = if (c < 128) 1 else 257 - c
                val px = ByteArray(n * 3).also(d::readFully)
                repeat(if (c < 128) c + 1 else 1) { line.write(px) }
            }
            repeat(times) { out.write(line.toByteArray()) }
            y += times
        }
        assertEquals(h, y)
        assertEquals(0, d.available())
        return out.toByteArray()
    }

    @Test fun `paper is the size its name says`() {
        val a4 = Sheet("iso_a4_210x297mm", 300, colour = false, bothSides = false)
        assertEquals(2480 to 3508, a4.widthPx to a4.heightPx)
        val letter = Sheet("na_letter_8.5x11in", 300, colour = false, bothSides = false)
        assertEquals(2550 to 3300, letter.widthPx to letter.heightPx)
    }
}
