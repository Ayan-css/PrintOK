package store.printok.remote

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import java.time.Duration
import java.time.Instant

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Sheet(onClose: () -> Unit, content: @Composable () -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = LocalPalette.current.surface) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(start = 24.dp, end = 24.dp, bottom = 20.dp).navigationBarsPadding()) { content() }
    }
}

private val reasons = listOf("Not paid", "The file does not open", "We cannot print this", "The customer changed their mind", "The shop is closing")

/** One order: what it is, and the one or two things that can be done with it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OrderSheet(o: Order, busy: Boolean, onApprove: () -> Unit, onRelease: () -> Unit, onDecline: (String) -> Unit, onClose: () -> Unit) {
    val p = LocalPalette.current
    var refusing by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf<String?>(null) }

    Sheet(onClose) {
        if (refusing) {
            Words("Refuse ${o.token}?", Type.sub)
            Words(
                if (o.isPaid) "The customer has paid ${Say.rupees(o.pricePaise)} online. Refusing the order starts a full refund." else "It will not print. Nothing has been paid online, so there is nothing to refund.",
                color = p.ink2, modifier = Modifier.padding(top = 8.dp),
            )
            Words("Tell the customer why", Type.strong, modifier = Modifier.padding(top = 20.dp, bottom = 10.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                reasons.filter { it != "Not paid" || !o.isPaid }.forEach { Chip(it, reason == it, { reason = it }) }
            }
            PlainButton(if (o.isPaid) "Refuse and refund" else "Refuse order", { onDecline("$reason.") }, Modifier.fillMaxWidth().padding(top = 24.dp), Kind.Ink, busy, reason != null)
            PlainButton("Go back", { refusing = false }, Modifier.fillMaxWidth().padding(top = 4.dp), Kind.Quiet)
            return@Sheet
        }

        if (o.needsCash) {
            Words("Collect ${Say.rupees(o.pricePaise)}", Type.heading)
            Words("Confirm only when the money is in the till. ${o.token} prints straight away.", color = p.ink2, modifier = Modifier.padding(top = 6.dp))
        } else {
            Words("Order ${o.token}", Type.heading)
            Words(Say.state(o), Type.strong, if (o.isProblem) p.accentText else p.ink, Modifier.padding(top = 6.dp))
            if (o.problem != null) Words(o.problem, color = p.ink2)
        }

        Column(Modifier.padding(top = 18.dp)) {
            Rule()
            Fact("File", o.file)
            Fact("Print", Say.details(o))
            o.customer?.let { Fact("Name", it) }
            if (!o.needsCash) Fact("Price", Say.rupees(o.pricePaise) + when (o.payment) {
                "Paid" -> ", paid"
                "RefundPending" -> ", refund on its way"
                "Refunded" -> ", refunded"
                else -> ""
            })
            o.created?.let { Fact("Ordered", Say.whenAt(it)) }
        }

        Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (o.needsCash) MainButton("Cash received, print it", onApprove, busy = busy)
            if (o.isHeld) MainButton("Print it now", onRelease, busy = busy)
            if ("decline" in o.actions) PlainButton("Refuse this order", { refusing = true }, Modifier.fillMaxWidth(), Kind.Quiet, enabled = !busy)
        }
    }
}

@Composable
private fun Fact(label: String, value: String) {
    Row(Modifier.padding(vertical = 11.dp)) {
        Words(label, color = LocalPalette.current.ink3, modifier = Modifier.weight(1f))
        Words(value, modifier = Modifier.weight(2.6f))
    }
    Rule()
}

@Composable
fun PauseSheet(onPause: (Int?) -> Unit, onClose: () -> Unit) = Sheet(onClose) {
    val p = LocalPalette.current
    Words("Pause printing for how long?", Type.sub)
    Words("Customers can still order and pay. Their orders wait, and print when the pause ends.", color = p.ink2, modifier = Modifier.padding(top = 8.dp, bottom = 20.dp))
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        PlainButton("15 minutes", { onPause(15) }, Modifier.fillMaxWidth())
        PlainButton("1 hour", { onPause(60) }, Modifier.fillMaxWidth())
        PlainButton("Until I resume, 12 hours at most", { onPause(null) }, Modifier.fillMaxWidth())
    }
}

@Composable
fun CodeSheet(code: PairingCode, onClose: () -> Unit) = Sheet(onClose) {
    val p = LocalPalette.current
    var left by remember(code) { mutableStateOf(Duration.between(Instant.now(), code.expires).seconds) }
    LaunchedEffect(code) { while (left > 0) { delay(1000); left = Duration.between(Instant.now(), code.expires).seconds } }
    val plain = code.code.filter { it.isLetterOrDigit() }

    Words("Type this into PrintOk on the PC", Type.sub)
    Words("Install PrintOk for Windows from your dashboard first. It asks for this code when it opens.", color = p.ink2, modifier = Modifier.padding(top = 8.dp))
    Words(
        if (plain.length == 8) plain.take(4) + "-" + plain.drop(4) else code.code,
        Type.heading.copy(fontSize = 40.sp, lineHeight = 48.sp, letterSpacing = 0.04.em),
        if (left > 0) p.ink else p.ink3,
        Modifier.padding(vertical = 24.dp).semantics { contentDescription = "Pairing code " + plain.toList().joinToString(" ") },
    )
    Words(
        if (left > 0) "Works once, for the next ${left / 60}:${(left % 60).toString().padStart(2, '0')}. Anyone with it can connect a PC to your shop, so keep it to yourself."
        else "This code has run out. Close this and ask for a new one.",
        color = p.ink3,
    )
    PlainButton("Done", onClose, Modifier.fillMaxWidth().padding(top = 24.dp), Kind.Ink)
}

/** A question before something that cannot be taken back. */
@Composable
fun ConfirmSheet(title: String, body: String, yes: String, onYes: () -> Unit, onClose: () -> Unit) = Sheet(onClose) {
    Words(title, Type.sub)
    Words(body, color = LocalPalette.current.ink2, modifier = Modifier.padding(top = 8.dp, bottom = 24.dp))
    PlainButton(yes, onYes, Modifier.fillMaxWidth(), Kind.Ink)
    PlainButton("Cancel", onClose, Modifier.fillMaxWidth().padding(top = 4.dp), Kind.Quiet)
}
