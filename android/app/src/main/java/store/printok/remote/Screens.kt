package store.printok.remote

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.ZoneId

fun openLink(c: Context, address: String) {
    runCatching { c.startActivity(Intent(if (address.startsWith("mailto:")) Intent.ACTION_SENDTO else Intent.ACTION_VIEW, Uri.parse(address))) }
}

@Composable
private fun Input(
    value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, hint: String = "",
    hidden: Boolean = false, options: KeyboardOptions = KeyboardOptions.Default, actions: KeyboardActions = KeyboardActions.Default,
) {
    val p = LocalPalette.current
    val shape = RoundedCornerShape(10.dp)
    BasicTextField(
        value, onChange, modifier.fillMaxWidth().semantics { contentDescription = label },
        singleLine = true, textStyle = Type.body.copy(color = p.ink), cursorBrush = SolidColor(Accent),
        visualTransformation = if (hidden) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = options, keyboardActions = actions,
        decorationBox = { inner ->
            Box(Modifier.clip(shape).background(p.surface).border(1.dp, p.field, shape).heightIn(min = 52.dp).padding(horizontal = 16.dp), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty() && hint.isNotEmpty()) Words(hint, color = p.ink3)
                inner()
            }
        },
    )
}

// ---------------------------------------------------------------------- sign in ---

@Composable
fun SignInScreen(ui: Ui, model: RemoteModel) {
    val p = LocalPalette.current
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    var email by rememberSaveable { mutableStateOf(ui.email) }
    // Not saved with the rest: a password has no business in a restored screen.
    var password by remember { mutableStateOf("") }
    val go = { focus.clearFocus(); model.signIn(email, password) }

    Column(Modifier.fillMaxSize().background(p.page).imePadding().verticalScroll(rememberScrollState())) {
        Column(Modifier.fillMaxWidth().background(Night).statusBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth().padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
                androidx.compose.foundation.Image(painterResource(R.drawable.mark_on_dark), null, Modifier.size(28.dp))
                Words("PrintOk Remote", Type.sub, Color.White, Modifier.padding(start = 12.dp))
            }
            Shopfront("Your shop", open = false, printing = false, slate = "", modifier = Modifier.width(230.dp).padding(top = 8.dp))
            Box(Modifier.fillMaxWidth().height(10.dp).background(Ground))
        }
        Column(Modifier.padding(24.dp)) {
            Words("Run your shop from here", Type.heading, modifier = Modifier.semantics { heading() })
            Words("Sign in with the account you use for your PrintOk dashboard.", color = p.ink2, modifier = Modifier.padding(top = 6.dp, bottom = 24.dp))
            Words("Email", Type.strong, modifier = Modifier.padding(bottom = 6.dp))
            Input(email, { email = it }, "Email", options = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next, autoCorrectEnabled = false))
            Words("Password", Type.strong, modifier = Modifier.padding(top = 16.dp, bottom = 6.dp))
            Input(password, { password = it }, "Password", hidden = true, options = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go), actions = KeyboardActions(onGo = { go() }))
            ui.signInProblem?.let { Words(it, color = p.accentText, modifier = Modifier.padding(top = 14.dp)) }
            MainButton("Sign in", { go() }, Modifier.padding(top = 24.dp), busy = ui.signingIn)
            Row(Modifier.padding(top = 8.dp).navigationBarsPadding()) {
                PlainButton("Forgot password", { openLink(context, BuildConfig.SITE + "/dashboard") }, kind = Kind.Quiet)
                Spacer(Modifier.weight(1f))
                PlainButton("List a shop", { openLink(context, BuildConfig.SITE + "/register") }, kind = Kind.Quiet)
            }
        }
    }
}

// ------------------------------------------------------------------------- shop ---

