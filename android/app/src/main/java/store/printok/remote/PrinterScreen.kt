package store.printok.remote

import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import store.printok.remote.print.Abilities
import store.printok.remote.print.PrinterAddress

/** Where orders come out: this phone and a Wi-Fi printer, or a PC, or both. */
@Composable
fun PrinterScreen(ui: Ui, model: RemoteModel, bottom: PaddingValues) {
    val p = LocalPalette.current
    var removing by remember { mutableStateOf<Pair<PrinterState, Device>?>(null) }
    val station by model.station.collectAsStateWithLifecycle()
    LaunchedEffect(ui.shop?.printers?.size, station.printer) { model.loadDevices() }

    Column(Modifier.fillMaxSize().background(p.page)) {
        NightHeader("Printer")
        Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (station.printer != null) ThisPhone(ui, station, model)
            else if (ui.shop != null) Card {
                Glyph(R.drawable.ic_printer, size = 32.dp)
                Words("Have a Wi-Fi printer?", Type.sub, modifier = Modifier.padding(top = 12.dp).semantics { heading() })
                Words("This phone can print orders to it directly. No PC, no cable and nothing to install on the printer.", color = p.ink2, modifier = Modifier.padding(top = 4.dp, bottom = 18.dp))
                MainButton("Find my printer", { model.find(ui.printer?.id) })
            }

            ui.shop?.printers?.forEach { printer ->
                val devices = ui.devices[printer.id].orEmpty().filter { it.id != model.ownDevice }
                Card {
                    Words(if (ui.shop.printers.size > 1) printer.name else "PCs and other phones", Type.sub)
                    if (devices.isEmpty()) Words(
                        if (station.printer != null) "None. This phone does all the printing." else "A PC can print to any printer it is set up for, with or without Wi-Fi.",
                        color = p.ink2, modifier = Modifier.padding(top = 4.dp),
                    )
                    devices.forEachIndexed { i, d ->
                        if (i > 0) Rule()
                        Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Words(d.name, Type.strong)
                                Words(d.lastSeen?.let { "Seen ${Say.ago(it)}" } ?: "Not used yet", color = p.ink3)
                            }
                            PlainButton("Remove", { removing = printer to d }, kind = Kind.Quiet, busy = d.id in ui.busy)
                        }
                    }
                    PlainButton("Connect a PC", { model.newCode(printer) }, Modifier.fillMaxWidth().padding(top = 14.dp))
                }
            }
            if (ui.shop == null) Words(ui.offline ?: "Asking after your shop.", color = p.ink3, modifier = Modifier.padding(8.dp))
        }
    }

    removing?.let { (printer, d) ->
        ConfirmSheet(
            "Remove ${d.name}?", "It stops printing for your shop straight away. To use it again you will need a new code. Your orders are not touched.",
            "Remove it", { model.removeDevice(printer, d); removing = null },
        ) { removing = null }
    }
    ui.code?.let { CodeSheet(it) { model.closeCode() } }
}

@Composable
private fun ThisPhone(ui: Ui, station: StationUi, model: RemoteModel) {
    val p = LocalPalette.current
    val context = LocalContext.current
    var stopping by remember { mutableStateOf(false) }
    val trouble = if (station.missing) Trouble("The printer is not answering", "Check that it is on and connected to the same Wi-Fi as this phone.")
    else station.status?.let { PrinterState("", "", true, null, it.code, null, 0, true).trouble }

    Card(urgent = trouble != null) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Glyph(R.drawable.ic_printer, size = 32.dp)
            Column(Modifier.padding(start = 16.dp)) {
                Words(station.printer!!, Type.sub, modifier = Modifier.semantics { heading() })
                Words(
                    when {
                        trouble != null -> trouble.title
                        station.printing != null -> "Printing ${station.printing}".trim()
                        else -> "Ready. This phone prints your orders."
                    }, Type.strong, if (trouble != null) p.accentText else p.ink,
                )
            }
        }
        if (trouble != null) Words(trouble.fix, color = p.ink2, modifier = Modifier.padding(top = 8.dp))
        else station.status?.low?.let { Words("$it.", color = p.ink2, modifier = Modifier.padding(top = 8.dp)) }

        Column(Modifier.padding(top = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            MainButton("Print my QR poster", { model.printPoster() }, busy = "poster" in ui.busy)
            PlainButton("Print a test page", { model.printTest() }, Modifier.fillMaxWidth(), busy = "test" in ui.busy)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PlainButton("Change printer", { model.find(ui.printer?.id) }, Modifier.weight(1f), Kind.Quiet)
                PlainButton("Stop printing here", { stopping = true }, Modifier.weight(1f), Kind.Quiet)
            }
        }
    }

    KeepGoing()

    if (stopping) ConfirmSheet(
        "Stop printing from this phone?", "Orders wait until another phone or a PC prints them. You can choose the printer again at any time.",
        "Stop printing here", { stopping = false; model.stopStation() },
    ) { stopping = false }
}

