package store.printok.remote

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.URL

/**
 * One owner's morning, on a real Android and against the real API, with
 * tools/test-shop.mjs standing in for the PC in the shop.
 */
@RunWith(AndroidJUnit4::class)
class WalkThroughTest {
    private val tools = InstrumentationRegistry.getInstrumentation()
    private val app = tools.targetContext.applicationContext as RemoteApp
    private val phone = UiDevice.getInstance(tools)
    private val password = InstrumentationRegistry.getArguments().getString("password")!!
    private val shots = File(app.getExternalFilesDir(null), "shots").apply { mkdirs() }
    private var n = 0

    private fun see(what: BySelector, seconds: Int = 20): UiObject2 =
        phone.wait(Until.findObject(what), seconds * 1000L) ?: run { shot("missing"); throw AssertionError("Not on screen: $what") }

    private fun see(text: String, seconds: Int = 20) = see(By.textContains(text), seconds)
    private fun tap(text: String, seconds: Int = 20) = see(By.text(text), seconds).click()
    private fun gone(text: String) = assertTrue("$text is still there", phone.wait(Until.gone(By.textContains(text)), 20_000))
    private fun shot(name: String, settle: Long = 1500) {
        Thread.sleep(settle)
        phone.takeScreenshot(File(shots, "%02d-%s.png".format(++n, name)))
    }
    private fun shop(what: String) { URL("http://10.0.2.2:4011/$what").readText() }
    private fun down() = phone.swipe(phone.displayWidth / 2, phone.displayHeight * 3 / 4, phone.displayWidth / 2, phone.displayHeight / 4, 30)

    @Test
    fun a_morning_away_from_the_counter() {
        app.session.end()
        app.session.api = "http://10.0.2.2:4000"
        app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))

        // Signing in, wrong first.
        see("Run your shop from here", 60)
        shot("sign-in")
        val boxes = { phone.findObjects(By.clazz("android.widget.EditText")) }
        boxes()[0].text = "owner@example.com"
        boxes()[1].text = "not the password"
        tap("Sign in")
        see("Incorrect email or password")
        shot("sign-in-wrong")
        boxes()[1].text = password
        tap("Sign in")

        // The shop as it is.
        see("Open and ready", 30)
        see("2 orders are waiting for cash")
        shot("shop", 3000)
        down()
        shot("shop-lower")
        phone.findObject(By.scrollable(true)).scroll(Direction.UP, 5f)

        // Take the cash, and watch it print.
        see(By.text("Collect")).click()
        see("Cash received, print it")
        shot("collect")
        tap("Cash received, print it")
        see("Printing #", 30)
        see("1 order is waiting for cash")
        shot("printing", 500)

        // Refuse the other one, which has to say why.
        see(By.text("Collect")).click()
        tap("Refuse this order")
        see("Tell the customer why")
        tap("Not paid")
        shot("refuse")
        tap("Refuse order")
        gone("waiting for cash")
        see("Open and ready", 40)

        // Pause: the PC is given nothing. Resume: it was waiting.
        tap("Pause printing")
        shot("pause-sheet")
        tap("1 hour")
        see("Printing is paused")
        shot("paused", 2500)
        tap("Resume printing")
        see("Open and ready")

        // Trouble at the printer, then the PC goes.
        shop("paper/OUT_OF_PAPER")
        see("Out of paper", 30)
        shot("out-of-paper")
        shop("paper/OK")
        see("Open and ready", 30)

        tap("Orders")
        see("Rent agreement final.pdf")
        shot("orders")
        tap("Problems")
        gone("Rent agreement")
        see("College fest poster.pdf").click()
        see("The printer did not accept the page")
        shot("order-problem")
        phone.pressBack()

        tap("Printer")
        see("COUNTER-PC")
        shot("printer")
        tap("Connect a PC")
        see("Type this into PrintOk on the PC")
        shot("pairing-code")
        tap("Done")

        tap("More")
        see("Appearance")
        tap("Dark")
        shot("more-dark")
        see(By.desc("Alerts")).click()
        tap("Shop")
        shot("shop-dark", 2500)

        // Alerts, with the app out of sight.
        assertTrue(app.session.watching)
        Thread.sleep(4000)
        phone.pressHome()
        shop("order/Hall ticket.pdf")
        Thread.sleep(33_000)
        phone.openNotification()
        see("Collect ₹")
        shot("alert")
        see("Collect ₹").click()
        see("1 order is waiting for cash")

        shop("off")
        see("The shop PC is off", 90)
        shot("pc-off", 2500)

        // No PC at all, then: this phone and a printer on the Wi-Fi.
        tap("Printer")
        tap("Find my printer")
        see("Listening on this phone")
        shot("find-printer")
        tap("It is not in the list")
        phone.wait(Until.findObject(By.clazz("android.widget.EditText")), 10_000).text = "10.0.2.2:8631"
        tap("Ask this printer")
        see("Use this printer", 40)
        shot("met-printer")
        tap("Use this printer")
        see("Print a test page", 40)
        tap("Print it")
        see("Did it come out?", 90)
        shot("tested")
        tap("Yes. Print my QR poster")
        see("Your poster has printed", 90)
        see("This phone prints your orders")
        shot("station", 4000)
        down()
        shot("station-lower")
        tap("Shop")
        see("Open and ready", 60)
        shop("paid")
        see("Printing #", 60)
        shot("station-printing", 500)
        see("Open and ready", 120)
        shot("station-printed")

        // Signing out leaves nothing behind.
        tap("More")
        see("Appearance")
        down()
        Thread.sleep(1500)
        tap("Sign out")
        see("Sign out on this phone?")
        phone.findObjects(By.text("Sign out")).last().click()
        see("Run your shop from here")
        assertEquals(null, app.session.token)
        assertEquals(false, app.session.watching)
        assertEquals(null, app.session.station)
        assertEquals(null, app.session.stationToken)
        shot("signed-out")
    }
}