@Composable
fun ShopScreen(ui: Ui, model: RemoteModel, bottom: PaddingValues, onOrder: (Order) -> Unit, onAll: () -> Unit, onPcs: () -> Unit) {
    val p = LocalPalette.current
    val shop = ui.shop
    val printer = ui.printer
    var pausing by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(p.page).verticalScroll(rememberScrollState()).padding(bottom)) {
        val head = if (shop == null) Headline(if (ui.offline == null) "Opening up" else "No connection", ui.offline ?: "Asking after your shop.", false, null) else Shop.headline(shop, printer)
        val stale = shop != null && ui.offline != null

        Column(Modifier.fillMaxWidth().background(Night).statusBarsPadding()) {
            if (stale) Row(Modifier.fillMaxWidth().background(Color(0xFF262626)).padding(horizontal = 20.dp, vertical = 10.dp)) {
                Words("${ui.offline} Showing ${Say.clock(ui.seenAt ?: Instant.now())}.", color = Color.White)
            }
            if (shop != null && shop.printers.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                shop.printers.forEach { Chip(it.name, it.id == printer?.id, { model.choosePrinter(it.id) }) }
            }
            Row(Modifier.padding(start = 20.dp, end = 16.dp, top = 22.dp), verticalAlignment = Alignment.Bottom) {
                Column(Modifier.weight(1f).padding(end = 14.dp, bottom = 20.dp).align(Alignment.CenterVertically)) {
                    Words(head.title, Type.heading, Color.White, Modifier.semantics { heading() })
                    Words(head.detail, color = OnNight, modifier = Modifier.padding(top = 8.dp))
                }
                Shopfront(shop?.shopName ?: "Your shop", head.open && !stale, shop?.printing?.isNotEmpty() == true && head.open, "${shop?.today?.printed ?: 0} today", Modifier.width(158.dp))
            }
            Column(Modifier.fillMaxWidth().background(Ground).padding(horizontal = 20.dp, vertical = 14.dp)) {
                when {
                    printer == null -> Spacer(Modifier.height(2.dp))
                    head.main == Headline.Main.Resume -> MainButton("Resume printing", { model.resume(printer) }, busy = printer.id in ui.busy, icon = R.drawable.ic_play)
                    head.main == Headline.Main.Pause -> PlainButton("Pause printing", { pausing = true }, Modifier.fillMaxWidth(), Kind.Night, printer.id in ui.busy, icon = R.drawable.ic_pause)
                    head.main == Headline.Main.ConnectPc -> MainButton("Connect a PC", onPcs)
                }
            }
        }

        if (shop != null) Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (shop.cash.isNotEmpty()) Card(urgent = true) {
                Words(if (shop.cash.size == 1) "1 order is waiting for cash" else "${shop.cash.size} orders are waiting for cash", Type.sub, modifier = Modifier.semantics { heading() })
                shop.cash.forEach { o ->
                    Row(Modifier.fillMaxWidth().padding(top = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f).padding(end = 12.dp)) {
                            Words("${Say.rupees(o.pricePaise)} for ${o.token}", Type.strong)
                            Words(listOfNotNull(o.customer, o.file).joinToString(", "), color = p.ink3, maxLines = 1)
                        }
                        PlainButton("Collect", { onOrder(o) }, kind = Kind.Ink, busy = o.id in ui.busy)
                    }
                }
            }
            if (shop.held.isNotEmpty()) Card(urgent = true) {
                Words(Say.count(shop.held.size, "order is waiting for you", "orders are waiting for you"), Type.sub)
                shop.held.forEach { OrderRow(it) { onOrder(it) } }
            }
            if (shop.attention.isNotEmpty()) Card {
                Words(if (shop.attention.size == 1) "1 order did not print" else "${shop.attention.size} orders did not print", Type.sub, modifier = Modifier.semantics { heading() })
                shop.attention.take(5).forEach { OrderRow(it) { onOrder(it) } }
            }

            Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 6.dp)) {
                Figure(shop.today.printed.toString(), "Printed today", Modifier.weight(1f))
                Figure(shop.today.pages.toString(), "Pages", Modifier.weight(0.8f))
                Figure(Say.rupees(shop.today.valuePaise), "Value", Modifier.weight(1f))
            }

            Card {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Words("Latest orders", Type.sub, modifier = Modifier.weight(1f).semantics { heading() })
                    if (shop.recent.isNotEmpty()) PlainButton("See all", onAll, kind = Kind.Quiet)
                }
                if (shop.recent.isEmpty()) Words("No orders in the last day. They appear here as customers send them.", color = p.ink3, modifier = Modifier.padding(top = 8.dp))
                shop.recent.take(6).forEach { OrderRow(it) { onOrder(it) } }
            }
        }
    }

    if (pausing && printer != null) PauseSheet({ model.pause(printer, it); pausing = false }) { pausing = false }
}

