package app.homeframe.tv

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/**
 * Games (#355, the logic: Games.kt): the server's game screen, a web page, full screen. While the
 * server is asked it says "Opening games…"; when it can't open, a short line says so. The page
 * gets the remote's arrows and OK (the WebView holds the focus); Back closes it. The screen stays
 * on, as a game is watched without touching the remote. The page's address carries a ticket:
 * it is never logged.
 */
class GamesActivity : ComponentActivity() {
    override fun attachBaseContext(base: Context) = super.attachBaseContext(AppLanguage.wrap(base))

    private var web: WebView? = null
    private val failed = mutableStateOf(false)

    override fun onResume() {
        super.onResume(); window.decorView.post { A11yQuiet.apply(this) }
        // TV time for kids, where the house counts games as TV time (#355): back in front (Recents,
        // a restart) is opening it again; while it's in front its minutes count
        if (!KidTime.mayOpenGames(this)) { finish(); return }
        Games.playing.value = true
    }

    override fun onPause() { Games.playing.value = false; super.onPause() }

    // A game behind another screen is not watched, and its ticket should not linger: it closes;
    // Home's Games button opens it again.
    override fun onStop() { super.onStop(); if (!isChangingConfigurations) finish() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // Time up, bedtime or chores first while it counts (#355): the game closes now, not when Home covers it
        lifecycleScope.launch { KidTime.stopLive.collect { Games.playing.value = false; finish() } }
        setContent {
            val b by Repo.bundle.collectAsState()
            val worn = rememberLook(b.config, b.world)
            CompositionLocalProvider(LocalLook provides worn) { DesignCanvas { GamesWait(failed.value) } }
        }
        lifecycleScope.launch {
            val url = Games.url(HubAsk.ask(Games.ASK))
            val hub = Prefs.hubUrl
            if (url == null || !Games.safeUrl(url, hub) || isFinishing) { failed.value = true; return@launch }
            val view = runCatching { page(hub) }.getOrNull()   // no WebView on the box (or it is updating)
            if (view == null) { failed.value = true; return@launch }
            web = view
            setContentView(view)
            view.loadUrl(url)
            view.requestFocus(View.FOCUS_DOWN)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun page(hub: String): WebView = WebView(this).apply {
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setBackgroundColor(AndroidColor.BLACK)
        isFocusable = true
        isFocusableInTouchMode = true
        with(settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // a TV has no touch to start a sound: the game's sounds play without one
            mediaPlaybackRequiresUserGesture = false
        }
        webViewClient = object : WebViewClient() {
            // the page may move within the TV's own server, nowhere else
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                !Games.staysOn(request.url.toString(), hub)
        }
    }

    override fun onDestroy() {
        web?.let { (it.parent as? ViewGroup)?.removeView(it); it.stopLoading(); it.destroy() }
        web = null
        super.onDestroy()
    }

    companion object {
        fun open(ctx: Context) {
            ctx.startActivity(Intent(ctx, GamesActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        }
    }
}

/** While the server is asked, and when the game can't open. Nothing to press: Back goes home. */
@Composable
private fun GamesWait(failed: Boolean) {
    val look = LocalLook.current
    val focus = remember { FocusRequester() }
    Column(Modifier.fillMaxSize().background(look.veil(.8f)).padding(horizontal = SAFE_X, vertical = SAFE_Y)
        .focusRequester(focus).focusable()) {
        T(stringResource(R.string.games_title), 34, look.text, FontWeight.Medium)
        Spacer(Modifier.height(20.dp))
        T(stringResource(if (failed) R.string.games_failed else R.string.games_opening), 24, look.sub, maxLines = 2)
    }
    LaunchedEffect(Unit) { withFrameNanos { }; runCatching { focus.requestFocus() } }
}
