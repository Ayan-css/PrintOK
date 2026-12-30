package store.printok.remote

import android.app.Application

class RemoteApp : Application() {
    val session by lazy { Session(this) }
    val api by lazy { Api(session) }

    override fun onCreate() {
        super.onCreate()
        Notify.channels(this)
    }
}