@Composable
private fun Figure(value: String, label: String, modifier: Modifier) = Column(modifier) {
    Words(value, Type.heading, maxLines = 1)
    Words(label, color = LocalPalette.current.ink3)
}

// ----------------------------------------------------------------------- orders ---

@Composable
fun OrdersScreen(ui: Ui, model: RemoteModel, bottom: PaddingValues, onOrder: (Order) -> Unit) {
    val p = LocalPalette.current
    LaunchedEffect(Unit) { model.find() }

    Column(Modifier.fillMaxSize().background(p.page)) {
        NightHeader("Orders")
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp)) {
            Input(ui.search, { model.find(text = it) }, "Search orders", hint = "Search file, name or token", options = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false))
        }
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("all" to "All", "pending" to "Waiting", "done" to "Printed", "rejected" to "Refused", "failed" to "Problems").forEach { (key, name) ->
                Chip(name, ui.bucket == key, { model.find(bucket = key) })
            }
        }
        val list = ui.orders
        val empty = when {
            list == null -> ui.ordersProblem ?: "Fetching your orders."
            list.isNotEmpty() -> null
            ui.search.isNotBlank() -> "Nothing matches “${ui.search.trim()}”."
            ui.bucket != "all" -> "Nothing here."
            else -> "Orders appear here as customers send them."
        }
        if (empty != null) Words(empty, color = p.ink3, modifier = Modifier.fillMaxWidth().padding(40.dp), align = TextAlign.Center)
        else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = bottom.calculateBottomPadding() + 16.dp)) {
            list!!.groupBy { it.created?.atZone(ZoneId.systemDefault())?.toLocalDate() }.forEach { (day, orders) ->
                item(key = "day-$day") { Words(day?.let { Say.day(it) } ?: "Earlier", Type.sub, modifier = Modifier.padding(top = 16.dp, bottom = 4.dp).semantics { heading() }) }
                items(orders, key = { it.id }) { o -> OrderRow(o) { onOrder(o) } }
            }
        }
    }
}

// -------------------------------------------------------------------------- PCs ---

@Composable
fun PcsScreen(ui: Ui, model: RemoteModel, bottom: PaddingValues) {
    val p = LocalPalette.current
    var removing by remember { mutableStateOf<Pair<PrinterState, Device>?>(null) }
    LaunchedEffect(ui.shop?.printers?.size) { model.loadDevices() }

    Column(Modifier.fillMaxSize().background(p.page).verticalScroll(rememberScrollState()).padding(bottom)) {
        NightHeader("Printer and PCs", "The PC beside your printer does the printing.")
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ui.shop?.printers?.forEach { printer ->
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Glyph(R.drawable.ic_printer, size = 28.dp)
                        Column(Modifier.padding(start = 16.dp)) {
                            Words(printer.name, Type.sub)
                            val state = when {
                                !printer.online -> printer.lastSeen?.let { "Offline. Last seen ${Say.ago(it)}." } ?: "No PC has connected yet."
                                printer.trouble != null -> printer.trouble!!.title + ". " + printer.trouble!!.fix
                                else -> "Online and ready."
                            }
                            Words(state, color = if (printer.online && printer.trouble == null) p.ink3 else p.accentText)
                        }
                    }
                    val devices = ui.devices[printer.id].orEmpty()
                    if (devices.isNotEmpty()) Words("Connected PCs", Type.strong, modifier = Modifier.padding(top = 20.dp, bottom = 6.dp))
                    devices.forEach { d ->
                        Rule()
                        Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Words(d.name, Type.strong)
                                Words(listOfNotNull(d.lastSeen?.let { "Seen ${Say.ago(it)}" } ?: "Not used yet", d.version?.let { "version $it" }).joinToString(", "), color = p.ink3)
                            }
                            PlainButton("Remove", { removing = printer to d }, kind = Kind.Quiet, busy = d.id in ui.busy)
                        }
                    }
                    MainButton("Connect a PC", { model.newCode(printer) }, Modifier.padding(top = 18.dp))
                }
            }
            if (ui.shop == null) Words(ui.offline ?: "Asking after your shop.", color = p.ink3, modifier = Modifier.padding(8.dp))
        }
    }

    removing?.let { (printer, d) ->
        ConfirmSheet(
            "Remove ${d.name}?", "It stops printing for your shop straight away. To use it again you will need a new code. Your orders are not touched.",
            "Remove this PC", { model.removeDevice(printer, d); removing = null },
        ) { removing = null }
    }
    ui.code?.let { CodeSheet(it) { model.closeCode() } }
}

