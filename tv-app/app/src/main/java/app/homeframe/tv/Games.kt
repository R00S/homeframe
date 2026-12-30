package app.homeframe.tv

import java.net.URI
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/**
 * Games on the TV with phones as controllers (#355), without Android in the way (unit-tested).
 * A TV whose config has `games: true` has a Games button on Home; pressing it asks the server for
 * the game screen (`tv_game` over the socket) and opens the page it answers with full screen
 * (GamesActivity.kt). The game itself (the code phones join with, the players, the questions) is
 * the page's; this app only opens it, and only on the TV's own server.
 */
object Games {
    /** The Games screen is open in front (GamesActivity, resumed): for TV time (#355). */
    val playing = MutableStateFlow(false)
    const val ASK = "tv_game"
    /** The one page the app opens: the server's game screen. */
    const val PATH = "/games/screen"

    /** The page's address in a `tv_answer` to `tv_game`; null when the server said no or did not answer. */
    fun url(answer: JsonObject?): String? {
        if ((answer?.get("ok") as? JsonPrimitive)?.booleanOrNull != true) return null
        return (answer["url"] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
    }

    /** [url] is the game screen on the TV's own server ([hubUrl]): http(s), the same host (any
     *  port: the web page's port is not the TV's), the path exactly [PATH]. */
    fun safeUrl(url: String, hubUrl: String): Boolean {
        if (!staysOn(url, hubUrl)) return false
        return runCatching { URI(url).rawPath }.getOrNull() == PATH
    }

    /** [url] is a page on the TV's own server's host: what the game screen may move to. */
    fun staysOn(url: String, hubUrl: String): Boolean {
        val want = host(hubUrl) ?: return false
        return host(url) == want
    }

    /** The host of an http(s) address with no user part ("http://hub@elsewhere/"), lowercase; else null. */
    private fun host(s: String): String? {
        val u = runCatching { URI(s.trim()) }.getOrNull() ?: return null
        val scheme = u.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return null
        if (u.rawUserInfo != null) return null
        return u.host?.lowercase()?.takeIf { it.isNotEmpty() }
    }
}
