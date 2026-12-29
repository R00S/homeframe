package app.homeframe.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Twitch's Live now row on the TV (#343): the hub's answer, when the row shows, the link into the Twitch app. */
class TwitchTest {
    private val body = """
        {"live": [
          {"id": "0123456789abcdef", "name": "PixelBaker", "login": "pixelbaker", "game": "Cozy Farm",
           "title": "Planting turnips", "viewers": 85, "started_at": "2026-12-29T18:00:00+00:00",
           "thumbnail": "/media/twitch/image/0123456789abcdef/thumb?v=1a2b", "avatar": "/media/twitch/image/0123456789abcdef/avatar?v=3c"},
          {"id": "fedcba9876543210", "name": "夜のパン屋", "login": "", "game": "", "title": "", "viewers": null,
           "thumbnail": "https://elsewhere.example/x.jpg", "avatar": ""},
          {"id": "", "name": "no id"},
          {"id": "1111111111111111", "name": ""},
          {"id": "2222222222222222", "name": "Odd", "login": "Not A Login", "viewers": "lots"}
        ]}
    """.trimIndent()

    @Test fun `the hub's answer reads into its live channels, in its order`() {
        val live = TwitchLive.parse(body)
        assertEquals(listOf("PixelBaker", "夜のパン屋", "Odd"), live.map { it.name })
        val first = live[0]
        assertEquals("pixelbaker", first.login)
        assertEquals("Cozy Farm", first.game)
        assertEquals(85L, first.viewers)
        assertEquals("/media/twitch/image/0123456789abcdef/thumb?v=1a2b", first.thumbnail)
        // only the hub's own pictures: the TV never reaches anywhere else for them
        assertEquals("", live[1].thumbnail)
        assertEquals("", live[2].login)
        assertNull(live[2].viewers)
    }

    @Test fun `a broken answer is nobody live`() {
        assertTrue(TwitchLive.parse("not json").isEmpty())
        assertTrue(TwitchLive.parse("{}").isEmpty())
        assertTrue(TwitchLive.parse("""{"live": null}""").isEmpty())
    }

    @Test fun `the card's second line is the game and how many watch, each only when there is one`() {
        val (baker, localized) = TwitchLive.parse(body)
        assertEquals("Cozy Farm · 85 watching", TwitchLive.subline(baker) { "$it watching" })
        assertEquals("", TwitchLive.subline(localized) { "$it watching" })
    }

    @Test fun `the row shows when turned on, and never in guest mode`() {
        assertFalse(TwitchLive.shown(TvConfig(), guest = false))
        assertTrue(TwitchLive.shown(TvConfig(twitch_live = true), guest = false))
        assertFalse(TwitchLive.shown(TvConfig(twitch_live = true), guest = true))
    }

    @Test fun `the row is off and the setting hidden until the hub says otherwise`() {
        val b = json.decodeFromString<Bundle>("""{"config": {}}""")
        assertFalse(b.config.twitch_live)
        assertFalse(b.twitch)
        val on = json.decodeFromString<Bundle>("""{"config": {"twitch_live": true}, "twitch": true}""")
        assertTrue(on.config.twitch_live && on.twitch)
    }

    @Test fun `a channel opens by its login, and by nothing else`() {
        assertEquals("twitch://stream/pixelbaker", TwitchLinks.link("pixelbaker"))
        assertEquals("twitch://stream/night_owl_7", TwitchLinks.link("night_owl_7"))
        assertNull(TwitchLinks.link(""))
        assertNull(TwitchLinks.link("PixelBaker"))
        assertNull(TwitchLinks.link("../x"))
        assertNull(TwitchLinks.link("x".repeat(26)))
    }

    @Test fun `the TV app is used before the older app, and none is none`() {
        assertEquals(TwitchLinks.TV_APP, TwitchLinks.app { true })
        assertEquals(TwitchLinks.APP, TwitchLinks.app { it == TwitchLinks.APP })
        assertNull(TwitchLinks.app { false })
    }

    @Test fun `the TV may ask whether Twitch's apps are installed`() {
        val manifest = java.io.File("src/main/AndroidManifest.xml").readText()
        for (pkg in TwitchLinks.PACKAGES) assertTrue(pkg, manifest.contains("<package android:name=\"$pkg\" />"))
    }

    @Test fun `the live mark's words are readable on its red`() {
        assertTrue(contrast(TWITCH_LIVE_RED, androidx.compose.ui.graphics.Color.White) >= 4.5)
    }

    private fun contrast(a: androidx.compose.ui.graphics.Color, b: androidx.compose.ui.graphics.Color): Double {
        fun lum(c: androidx.compose.ui.graphics.Color): Double {
            fun ch(v: Float) = if (v <= 0.03928f) v / 12.92 else Math.pow((v + 0.055) / 1.055, 2.4)
            return 0.2126 * ch(c.red) + 0.7152 * ch(c.green) + 0.0722 * ch(c.blue)
        }
        val (hi, lo) = listOf(lum(a), lum(b)).sortedDescending()
        return (hi + 0.05) / (lo + 0.05)
    }
}