// ------------------------------------------------------------------------- more ---

@Composable
fun MoreScreen(ui: Ui, model: RemoteModel, bottom: PaddingValues) {
    val p = LocalPalette.current
    val context = LocalContext.current
    var leaving by remember { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) model.setWatching(true) else model.say("Android is blocking notifications for PrintOk Remote. Allow them in your phone’s settings first.")
    }

    Column(Modifier.fillMaxSize().background(p.page).verticalScroll(rememberScrollState()).padding(bottom)) {
        NightHeader("More", listOfNotNull(ui.shop?.shopName, ui.email).joinToString("\n"))
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Card {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end = 16.dp)) {
                        Words("Alerts", Type.sub)
                        Words("Hear about cash orders, orders that did not print, and a printer or PC that stops.", color = p.ink2, modifier = Modifier.padding(top = 4.dp))
                    }
                    Switch(
                        ui.watching,
                        { on -> if (!on || Notify.allowed(context) || Build.VERSION.SDK_INT < 33) model.setWatching(on) else ask.launch(Manifest.permission.POST_NOTIFICATIONS) },
                        Modifier.semantics { contentDescription = "Alerts" },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = p.surface, checkedTrackColor = p.ink, checkedBorderColor = p.ink,
                            uncheckedThumbColor = p.field, uncheckedTrackColor = p.surface, uncheckedBorderColor = p.field,
                        ),
                    )
                }
                Words("While alerts are on, the app checks your shop every half minute and shows a small line in your notifications. This uses some battery.", color = p.ink3, modifier = Modifier.padding(top = 12.dp))
            }
            Card {
                Words("Appearance", Type.sub, modifier = Modifier.padding(bottom = 12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("system" to "Same as phone", "light" to "Light", "dark" to "Dark").forEach { (key, name) -> Chip(name, ui.look == key, { model.setLook(key) }) }
                }
            }
            Card {
                Words("Prices, payouts and your QR poster are in the full dashboard.", color = p.ink2)
                PlainButton("Open dashboard", { openLink(context, BuildConfig.SITE + "/dashboard") }, Modifier.fillMaxWidth().padding(top = 14.dp), icon = R.drawable.ic_external_link)
                PlainButton("Write to support", { openLink(context, "mailto:support@printok.store?subject=PrintOk%20Remote%20${BuildConfig.VERSION_NAME}") }, Modifier.fillMaxWidth().padding(top = 10.dp), icon = R.drawable.ic_life_buoy)
            }
            PlainButton("Sign out", { leaving = true }, Modifier.fillMaxWidth(), Kind.Danger, icon = R.drawable.ic_log_out)
            Words("PrintOk Remote ${BuildConfig.VERSION_NAME}", color = p.ink3, modifier = Modifier.fillMaxWidth(), align = TextAlign.Center)
        }
    }
    if (leaving) ConfirmSheet("Sign out on this phone?", "Your shop keeps printing. Alerts on this phone stop.", "Sign out", { leaving = false; model.signOut() }) { leaving = false }
}

/** A dot with a number, for the tab that has something waiting. */
@Composable
fun Badge(n: Int, modifier: Modifier = Modifier) = Box(modifier.clip(CircleShape).background(Accent).heightIn(min = 18.dp).padding(horizontal = 6.dp), contentAlignment = Alignment.Center) {
    Words(n.toString(), Type.strong.copy(fontSize = Type.body.fontSize * 0.8f, lineHeight = Type.body.lineHeight * 0.8f), Color.White)
}
