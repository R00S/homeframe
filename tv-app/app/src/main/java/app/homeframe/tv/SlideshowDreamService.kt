package app.homeframe.tv

import android.service.dreams.DreamService

/** The TV's screensaver. Any key wakes it without acting on that key (DreamService default). */
class SlideshowDreamService : DreamService() {
    // The TV's language before Android 13, which has no per-app language (Language.kt)
    override fun attachBaseContext(base: android.content.Context) = super.attachBaseContext(AppLanguage.wrap(base))

    private var view: SlideshowView? = null
    private val main = android.os.Handler(android.os.Looper.getMainLooper())

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = true
        view = SlideshowView(this).also { setContentView(it) }
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        Repo.screensaverActive.value = true
        // a screen of ours opened over it ends it first (ScreensaverExit.end, #379): wakeUp() lets
        // Android end the dream as a key would; before Android 10 there is only finish()
        ScreensaverExit.dream = { main.post { if (android.os.Build.VERSION.SDK_INT >= 29) wakeUp() else finish() } }
        view?.start()
    }

    override fun onDreamingStopped() {
        ScreensaverExit.dream = null
        Repo.screensaverActive.value = false
        view?.stop()
        super.onDreamingStopped()
    }
}
