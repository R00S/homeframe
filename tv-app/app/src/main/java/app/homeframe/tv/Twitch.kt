package app.homeframe.tv

import android.content.Context
import android.content.Intent
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Twitch's Live now row (#343): the followed channels streaming now, which the hub reads from
 * Home Assistant's Twitch sensors (backend media/twitch.py) and serves at /api/tv/twitch for a
 * TV with `twitch_live` on. The pictures are the hub's /media/twitch/image/... (PlexSource.onHub):
 * a TV never needs Home Assistant's address or token for them. Home Assistant reads Twitch every
 * five minutes, so the row reads the hub every two.
 */
object TwitchLive {
    /** One live channel. [login] is "" when the hub could not tell it (a localized name). */
    data class Channel(val id: String, val name: String, val login: String, val game: String, val title: String,
                       val viewers: Long?, val thumbnail: String, val avatar: String)

    const val EVERY_MS = 120_000L

    /** Whether this TV draws the row: turned on, and not in guest mode (as the Plex and Live TV rows). */
    fun shown(cfg: TvConfig, guest: Boolean) = cfg.twitch_live && !guest

    val live = MutableStateFlow<List<Channel>>(emptyList())
    private val http by lazy { OkHttpClient.Builder().addInterceptor(DemoNet).callTimeout(java.time.Duration.ofSeconds(8)).build() }

    private fun JsonObject.text(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ""

    /** The hub's answer (pure, for the tests): its live channels, in its order; none for anything else. */
    fun parse(body: String): List<Channel> {
        val root = runCatching { json.parseToJsonElement(body) as? JsonObject }.getOrNull() ?: return emptyList()
        return (root["live"] as? JsonArray).orEmpty().mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val id = o.text("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val name = o.text("name").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            Channel(id, name, o.text("login").takeIf { TwitchLinks.isLogin(it) } ?: "", o.text("game"), o.text("title"),
                (o["viewers"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 },
                o.text("thumbnail").takeIf { PlexSource.onHub(it) } ?: "", o.text("avatar").takeIf { PlexSource.onHub(it) } ?: "")
        }
    }

    /** "Cozy Farm · 85 watching": the game and the count, either left out when there is none. */
    fun subline(c: Channel, watching: (Long) -> String): String =
        listOfNotNull(c.game.takeIf { it.isNotBlank() }, c.viewers?.let(watching)).joinToString(" · ")

    /** Read who is live from the hub; a failed read keeps the row as it was. */
    suspend fun load() = withContext(Dispatchers.IO) {
        runCatching {
            val req = Request.Builder().url(Prefs.hubUrl + "/api/tv/twitch").header("x-device-token", Prefs.tvToken).build()
            val body = http.newCall(req).execute().use { if (it.isSuccessful) it.body?.string() else null } ?: return@runCatching
            live.value = parse(body)
        }
    }
}

/**
 * Opening a live channel in the Twitch app on the TV (#343).
 *
 * Twitch documents `twitch://stream/<login>` for its mobile apps; the Android TV app is not
 * documented, so the link is tried and, when no screen of the app takes it, the app opens on its
 * home. Two package names are in use on TVs (the older app and the newer TV app); the first one
 * installed is used. Without either, the TV says to install Twitch. A kid's locked app (#344)
 * is not opened.
 */
object TwitchLinks {
    const val APP = "tv.twitch.android.app"
    const val TV_APP = "tv.twitch.android.viewer"
    val PACKAGES = listOf(TV_APP, APP)
    private val LOGIN = Regex("^[a-z0-9_]{1,25}$")

    fun isLogin(login: String) = LOGIN.matches(login)

    /** The channel's link, or null when there is no login to name. */
    fun link(login: String): String? = if (isLogin(login)) "twitch://stream/$login" else null

    /** The Twitch app on this TV: the first of [PACKAGES] that [installed] says is there. */
    fun app(installed: (String) -> Boolean): String? = PACKAGES.firstOrNull(installed)

    fun open(ctx: Context, c: TwitchLive.Channel) {
        // the demo house's channels are made up: say what would happen instead (Demo.kt)
        if (Demo.active) {
            Repo.command(Command("", "show_alert", mapOf("key" to "demo-twitch", "kind" to "info", "seconds" to 6,
                "title" to "Demo house", "message" to "In a real home, ${c.name} would open in Twitch now.")))
            return
        }
        val app = app { Apps.isInstalled(ctx, it) }
        if (app == null) {
            val words = ctx.getString(R.string.library_install_app, "Twitch")
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                android.widget.Toast.makeText(ctx.applicationContext, words, android.widget.Toast.LENGTH_LONG).show()
            }
            return
        }
        if (!KidTime.mayLaunch(ctx, app)) return
        val go = link(c.login)?.let { Intent(Intent.ACTION_VIEW, Uri.parse(it)).setPackage(app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        if (go == null || runCatching { ctx.applicationContext.startActivity(go) }.isFailure) Apps.launch(ctx, app)
    }
}
