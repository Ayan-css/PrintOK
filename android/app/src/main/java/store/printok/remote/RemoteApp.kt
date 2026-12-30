package store.printok.remote

import android.app.Application

class RemoteApp : Application() {
    val session by lazy { Session(this) }
    val api by lazy { Api(session) }
    val station by lazy { Station(this) }

    override fun onCreate() {
        super.onCreate()
        Notify.channels(this)
        // Opened again after being killed: whatever was running should be.
        runCatching { if (session.station != null || (session.signedIn && session.watching)) WatchService.start(this) }
    }
}