/** The three things that quietly stop a phone from doing a PC's job. */
@Composable
private fun KeepGoing() {
    val p = LocalPalette.current
    val context = LocalContext.current
    var free by remember { mutableStateOf(true) }
    // Read again on the way back from the phone's settings.
    LifecycleResumeEffect(Unit) {
        free = context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)
        onPauseOrDispose { }
    }
    Card {
        Words("Keep this phone printing", Type.sub)
        listOf("Leave it in the shop, on the same Wi-Fi as the printer.", "Leave it charging.", "Do not swipe PrintOk away. The screen can be off.").forEach {
            Row(Modifier.padding(top = 10.dp)) {
                Glyph(R.drawable.ic_check, size = 20.dp, modifier = Modifier.padding(top = 1.dp))
                Words(it, color = p.ink2, modifier = Modifier.padding(start = 12.dp))
            }
        }
        if (!free) {
            Words("Android may stop PrintOk to save battery. Allow it to keep running, or orders will wait until you open the app.", color = p.accentText, modifier = Modifier.padding(top = 14.dp, bottom = 12.dp))
            PlainButton("Allow it to keep running", {
                runCatching { context.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))) }
            }, Modifier.fillMaxWidth(), Kind.Ink)
        }
    }
}

// -------------------------------------------------------------------- finding it ---

data class Finding(
    val printerId: String,
    val found: List<Found> = emptyList(),
    val asking: String? = null,
    val problem: String? = null,
    val met: Pair<PrinterAddress, Abilities>? = null,
    val name: String = "",
    val done: Boolean = false,
    /** Set once a test page has been sent. */
    val tested: Boolean = false,
)

/** From "I have a printer" to a page in the tray. Three small steps on one screen. */
@Composable
fun FindScreen(f: Finding, ui: Ui, model: RemoteModel) {
    val p = LocalPalette.current
    BackHandler { model.stopFinding() }

    Column(Modifier.fillMaxSize().background(p.page).imePadding()) {
        Row(Modifier.fillMaxWidth().background(Night).statusBarsPadding().padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Words(if (f.done) "All set" else if (f.met != null) "Your printer" else "Find your printer", Type.sub, Color.White, Modifier.weight(1f).semantics { heading() })
            PlainButton("Close", { model.stopFinding() }, kind = Kind.Night)
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp).navigationBarsPadding()) {
            when {
                f.done -> Done(f, ui, model)
                f.met != null -> Met(f, f.met.second, ui, model)
                else -> Search(f, model)
            }
        }
    }
}

@Composable
private fun Search(f: Finding, model: RemoteModel) {
    val p = LocalPalette.current
    var address by remember { mutableStateOf("") }
    var typing by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { model.listen() }

    Row(verticalAlignment = Alignment.CenterVertically) {
        CircularProgressIndicator(Modifier.size(20.dp), color = p.ink, strokeWidth = 2.dp)
        Words("Listening on this phone’s Wi-Fi", Type.strong, modifier = Modifier.padding(start = 12.dp))
    }
    Words("Turn the printer on, and connect it to the same Wi-Fi as this phone. Most printers do that from their own screen or their maker’s app.", color = p.ink2, modifier = Modifier.padding(top = 8.dp, bottom = 20.dp))

    f.found.forEach { x ->
        Card(Modifier.padding(bottom = 10.dp).clickable(role = Role.Button) { model.meet(x.address, x.name) }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Glyph(R.drawable.ic_printer, size = 28.dp)
                Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                    Words(x.name, Type.strong)
                    Words(x.address.host, color = p.ink3)
                }
                if (f.asking == x.address.host) CircularProgressIndicator(Modifier.size(20.dp), color = p.ink, strokeWidth = 2.dp)
                else Glyph(R.drawable.ic_arrow_right, p.ink3)
            }
        }
    }
    f.problem?.let { Words(it, color = p.accentText, modifier = Modifier.padding(vertical = 10.dp)) }

    if (!typing) PlainButton("It is not in the list", { typing = true }, Modifier.fillMaxWidth(), Kind.Quiet)
    else Card(Modifier.padding(top = 10.dp)) {
        Words("Type the printer’s address", Type.sub)
        Words("It looks like 192.168.1.25. Find it on the printer’s own screen under Network or Wi-Fi, or on the network page it can print.", color = p.ink2, modifier = Modifier.padding(top = 4.dp, bottom = 14.dp))
        Input(address, { address = it.trim() }, "Printer address", hint = "192.168.1.25")
        PlainButton("Ask this printer", { model.meetTyped(address) }, Modifier.fillMaxWidth().padding(top = 12.dp), Kind.Ink, busy = f.asking != null, enabled = address.isNotBlank())
        Words("The printer has to support AirPrint, Mopria or IPP. Nearly every Wi-Fi printer made since about 2015 does. An older one, or one with only a USB cable, needs a PC.", color = p.ink3, modifier = Modifier.padding(top = 14.dp))
    }
}

