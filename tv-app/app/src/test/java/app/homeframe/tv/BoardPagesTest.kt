package app.homeframe.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test

/** The room board's pages on the TV (#309), and the order of the home rows (#310). */
class BoardPagesTest {
    private val pages = listOf(
        BoardPage("Home", listOf(BoardTile("light.lamp", "Lamp"), BoardTile("cover.blinds"))),
        BoardPage("Movie night", listOf(BoardTile("scene.movie", ""), BoardTile("scene.movie", "Again"))),
    )

    @Test fun `a board of one page has no pages row`() {
        assertFalse(BoardPages.shown(emptyList()))
        assertFalse(BoardPages.shown(pages.take(1)))
        assertTrue(BoardPages.shown(pages))
    }

    @Test fun `a page's tiles, once each, with the board's names for them`() {
        assertEquals(listOf("light.lamp", "cover.blinds"), BoardPages.ids(BoardPages.page(pages, 0)))
        assertEquals(mapOf("light.lamp" to "Lamp"), BoardPages.labels(BoardPages.page(pages, 0)))
        assertEquals(listOf("scene.movie"), BoardPages.ids(BoardPages.page(pages, 1)))
        // out of range: kept in it
        assertEquals("Movie night", BoardPages.page(pages, 9)?.name)
        assertEquals("Home", BoardPages.page(pages, -1)?.name)
        assertEquals(null, BoardPages.page(emptyList(), 0))
    }

    @Test fun `Back on a later page shows the first again, once, and only from the row`() {
        // #353: one Back for the page, the next is Home's own
        assertEquals(0, BoardPages.backTo(2, inRow = true))
        assertEquals(null, BoardPages.backTo(0, inRow = true))
        // the highlight on the apps or Plex rows: Back is Home's, whatever page is lit
        assertEquals(null, BoardPages.backTo(2, inRow = false))
    }

    @Test fun `a later page goes back to the first on its own only once the highlight has left the row`() {
        assertTrue(BoardPages.returns(1, inRow = false))
        assertFalse(BoardPages.returns(1, inRow = true))
        assertFalse(BoardPages.returns(0, inRow = false))
    }

    @Test fun `each page's tab has its own focus key, the one Up from the Plex tabs goes to`() {
        assertEquals("page:0", BoardPages.tabKey(0))
        assertEquals(listOf("page:0", "page:1"), pages.indices.map { BoardPages.tabKey(it) })
        HomeFocus.pagesAt = 1
        HomeFocus.rowAbovePlex = false
        val tab = HomeFocus.req(BoardPages.tabKey(1))
        try {
            // only once the tab is drawn (#377: a destination on nothing throws from the key press)
            assertTrue(HomeFocus.aboveTabs() !== tab)
            FocusAnchors.attach(tab)
            assertTrue(HomeFocus.aboveTabs() === tab)
        } finally { HomeFocus.pagesAt = null; FocusAnchors.detach(tab) }
    }

    @Test fun `the pages come in the tv's config`() {
        val cfg = json.decodeFromString(TvConfig.serializer(),
            """{"pages":[{"name":"Home","tiles":[{"entity":"light.lamp","label":"Lamp"}]},{"name":"Kids","tiles":[]}]}""")
        assertEquals(listOf("Home", "Kids"), cfg.pages.map { it.name })
        assertEquals("", json.decodeFromString(TvConfig.serializer(), "{}").clock_face)
    }

    @Test fun `the home rows keep each row once, the usual order after the picked ones`() {
        assertEquals(listOf("plex", "live_tv", "apps"), HomeRows.order(emptyList()))
        assertEquals(listOf("live_tv", "plex", "apps"), HomeRows.order(listOf("live_tv")))
        assertEquals(listOf("apps", "plex", "live_tv"), HomeRows.order(listOf("apps", "apps", "weather", "plex")))
    }

    @Test fun `every one of the six row orders can be picked`() {
        assertEquals(6, HomeRows.ORDERS.distinct().size)
        assertEquals(HomeRows.USUAL, HomeRows.ORDERS.first())
        for (o in HomeRows.ORDERS) assertEquals(o, HomeRows.order(o))
    }

    @Test fun `Up from the Plex tabs goes to a row above it only where one is shown`() {
        assertEquals(false, HomeRows.rowAbovePlex(HomeRows.USUAL, plex = true, live = true))
        assertEquals(true, HomeRows.rowAbovePlex(listOf("live_tv", "apps", "plex"), plex = true, live = true))
        assertEquals(true, HomeRows.rowAbovePlex(listOf("apps", "plex", "live_tv"), plex = true, live = false))
        assertEquals(false, HomeRows.rowAbovePlex(listOf("live_tv", "plex", "apps"), plex = true, live = false))
        assertEquals(false, HomeRows.rowAbovePlex(listOf("apps", "plex", "live_tv"), plex = false, live = true))
    }

    @Test fun `Row order starts with the house's, picked while the TV has none of its own`() {
        assertEquals(null, HomeRows.CHOICES.first())
        assertEquals(HomeRows.ORDERS, HomeRows.CHOICES.drop(1))
        assertEquals(null, HomeRows.picked(TvConfig(home_rows = listOf("apps", "plex", "live_tv"), home_rows_own = false)))
        assertEquals(listOf("apps", "plex", "live_tv"), HomeRows.picked(TvConfig(home_rows = listOf("apps", "plex", "live_tv"), home_rows_own = true)))
    }

    @Test fun `the house's choice clears the TV's own order, the others set it`() {
        assertEquals(JsonObject(mapOf("home_rows" to JsonNull)), HomeRows.patch(null))
        assertEquals(JsonObject(mapOf("home_rows" to JsonArray(listOf("live_tv", "plex", "apps").map { JsonPrimitive(it) }))),
            HomeRows.patch(listOf("live_tv", "plex", "apps")))
    }

    @Test fun `until the hub answers, a cleared order shows the house's`() {
        val house = listOf("apps", "live_tv", "plex")
        val cleared = HomeRows.echo(HomeRows.patch(null), house)
        assertEquals(JsonArray(house.map { JsonPrimitive(it) }), cleared["home_rows"])
        assertEquals(JsonPrimitive(false), cleared["home_rows_own"])
        val set = HomeRows.echo(HomeRows.patch(HomeRows.USUAL), house)
        assertEquals(JsonArray(HomeRows.USUAL.map { JsonPrimitive(it) }), set["home_rows"])
        assertEquals(JsonPrimitive(true), set["home_rows_own"])
        val other = JsonObject(mapOf("theme" to JsonPrimitive("warm")))
        assertEquals(other, HomeRows.echo(other, house))
    }

    @Test fun `the hub's answer decodes as the TV's own order or the house's`() {
        val c = json.decodeFromString(TvConfig.serializer(),
            """{"home_rows":["apps","plex","live_tv"],"home_rows_own":false,"house_home_rows":["apps","plex","live_tv"]}""")
        assertEquals(null, HomeRows.picked(c))
        assertEquals(listOf("apps", "plex", "live_tv"), c.house_home_rows)
        // an older hub sends neither: the house's, the usual order
        assertEquals(HomeRows.USUAL, json.decodeFromString(TvConfig.serializer(), "{}").house_home_rows)
    }
}
