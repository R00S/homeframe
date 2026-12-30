package app.homeframe.tv

import java.io.File
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Opening a camera while the screensaver runs ends the screensaver first (#379). */
class ScreensaverExitTest {
    @After fun clear() { ScreensaverExit.dream = null; ScreensaverExit.slideshow = null }

    @Test fun `the dream is woken, with the screen lit first`() {
        val done = mutableListOf<String>()
        ScreensaverExit.dream = { done += "dream" }
        assertTrue(ScreensaverExit.on)
        assertTrue(ScreensaverExit.end { done += "wake" })
        assertEquals(listOf("wake", "dream"), done)
    }

    @Test fun `the slideshow activity is closed`() {
        val done = mutableListOf<String>()
        ScreensaverExit.slideshow = { done += "slideshow" }
        assertTrue(ScreensaverExit.end { done += "wake" })
        assertEquals(listOf("wake", "slideshow"), done)
    }

    @Test fun `with no screensaver nothing is done`() {
        var woke = false
        assertFalse(ScreensaverExit.on)
        assertFalse(ScreensaverExit.end { woke = true })
        assertFalse(woke)
    }

    @Test fun `one that fails to end doesn't stop the other`() {
        val done = mutableListOf<String>()
        ScreensaverExit.dream = { error("gone") }
        ScreensaverExit.slideshow = { done += "slideshow" }
        assertTrue(ScreensaverExit.end { })
        assertEquals(listOf("slideshow"), done)
    }

    /** Every way to a full-screen camera goes through these two: the pop-up's camera button
     *  (Alerts.openCamera, before it starts the screen) and the camera screen itself as it opens
     *  (Home Assistant's show_camera, the hub's cameras screen). */
    @Test fun `opening a camera ends the screensaver`() {
        val dir = listOf(File("src/main/java/app/homeframe/tv"), File("app/src/main/java/app/homeframe/tv")).first { it.isDirectory }
        val open = File(dir, "Alerts.kt").readText().substringAfter("fun openCamera(").substringBefore("\n    }\n")
        assertTrue(open.indexOf("ScreensaverExit.end(ctx)") in 0 until open.indexOf("CamerasActivity::class"))
        val create = File(dir, "CamerasActivity.kt").readText().substringAfter("override fun onCreate(").substringBefore("setContent {")
        assertTrue(create.contains("ScreensaverExit.end(this)"))
        // the screensaver says how to end it while it runs
        assertTrue(File(dir, "SlideshowDreamService.kt").readText().contains("ScreensaverExit.dream = "))
        assertTrue(File(dir, "SlideshowActivity.kt").readText().contains("ScreensaverExit.slideshow = "))
    }
}
