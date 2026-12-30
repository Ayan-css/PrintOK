package store.printok.remote

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.ParcelFileDescriptor
import store.printok.remote.print.Abilities
import store.printok.remote.print.PageRows
import store.printok.remote.print.Pages
import store.printok.remote.print.PrinterRefused
import store.printok.remote.print.RasterWriter
import store.printok.remote.print.Sheet
import store.printok.remote.print.Turn
import store.printok.remote.print.Way
import java.io.Closeable
import java.io.File

/** A customer's document as pages to draw. Every page is drawn the way the Windows app draws it. */
class Document(private val file: File) : Closeable {
    private val isPdf = file.inputStream().use { s -> ByteArray(5).also { s.read(it) } }.decodeToString() == "%PDF-"
    private val pdf: PdfRenderer? = if (isPdf) open() else null
    private val image: Bitmap? = if (isPdf) null else decode()
    val count get() = pdf?.pageCount ?: 1
    val pdfFile get() = file.takeIf { isPdf }

    private fun open() = try {
        PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY))
    } catch (e: SecurityException) {
        throw PrinterRefused("The PDF is locked with a password, so it cannot be printed.")
    } catch (e: java.io.IOException) {
        throw PrinterRefused("The PDF is corrupt and cannot be opened.")
    }

    /** Never bigger than an A3 sheet needs, whatever the camera thought. */
    private fun decode(): Bitmap {
        val limit = 5000
        val b = runCatching {
            if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { d, info, _ ->
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val most = maxOf(info.size.width, info.size.height)
                if (most > limit) d.setTargetSampleSize((most + limit - 1) / limit)
            } else {
                val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(file.path, o)
                BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = maxOf(1, (maxOf(o.outWidth, o.outHeight) + limit - 1) / limit) })
            }
        }.getOrNull()
        return b ?: throw PrinterRefused("The picture is corrupt or unsupported, so it cannot be printed.")
    }

    /** @param landscape null to go by the page's own shape. */
    fun draw(number: Int, sheet: Sheet, landscape: Boolean?, use: (PageRows) -> Unit) {
        val page = pdf?.openPage(number - 1)
        try {
            val w = (page?.width ?: image!!.width).toFloat()
            val h = (page?.height ?: image!!.height).toFloat()
            val sideways = landscape ?: (w > h)
            val across = (if (sideways) sheet.heightPx else sheet.widthPx).toFloat()
            val down = (if (sideways) sheet.widthPx else sheet.heightPx).toFloat()
            // As large as it goes without stretching it, in the middle.
            val k = minOf(across / w, down / h)
            val place = Matrix().apply {
                postScale(k, k)
                postTranslate((across - w * k) / 2, (down - h * k) / 2)
                if (sideways) { postRotate(90f); postTranslate(sheet.widthPx.toFloat(), 0f) }
            }
            use(Rows(sheet.widthPx, sheet.heightPx) { band, top ->
                val at = Matrix(place).apply { postTranslate(0f, -top.toFloat()) }
                if (page != null) page.render(band, null, at, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                else Canvas(band).drawBitmap(image!!, at, Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
            })
        } finally {
            page?.close()
        }
    }

    override fun close() { pdf?.close(); image?.recycle() }

    private class Rows(override val width: Int, override val height: Int, private val paint: (Bitmap, Int) -> Unit) : PageRows {
        private var band: Bitmap? = null
        override fun read(top: Int, rows: Int, into: IntArray) {
            // Drawn a strip at a time: a whole colour page at once is more than a cheap phone will give.
            val b = band?.takeIf { it.height >= rows } ?: Bitmap.createBitmap(width, rows, Bitmap.Config.ARGB_8888).also { band?.recycle(); band = it }
            b.eraseColor(Color.WHITE)
            paint(b, top)
            b.getPixels(into, 0, width, 0, 0, width, rows)
        }
    }
}

/** What to print and how, as the customer chose and paid for it. */
data class PrintOrder(val title: String, val copies: Int, val colour: Boolean, val bothSides: Boolean, val paper: String, val range: String?, val orientation: String?)

/** One or more things to send, each of them [times] times. */
class Ready(val way: Way, val sheet: Sheet, val files: List<File>, val times: Int, val copies: Int, val spans: List<IntRange>)

object Prepare {
    /** Turns a document into what this printer takes. Slow, and safe to call off the main thread. */
    fun ready(document: Document, o: PrintOrder, can: Abilities, folder: File): Ready {
        val way = can.way ?: throw PrinterRefused("This printer needs a driver, so it can only be used through a PC.")
        // Colour that was paid for is not quietly printed grey.
        if (o.colour && !can.colour) throw PrinterRefused("This order is in colour and the printer only prints black & white.")
        val media = Sheet.PAPER[o.paper] ?: throw PrinterRefused("${o.paper} paper is not supported.")
        if (can.media.isNotEmpty() && media !in can.media) throw PrinterRefused("The printer does not take ${o.paper} paper.")

        val pages = Pages.chosen(o.range, document.count)
        val colourPixels = if (way == Way.Pwg || way == Way.Urf) (o.colour && can.colourRaster) || !can.greyRaster else o.colour
        val sheet = Sheet(media, if (way == Way.Jpeg || way == Way.Pdf) 200 else can.dpi, colourPixels, o.bothSides && can.bothSides && pages.size > 1)
        val landscape = when (o.orientation?.lowercase()) { "landscape" -> true; "portrait" -> false; else -> null }

        return when (way) {
            Way.Pwg, Way.Urf -> {
                val f = File(folder, "pages.raster")
                f.outputStream().buffered(1 shl 16).use { out ->
                    val w = RasterWriter(out, way == Way.Urf, sheet, pages.size)
                    pages.forEachIndexed { i, n ->
                        document.draw(n, sheet, landscape) { w.page(it, if (sheet.bothSides && i % 2 == 1) can.back else Turn.None) }
                    }
                    w.finish()
                }
                // Copies as copies: many printers ignore the number that comes with a raster.
                Ready(way, sheet, listOf(f), o.copies, 1, emptyList())
            }
            Way.Pdf -> {
                val whole = pages.size == document.count
                val own = document.pdfFile
                if (own != null && landscape == null && (whole || can.pageRanges)) Ready(way, sheet, listOf(own), 1, o.copies, if (whole) emptyList() else Pages.spans(pages))
                else Ready(way, sheet, listOf(redrawn(document, pages, sheet, landscape, File(folder, "pages.pdf"))), 1, o.copies, emptyList())
            }
            Way.Jpeg -> Ready(way, sheet, pages.map { n ->
                File(folder, "page-$n.jpg").also { f -> whole(document, n, sheet, landscape) { b -> f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) } } }
            }, o.copies, 1, emptyList())
        }
    }

    private fun whole(d: Document, n: Int, sheet: Sheet, landscape: Boolean?, use: (Bitmap) -> Unit) = d.draw(n, sheet, landscape) { rows ->
        val b = Bitmap.createBitmap(rows.width, rows.height, Bitmap.Config.ARGB_8888)
        val strip = IntArray(rows.width * 256)
        var top = 0
        while (top < rows.height) {
            val k = minOf(256, rows.height - top)
            rows.read(top, k, strip)
            b.setPixels(strip, 0, rows.width, 0, top, rows.width, k)
            top += k
        }
        use(b)
        b.recycle()
    }

    private fun redrawn(d: Document, pages: List<Int>, sheet: Sheet, landscape: Boolean?, into: File): File {
        val pdf = PdfDocument()
        val w = (sheet.size.first / 25.4 * 72).toInt(); val h = (sheet.size.second / 25.4 * 72).toInt()
        pages.forEachIndexed { i, n ->
            val page = pdf.startPage(PdfDocument.PageInfo.Builder(w, h, i + 1).create())
            whole(d, n, sheet, landscape) { page.canvas.drawBitmap(it, null, android.graphics.RectF(0f, 0f, w.toFloat(), h.toFloat()), Paint(Paint.FILTER_BITMAP_FLAG)) }
            pdf.finishPage(page)
        }
        into.outputStream().use { pdf.writeTo(it) }
        pdf.close()
        return into
    }
}
