package app.homeframe.tv

import android.content.Context

/**
 * Ends Homeframe's screensaver before a screen of ours is opened in front of it (#379).
 *
 * The screensaver is Android's: a DreamService ([SlideshowDreamService]), whose window sits
 * above every app. A screen opened while it runs (the doorbell pop-up's full-screen camera)
 * opens behind it, and stays hidden until a key ends the dream. "Start the slideshow" from
 * Home Assistant is an activity instead ([SlideshowActivity]), which a new screen would stack
 * on and Back would go back to. Each says here how to end it while it shows; [end] ends
 * whichever is on and lights the screen, so the screen opened next is the one in front.
 */
object ScreensaverExit {
    /** Ends the dream running now; null while none is. */
    @Volatile var dream: (() -> Unit)? = null
    /** Closes the slideshow activity showing now; null while none is. */
    @Volatile var slideshow: (() -> Unit)? = null

    /** Lights the screen and keeps it lit a moment (HomeActivity's wake()): a dream that ends
     *  with nobody having pressed a key (Home Assistant's show_camera) could otherwise let the
     *  box go to sleep. */
    private val wakeScreen: (Context) -> Unit = { ctx ->
        runCatching {
            @Suppress("DEPRECATION")
            (ctx.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).newWakeLock(
                android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK or android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "homeframe:screensaver").acquire(3000)
        }
    }

    /** Whether the screensaver is on now, in either form. */
    val on: Boolean get() = dream != null || slideshow != null

    /** End the screensaver, if it is on, before opening a screen: whether it was. */
    fun end(ctx: Context): Boolean = end { wakeScreen(ctx) }

    /** [end], with [wake] lighting the screen: first, so the dream ending finds it awake. */
    fun end(wake: () -> Unit): Boolean {
        val d = dream
        val s = slideshow
        if (d == null && s == null) return false
        runCatching(wake)
        runCatching { d?.invoke() }
        runCatching { s?.invoke() }
        return true
    }
}
