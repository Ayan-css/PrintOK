package store.printok.remote

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.sp

private fun path(d: String, evenOdd: Boolean = false): Path =
    PathParser().parsePathString(d).toPath().apply { if (evenOdd) fillType = PathFillType.EvenOdd }

/** The drawing from the website and the Windows app, in the same 480 by 480 space. */
private object Drawing {
    val wall = path("M36 46h408v434H36z")
    val roof = path("M24 34h432v14H24z")
    val hooks = path("M238 256h156")
    val sheets = listOf("M244 260h30v40h-30z", "M282 260h30v40h-30z", "M320 260h52v40h-52z").map(::path)
    val sheetLines = path("M249 268h20M249 275h20M249 282h14M287 288h20M287 294h12M326 268h40M326 275h40M326 282h40M326 289h26")
    val photo = path("M286 265h22v16h-22z")
    val counter = path("M76 384h328v58H76z")
    val counterTop = path("M76 378h328v8H76z")
    val printer = path("M248 336a8 8 0 0 1 8 -8h104a8 8 0 0 1 8 8v42H248z")
    val tray = path("M270 312h76v18h-76z")
    val slot = path("M266 352h84v5h-84z")
    val page = path("M274 354h68v26h-68z")
    val pageLines = path("M282 361h52M282 367h52M282 373h34")
    val qr = path("M120 326h58v52h-58z")
    val qrDots = path(
        "M128 334h16v16h-16zM131 337v10h10v-10zM134 340h4v4h-4zM154 334h16v16h-16zM157 337v10h10v-10zM160 340h4v4h-4z" +
            "M128 358h16v12h-16zM131 361v6h10v-6zM150 356h6v6h-6zM160 354h5v5h-5zM166 362h5v8h-5zM152 366h8v4h-8z", evenOdd = true,
    )
    val shutter = path("M76 206h328v236H76z")
    val slats = path((214..435 step 13).joinToString("") { "M76 ${it}h328" })
    val handle = path("M224 426h32v6h-32z")
    val awning = path("M56 166h368v26" + "q-23 17 -46 0".repeat(8) + "z")
    val wire = path("M44 58Q142 88 240 62Q338 88 436 58")
    val bulbs = listOf(70 to 70, 106 to 77, 142 to 79, 178 to 76, 212 to 71, 268 to 71, 302 to 76, 338 to 79, 374 to 77, 410 to 70)
}

/**
 * The shop, showing what is true: shutter up when orders print, down when they
 * cannot, paper moving while they do. The words beside it say the same, so the
 * drawing is only ever a second way to see it.
 */
@Composable
fun Shopfront(name: String, open: Boolean, printing: Boolean, slate: String, modifier: Modifier = Modifier) {
    val shutter by animateFloatAsState(if (open) -214f else 0f, tween(1100), label = "shutter")
    val lights by animateFloatAsState(if (open) 1f else 0.2f, tween(600), label = "lights")
    val feed = if (printing) {
        rememberInfiniteTransition(label = "paper").animateFloat(
            -26f, 30f,
            infiniteRepeatable(keyframes { durationMillis = 1800; -26f at 0 using LinearEasing; 0f at 1080; 0f at 1440 using LinearEasing }, RepeatMode.Restart),
            label = "feed",
        ).value
    } else null
    val text = rememberTextMeasurer()

    Canvas(modifier.aspectRatio(432f / 420f).semantics { contentDescription = if (open) "$name, open" else "$name, closed" }) {
        val k = size.width / 432f
        clipRect {
            withTransform({ scale(k, k, Offset.Zero); translate(-24f, -32f) }) {
                drawPath(Drawing.wall, Color(0xFF262626))
                drawPath(Drawing.roof, Ground)
                drawRoundRect(if (open) Color.White else Color(0xFF111111), Offset(60f, 92f), Size(360f, 62f), CornerRadius(6f))
                fitted(text, name, 32f, if (open) Color.Black else Color.White, 72f, 98f, 336f, 50f)

                clipRect(76f, 206f, 404f, 442f) {
                    drawPath(Drawing.shutter, Color(0xFFF4F4F4))
                    drawPath(Drawing.hooks, Color(0xFF8C8C8C), style = Stroke(1.5f))
                    Drawing.sheets.forEach { drawPath(it, Color.White); drawPath(it, Color(0xFFBDBDBD), style = Stroke(1.5f)) }
                    drawPath(Drawing.photo, Accent)
                    drawPath(Drawing.sheetLines, Color(0xFF1C1C1C), style = Stroke(2.5f))
                    drawRoundRect(Color.Black, Offset(92f, 252f), Size(124f, 60f), CornerRadius(4f))
                    fitted(text, slate, 30f, Color.White, 98f, 256f, 112f, 52f)
                    drawPath(Drawing.counter, Color(0xFF5A5A5A))
                    drawPath(Drawing.counterTop, Color.Black)
                    drawPath(Drawing.printer, Color(0xFF1C1C1C))
                    drawPath(Drawing.tray, Color.White)
                    drawPath(Drawing.tray, Color(0xFF8C8C8C), style = Stroke(1.5f))
                    drawPath(Drawing.slot, Color.Black)
                    drawRoundRect(Accent, Offset(258f, 338f), Size(12f, 5f), CornerRadius(2f))
                    if (feed != null) clipRect(270f, 354f, 346f, 382f) {
                        translate(0f, feed) {
                            drawPath(Drawing.page, Color.White)
                            drawPath(Drawing.page, Color(0xFF8C8C8C), style = Stroke(1.5f))
                            drawPath(Drawing.pageLines, Color(0xFF1C1C1C), style = Stroke(2f))
                        }
                    }
                    drawPath(Drawing.qr, Color.White)
                    drawPath(Drawing.qr, Color(0xFF1C1C1C), style = Stroke(2.5f))
                    drawPath(Drawing.qrDots, Color(0xFF1C1C1C))
                    translate(0f, shutter) {
                        drawPath(Drawing.shutter, Color(0xFF3A3A3A))
                        drawPath(Drawing.slats, Color(0xFF1C1C1C), style = Stroke(2.5f))
                        drawPath(Drawing.handle, Color(0xFF8C8C8C))
                    }
                }
                drawPath(Drawing.awning, Accent)
                drawPath(Drawing.wire, Color(0xFF8C8C8C), style = Stroke(1.5f))
                Drawing.bulbs.forEach { (x, y) -> drawCircle(Color.White.copy(alpha = lights), 5f, Offset(x.toFloat(), y.toFloat())) }
                drawRect(Ground, Offset(0f, 442f), Size(480f, 40f))
            }
        }
    }
}

/** Words that shrink to fit their board and never grow past it. */
private fun DrawScope.fitted(measure: TextMeasurer, words: String, size: Float, colour: Color, x: Float, y: Float, w: Float, h: Float) {
    val laid = measure.measure(words, Type.heading.copy(fontSize = size.sp, lineHeight = (size * 1.2f).sp), maxLines = 1, softWrap = false, density = Density(1f, 1f))
    val k = minOf(1f, w / laid.size.width, h / laid.size.height)
    val left = x + (w - laid.size.width * k) / 2
    val top = y + (h - laid.size.height * k) / 2
    translate(left, top) { scale(k, k, Offset.Zero) { drawText(laid, colour) } }
}
