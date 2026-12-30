package store.printok.remote

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

object Notify {
    private const val URGENT = "needs-you"
    private const val INFO = "shop-news"
    private const val WATCH = "watching"
    const val WATCH_ID = 1

    fun channels(c: Context) {
        c.getSystemService(NotificationManager::class.java).createNotificationChannels(
            listOf(
                NotificationChannel(URGENT, "Needs you", NotificationManager.IMPORTANCE_HIGH).apply { description = "Cash orders, orders that did not print, and printer trouble." },
                NotificationChannel(INFO, "Shop news", NotificationManager.IMPORTANCE_LOW).apply { description = "The shop is back online." },
                NotificationChannel(WATCH, "Alerts are on", NotificationManager.IMPORTANCE_MIN).apply { description = "The quiet line that shows the app is watching your shop."; setShowBadge(false) },
            ),
        )
    }

    fun allowed(c: Context) = Build.VERSION.SDK_INT < 33 ||
        c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun watching(c: Context, text: String): Notification = Notification.Builder(c, WATCH)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(text)
        .setContentIntent(open(c))
        .setOngoing(true)
        .setShowWhen(false)
        .build()

    /** Opens the app. Nothing is decided from the lock screen: taking cash is for whoever can unlock the phone. */
    fun send(c: Context, a: Alert) {
        if (!allowed(c)) return
        val n = Notification.Builder(c, if (a.urgent) URGENT else INFO)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(c.getColor(R.color.accent))
            .setContentTitle(a.title)
            .setContentText(a.text)
            .setStyle(Notification.BigTextStyle().bigText(a.text))
            // A customer's name and file are not for whoever walks past the phone.
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open(c))
            .setAutoCancel(true)
            .build()
        c.getSystemService(NotificationManager::class.java).notify(a.key, 2, n)
    }

    /** Dealt with somewhere else, so no longer news. */
    fun clear(c: Context, key: String) = c.getSystemService(NotificationManager::class.java).cancel(key, 2)

    private fun open(c: Context) = PendingIntent.getActivity(
        c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}

/**
 * What goes on while the app is closed: asking after the shop every half minute
 * for alerts, and printing its orders if this phone is the shop's printer.
 *
 * It asks, and is not told, because being told needs Google's push service and
 * an account with it. The cost is some battery and a line in the notification
 * shade, which is why it is off until the owner turns it on.
 */
class WatchService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var watching: Job? = null
    private var printing: Job? = null
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val app = application as RemoteApp
        val first = Notify.watching(this, if (app.session.station != null) "Printing for your shop" else "Watching your shop")
        // Always, and before anything else: Android stops an app that promises this and does not do it.
        if (Build.VERSION.SDK_INT >= 34) startForeground(Notify.WATCH_ID, first, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(Notify.WATCH_ID, first)

        val watch = app.session.signedIn && app.session.watching
        val print = app.session.station != null
        if (!watch) { watching?.cancel(); watching = null } else if (watching?.isActive != true) watching = scope.launch { watch() }
        if (!print) { printing?.cancel(); printing = null } else if (printing?.isActive != true) printing = scope.launch {
            launch { app.station.ui.collect { show(line(it)) } }
            app.station.work()
            refresh(app)
        }
        if (!watch && !print) { stopSelf(); return START_NOT_STICKY }
        if (awake == null) awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "printok:watch").apply { acquire() }
        return START_STICKY
    }

    private fun line(s: StationUi) = when {
        s.printer == null -> "Watching your shop"
        s.missing -> "${s.printer} is not answering"
        s.printing != null -> "Printing ${s.printing}".trim()
        s.status != null && s.status.code != "OK" -> "${s.printer} needs you"
        else -> "Ready to print on ${s.printer}"
    }

    private suspend fun watch() {
        val app = application as RemoteApp
        var before: Snapshot? = null
        var misses = 0
        while (true) {
            if (!app.session.signedIn || !app.session.watching) return
            try {
                val now = app.api.snapshot()
                misses = 0
                Alerts.between(before, now).forEach { Notify.send(this, it) }
                before?.let { old ->
                    old.cash.filter { o -> now.cash.none { it.id == o.id } }.forEach { Notify.clear(this, "cash-${it.id}") }
                    old.held.filter { o -> now.held.none { it.id == o.id } }.forEach { Notify.clear(this, "held-${it.id}") }
                }
                if (app.session.station == null) show("${now.shopName}: ${Shop.headline(now, now.printers.firstOrNull()).title}")
                before = now
            } catch (e: Refused) {
                if (e.status == 401) {
                    Notify.send(this, Alert("session", "Sign in to PrintOk again", "Your session has ended, so alerts have stopped.", true))
                    app.session.end()
                    refresh(app)
                    return
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // The phone's own connection, most of the time. Not the shop's news.
                if (++misses == 4 && app.session.station == null) show("No connection. Alerts are waiting for it.")
            }
            delay(30_000)
        }
    }

    private var showing = ""
    private fun show(text: String) {
        if (text == showing) return
        showing = text
        getSystemService(NotificationManager::class.java).notify(Notify.WATCH_ID, Notify.watching(this, text))
    }

    override fun onDestroy() {
        scope.cancel()
        awake?.let { if (it.isHeld) it.release() }
        super.onDestroy()
    }

    companion object {
        fun start(c: Context) { c.startForegroundService(Intent(c, WatchService::class.java)) }

        /** After a setting changed: starts what should run, and stops the rest. */
        fun refresh(c: Context) {
            val s = (c.applicationContext as RemoteApp).session
            if (s.station != null || (s.signedIn && s.watching)) start(c) else c.stopService(Intent(c, WatchService::class.java))
        }
    }
}

/** A restarted phone, or an updated app, goes on watching if it was watching. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val session = (context.applicationContext as RemoteApp).session
        if (session.station != null || (session.signedIn && session.watching)) runCatching { WatchService.start(context) }
    }
}
