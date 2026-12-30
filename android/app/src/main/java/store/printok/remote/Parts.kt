package store.printok.remote

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

@Composable
fun Words(text: String, style: TextStyle = Type.body, color: Color = LocalPalette.current.ink, modifier: Modifier = Modifier, maxLines: Int = Int.MAX_VALUE, align: TextAlign? = null) =
    Text(text, modifier, color = color, style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis, textAlign = align)

@Composable
fun Glyph(@DrawableRes id: Int, color: Color = LocalPalette.current.ink, size: Dp = 20.dp, modifier: Modifier = Modifier) =
    Icon(painterResource(id), null, modifier.size(size), tint = color)

/** The one main button on a screen: raised, and it goes down when pressed. */
@Composable
fun MainButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, busy: Boolean = false, enabled: Boolean = true, @DrawableRes icon: Int? = null) {
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val down by animateDpAsState(if (pressed) 4.dp else 0.dp, label = "press")
    Box(
        modifier.fillMaxWidth().alpha(if (enabled) 1f else 0.45f)
            .clickable(touch, null, enabled = enabled && !busy, role = Role.Button, onClick = onClick),
    ) {
        Box(Modifier.matchParentSize().padding(top = 4.dp).clip(RoundedCornerShape(12.dp)).background(AccentEdge))
        Row(
            Modifier.padding(bottom = 4.dp).offset(y = down).fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Accent)
                .heightIn(min = 54.dp).padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
        ) { Inside(text, icon, Color.White, busy) }
    }
}

enum class Kind { Ink, Line, Night, Quiet, Danger }

@Composable
fun PlainButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, kind: Kind = Kind.Line, busy: Boolean = false, enabled: Boolean = true, @DrawableRes icon: Int? = null) {
    val p = LocalPalette.current
    val shape = RoundedCornerShape(10.dp)
    val (back, front, edge) = when (kind) {
        Kind.Ink -> Triple(p.ink, p.surface, p.ink)
        Kind.Line -> Triple(p.surface, p.ink, p.field)
        Kind.Night -> Triple(Color(0x1FFFFFFF), Color.White, Color(0x5CFFFFFF))
        Kind.Quiet -> Triple(Color.Transparent, p.ink, Color.Transparent)
        Kind.Danger -> Triple(p.surface, p.accentText, p.field)
    }
    Row(
        modifier.alpha(if (enabled) 1f else 0.45f).clip(shape).background(back).border(BorderStroke(1.dp, edge), shape)
            .clickable(enabled = enabled && !busy, role = Role.Button, onClick = onClick)
            .heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) { Inside(text, icon, front, busy) }
}

@Composable
private fun Inside(text: String, @DrawableRes icon: Int?, color: Color, busy: Boolean) {
    if (busy) { CircularProgressIndicator(Modifier.size(18.dp), color = color, strokeWidth = 2.dp); Spacer(Modifier.width(10.dp)) }
    else if (icon != null) { Glyph(icon, color, 18.dp); Spacer(Modifier.width(10.dp)) }
    Words(text, Type.strong, color, align = TextAlign.Center)
}

@Composable
fun Chip(text: String, selected: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val p = LocalPalette.current
    val shape = RoundedCornerShape(22.dp)
    Box(
        modifier.clip(shape).background(if (selected) p.ink else p.surface).border(1.dp, if (selected) p.ink else p.field, shape)
            .selectable(selected, role = Role.RadioButton, onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Words(text, Type.body, if (selected) p.surface else p.ink) }
}

@Composable
fun Card(modifier: Modifier = Modifier, urgent: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    val p = LocalPalette.current
    val shape = RoundedCornerShape(16.dp)
    Column(modifier.fillMaxWidth().clip(shape).background(p.surface).border(if (urgent) 2.dp else 1.dp, if (urgent) Accent else p.line, shape).padding(20.dp), content = content)
}

@Composable
fun Rule(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().padding(vertical = 0.dp).background(LocalPalette.current.line).heightIn(min = 1.dp, max = 1.dp))

/** Every page starts under the same night. */
@Composable
fun NightHeader(title: String, note: String? = null, content: @Composable ColumnScope.() -> Unit = {}) {
    Column(Modifier.fillMaxWidth().background(Night).statusBarsPadding().padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 20.dp)) {
        Words(title, Type.heading, Color.White, Modifier.semantics { heading() })
        if (note != null) Words(note, color = OnNight, modifier = Modifier.padding(top = 4.dp))
        content()
    }
}

/** One order in a list. The whole row opens it. */
@Composable
fun OrderRow(o: Order, onClick: () -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Open order", onClick = onClick)) {
        Row(Modifier.padding(vertical = 14.dp)) {
            Words(o.token, Type.strong, modifier = Modifier.width(68.dp), maxLines = 1)
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Words(o.file, maxLines = 1)
                Words(Say.details(o), color = p.ink3)
                if (o.isProblem && o.problem != null) Words(o.problem, color = p.accentText, modifier = Modifier.padding(top = 2.dp))
            }
            Column(horizontalAlignment = Alignment.End) {
                Words(Say.rupees(o.pricePaise), Type.strong)
                Words(Say.state(o), color = if (o.isProblem || o.needsCash || o.isHeld) p.accentText else p.ink3)
            }
        }
        Rule()
    }
}