@Composable
private fun Met(f: Finding, can: Abilities, ui: Ui, model: RemoteModel) {
    val p = LocalPalette.current
    Words(f.name, Type.heading)
    Words("PrintOk can print to it from this phone. This is what the printer says about itself.", color = p.ink2, modifier = Modifier.padding(top = 6.dp, bottom = 16.dp))
    Card {
        Can(true, if (can.colour) "Colour, and black & white" else "Black & white only")
        Can(can.bothSides, if (can.bothSides) "Prints both sides by itself" else "Prints one side only")
        Can(can.papers.isNotEmpty(), if (can.papers.isEmpty()) "It did not say which paper it takes" else "Paper: " + can.papers.joinToString(", "))
    }
    // What the shop sells and the printer cannot do is found out here, and not by a customer.
    val mind = listOfNotNull(
        if (!can.colour) "colour" else null, if (!can.bothSides) "both sides" else null, if (can.papers.isNotEmpty() && "A3" !in can.papers) "A3" else null,
    )
    if (mind.isNotEmpty()) Words(
        "It cannot do ${mind.joinToString(" or ")}. If your price list offers ${if (mind.size == 1) "that" else "those"}, switch ${if (mind.size == 1) "it" else "them"} off in your dashboard, so nobody pays for a print you cannot make.",
        color = p.ink2, modifier = Modifier.padding(top = 16.dp),
    )
    MainButton("Use this printer", { model.usePrinter() }, Modifier.padding(top = 24.dp), busy = f.asking != null)
    f.problem?.let { Words(it, color = p.accentText, modifier = Modifier.padding(top = 12.dp)) }
    PlainButton("Choose another", { model.lookAgain() }, Modifier.fillMaxWidth().padding(top = 6.dp), Kind.Quiet)
}

@Composable
private fun Can(yes: Boolean, words: String) = Row(Modifier.padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
    val p = LocalPalette.current
    Box(Modifier.size(24.dp).clip(CircleShape).background(if (yes) p.ink else p.muted), contentAlignment = Alignment.Center) {
        Glyph(if (yes) R.drawable.ic_check else R.drawable.ic_x, if (yes) p.surface else p.ink3, 14.dp)
    }
    Words(words, modifier = Modifier.padding(start = 14.dp))
}

@Composable
private fun Done(f: Finding, ui: Ui, model: RemoteModel) {
    val p = LocalPalette.current
    Words(if (f.tested) "Did it come out?" else "Print a test page", Type.heading)
    Words(
        if (f.tested) "If it did, orders from your QR code now print on ${f.name} by themselves."
        else "One sheet on ${f.name}, so you know it works before a customer is standing there.",
        color = p.ink2, modifier = Modifier.padding(top = 6.dp, bottom = 22.dp),
    )
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (f.tested) {
            MainButton("Yes. Print my QR poster", { model.printPoster(); model.stopFinding() })
            PlainButton("Yes, I have a poster already", { model.stopFinding() }, Modifier.fillMaxWidth())
            PlainButton("No. Print it again", { model.printTest() }, Modifier.fillMaxWidth(), Kind.Quiet, busy = "test" in ui.busy)
        } else {
            MainButton("Print it", { model.printTest() }, busy = "test" in ui.busy)
            PlainButton("Skip the test", { model.stopFinding() }, Modifier.fillMaxWidth(), Kind.Quiet)
        }
    }
    f.problem?.let { Words(it, color = p.accentText, modifier = Modifier.padding(top = 14.dp)) }
}
