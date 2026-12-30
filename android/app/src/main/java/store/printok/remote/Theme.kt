package store.printok.remote

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/**
 * The website's rules, on a phone: three type sizes, black, white and grey, and
 * one colour for the main button and for what needs somebody now.
 */
data class Palette(
    val dark: Boolean,
    val page: Color, val surface: Color, val muted: Color,
    val ink: Color, val ink2: Color, val ink3: Color,
    val line: Color, val field: Color,
    val accentText: Color, val wash: Color,
)

val Accent = Color(0xFFE5006F)
val AccentEdge = Color(0xFF8F0045)
val Night = Color.Black
val Ground = Color(0xFF3D3D3D)
val OnNight = Color(0xFFC9C9C9)

private val Light = Palette(
    false, Color(0xFFF4F4F4), Color.White, Color(0xFFF0F0F0), Color.Black, Color(0xFF505050), Color(0xFF636363),
    Color(0xFFDADADA), Color(0xFF8C8C8C), Color(0xFFC4005F), Color(0xFFFDEBF4),
)
private val Dark = Palette(
    true, Color(0xFF0C0C0C), Color(0xFF181818), Color(0xFF262626), Color.White, Color(0xFFB8B8B8), Color(0xFF9C9C9C),
    Color(0xFF333333), Color(0xFF7A7A7A), Color(0xFFFF6CB0), Color(0xFF3A1528),
)

val LocalPalette = staticCompositionLocalOf { Light }

private val Display = FontFamily(Font(R.font.space_grotesk_bold, FontWeight.Bold))
private val Text = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
)

object Type {
    val heading = TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 30.sp, lineHeight = 34.sp, letterSpacing = (-0.02).em)
    val sub = TextStyle(fontFamily = Display, fontWeight = FontWeight.Bold, fontSize = 20.sp, lineHeight = 26.sp, letterSpacing = (-0.01).em)
    val body = TextStyle(fontFamily = Text, fontSize = 15.sp, lineHeight = 22.sp)
    val strong = body.copy(fontWeight = FontWeight.SemiBold)
}

@Composable
fun PrintOkTheme(look: String, content: @Composable () -> Unit) {
    val dark = look == "dark" || (look == "system" && isSystemInDarkTheme())
    val p = if (dark) Dark else Light
    val scheme = (if (dark) darkColorScheme() else lightColorScheme()).copy(
        primary = p.ink, onPrimary = p.surface, background = p.page, onBackground = p.ink,
        surface = p.surface, onSurface = p.ink, surfaceContainerLow = p.surface, onSurfaceVariant = p.ink3,
    )
    CompositionLocalProvider(LocalPalette provides p) { MaterialTheme(colorScheme = scheme, content = content) }
}
