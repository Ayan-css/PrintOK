package store.printok.remote

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle

class MainActivity : ComponentActivity() {
    private val model: RemoteModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val ui by model.ui.collectAsStateWithLifecycle()
            // Kept here, so setting up a printer comes back to the page it started from.
            var tab by rememberSaveable { mutableStateOf(Tab.Shop) }
            PrintOkTheme(ui.look) {
                val dark = LocalPalette.current.dark
                // Every page starts with the night, so the clock and battery are always white.
                SideEffect {
                    enableEdgeToEdge(
                        SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
                        if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                        else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.argb(0x80, 0, 0, 0)),
                    )
                }
                val finding = ui.finding
                when {
                    !ui.signedIn -> SignInScreen(ui, model)
                    finding != null -> FindScreen(finding, ui, model)
                    else -> Remote(ui, model, tab) { tab = it }
                }
            }
        }
    }
}

private enum class Tab(val label: String, @DrawableRes val icon: Int) {
    Shop("Shop", R.drawable.ic_store),
    Orders("Orders", R.drawable.ic_file_text),
    Printer("Printer", R.drawable.ic_printer),
    More("More", R.drawable.ic_settings),
}

@Composable
private fun Remote(ui: Ui, model: RemoteModel, tab: Tab, onTab: (Tab) -> Unit) {
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    val news = remember { SnackbarHostState() }
    val owner = LocalLifecycleOwner.current

    LaunchedEffect(owner) { owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { model.follow() } }
    LaunchedEffect(Unit) { model.news.collect { news.currentSnackbarData?.dismiss(); news.showSnackbar(it) } }
    BackHandler(tab != Tab.Shop) { onTab(Tab.Shop) }

    Scaffold(
        containerColor = LocalPalette.current.page,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
        bottomBar = { Tabs(tab, ui.shop?.let { it.cash.size + it.held.size } ?: 0, onTab) },
        snackbarHost = {
            SnackbarHost(news) { data ->
                Snackbar(Modifier.padding(16.dp), shape = RoundedCornerShape(12.dp), containerColor = LocalPalette.current.ink) {
                    Words(data.visuals.message, Type.strong, LocalPalette.current.surface)
                }
            }
        },
    ) { bottom ->
        Box(Modifier.fillMaxSize()) {
            when (tab) {
                Tab.Shop -> ShopScreen(ui, model, bottom, { open = it.id }, { onTab(Tab.Orders) }) { onTab(Tab.Printer) }
                Tab.Orders -> OrdersScreen(ui, model, bottom) { open = it.id }
                Tab.Printer -> PrinterScreen(ui, model, bottom)
                Tab.More -> MoreScreen(ui, model, bottom)
            }
        }
    }

    // Found again by id each time, so an open order follows what happens to it.
    val order = open?.let { id ->
        val s = ui.shop
        (s?.let { it.cash + it.held + it.attention + it.recent }.orEmpty() + ui.orders.orEmpty()).firstOrNull { it.id == id }
    }
    if (order != null) OrderSheet(
        order, order.id in ui.busy,
        onApprove = { model.approve(order); open = null },
        onRelease = { model.release(order); open = null },
        onDecline = { model.decline(order, it); open = null },
        onClose = { open = null },
    )
}

@Composable
private fun Tabs(now: Tab, waiting: Int, onTab: (Tab) -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.background(p.surface)) {
        Rule()
        Row(Modifier.fillMaxWidth().navigationBarsPadding()) {
            Tab.entries.forEach { t ->
                val on = t == now
                Column(
                    Modifier.weight(1f).selectable(on, role = Role.Tab) { onTab(t) }.padding(bottom = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(Modifier.width(32.dp).height(3.dp).clip(RoundedCornerShape(bottomStart = 3.dp, bottomEnd = 3.dp)).background(if (on) Accent else Color.Transparent))
                    Spacer(Modifier.height(9.dp))
                    Box {
                        Glyph(t.icon, if (on) p.ink else p.ink3, 24.dp)
                        if (t == Tab.Shop && waiting > 0) Badge(waiting, Modifier.align(Alignment.TopEnd).offset(x = 14.dp, y = (-6).dp))
                    }
                    Words(t.label, if (on) Type.strong else Type.body, if (on) p.ink else p.ink3, Modifier.padding(top = 2.dp))
                }
            }
        }
    }
}
