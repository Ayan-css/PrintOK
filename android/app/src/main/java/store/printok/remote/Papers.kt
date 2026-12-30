package store.printok.remote

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.File
import java.time.Instant

/** The two pages PrintOk prints for the shop itself: a test, and the poster for the counter. A4, in points. */
class Papers(private val c: Context) {
    private val display = c.resources.getFont(R.font.space_grotesk_bold)
    private val text = c.resources.getFont(R.font.inter_regular)
    private val accent = c.getColor(R.color.accent)

    private fun page(name: String, draw: Canvas.() -> Unit): File {
        val pdf = PdfDocument()
        val p = pdf.startPage(PdfDocument.PageInfo.Builder(595, 842, 1).create())
        p.canvas.draw()
        pdf.finishPage(p)
        return File(c.cacheDir, name).also { f -> f.outputStream().use { pdf.writeTo(it) }; pdf.close() }
    }

    private fun Canvas.words(s: String, y: Float, size: Float, face: Typeface = text, color: Int = 0xFF000000.toInt(), x: Float = 48f, width: Int = 499, centre: Boolean = false): Float {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { typeface = face; textSize = size; this.color = color }
        val l = StaticLayout.Builder.obtain(s, 0, s.length, paint, width).setLineSpacing(0f, 1.15f)
            .setAlignment(if (centre) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL).build()
        save(); translate(x, y); l.draw(this); restore()
        return y + l.height
    }

    private fun fill(color: Int) = Paint().apply { this.color = color }

    fun test(shop: String, printer: String): File = page("test-page.pdf") {
        var y = words("It works", 56f, 44f, display)
        y = words("$shop is ready to print. This page came from your phone, straight to $printer. No PC was involved.", y + 10, 14f)
        y = words(Say.whenAt(Instant.now()), y + 6, 14f, color = 0xFF636363.toInt()) + 28

        y = words("Greys. Every step should look different from the next.", y, 12f) + 8
        for (i in 0..9) { val g = 255 - i * 28; drawRect(48f + i * 49.9f, y, 48f + (i + 1) * 49.9f, y + 46, fill(0xFF000000.toInt() or (g shl 16) or (g shl 8) or g)) }
        y += 74
        y = words("Colour, if this printer has it.", y, 12f) + 8
        intArrayOf(0xFF00AEEF.toInt(), 0xFFEC008C.toInt(), 0xFFFFF200.toInt(), 0xFF000000.toInt(), accent).forEachIndexed { i, k -> drawRect(48f + i * 99.8f, y, 48f + (i + 1) * 99.8f, y + 46, fill(k)) }
        y += 74
        y = words("Small print. If you can read the last line, customers’ documents will be sharp.", y, 12f) + 8
        for (s in floatArrayOf(11f, 9f, 7f, 5.5f)) y = words("Rent agreement, marksheet, hall ticket. ₹1,250.00. ABCDEFGHIJKLM 0123456789", y, s) + 4
        // Inside the edge every printer can reach. A side that is missing is a paper size that is wrong.
        val edge = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 1f }
        drawRect(24f, 24f, 571f, 818f, edge)
        words("This line should be whole on all four sides.", 792f, 10f, color = 0xFF636363.toInt())
    }

    fun poster(shop: String, code: Bitmap, address: String): File = page("poster.pdf") {
        drawRect(0f, 0f, 595f, 232f, fill(0xFF000000.toInt()))
        val under = words("Print here\nfrom your phone", 34f, 46f, display, 0xFFFFFFFF.toInt(), centre = true)
        // One line, however long the name over the door is.
        val name = TextPaint().apply { typeface = display; textSize = 24f }
        words(shop, under + 16, minOf(24f, 24f * 499 / name.measureText(shop).coerceAtLeast(1f)) * 0.99f, display, 0xFFFFFFFF.toInt(), centre = true)
        // No smoothing: a code is squares, and a blurred one is a code that fails in bad light.
        drawBitmap(code, null, RectF(147.5f, 262f, 447.5f, 562f), Paint().apply { isFilterBitmap = false; isAntiAlias = false })
        var y = 588f
        listOf("Scan the code with your camera", "Send your file and choose how to print it", "Pay, and collect it here with your number").forEachIndexed { i, s ->
            drawCircle(120f, y + 14, 14f, fill(accent))
            words("${i + 1}", y + 3, 16f, display, 0xFFFFFFFF.toInt(), x = 106f, width = 28, centre = true)
            words(s, y + 4, 16f, x = 148f, width = 400)
            y += 44
        }
        words("No app and no account needed", 734f, 14f, color = 0xFF505050.toInt(), centre = true)
        words(address, 760f, 11f, color = 0xFF636363.toInt(), centre = true)
    }
}
