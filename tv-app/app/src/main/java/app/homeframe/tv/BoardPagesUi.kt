package app.homeframe.tv

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.tv.material3.*
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * The room board's named pages on the TV (#309): Home, Cameras, Kids, as the wall's rail or
 * tabs (#305; frontend window-pages.js, the phone's tabs). The server sends the pages of the
 * board the TV's room shows, each with the tiles a TV can press (backend tv/board_pages.py).
 * Without Compose, so it can be tested.
 */
object BoardPages {
    /** Only a board of two pages or more has pages to switch between. */
    fun shown(pages: List<BoardPage>): Boolean = pages.size >= 2

    /** The page at [at] (kept in range), and its tiles as the controls row draws them. */
    fun page(pages: List<BoardPage>, at: Int): BoardPage? = pages.getOrNull(at.coerceIn(0, (pages.size - 1).coerceAtLeast(0)))

    fun ids(page: BoardPage?): List<String> = page?.tiles?.map { it.entity }?.filter { it.isNotBlank() }?.distinct().orEmpty()

    fun labels(page: BoardPage?): Map<String, String> = page?.tiles?.filter { it.label.isNotBlank() }?.associate { it.entity to it.label }.orEmpty()

    /** The focus key of page [at]'s tab ([homeFocus]): Up from the Plex tabs and Back land on it. */
    fun tabKey(at: Int): String = "page:$at"

    /**
     * Where Back goes from the Pages row (#353): a later page goes back to the first, the
     * highlight on its tab, one Back for it; on the first page, or with the highlight elsewhere
     * on Home, null: Back does what it always did there.
     */
    fun backTo(at: Int, inRow: Boolean): Int? = if (inRow && at > 0) 0 else null

    /**
     * Does a later page go back to the first on its own ([TilePages.RETURN_MS] after it was
     * picked)? Not while the highlight is in the row (#353): the page would change, and its tiles
     * go, under the highlight of someone still choosing; the minute starts again once it leaves.
     */
    fun returns(at: Int, inRow: Boolean): Boolean = at > 0 && !inRow
}

/**
 * A line of page names over the home rows, the one shown lit; OK on one shows its tiles beside
 * them (the room's controls, [ControlTiles]). The first page is the calm one, as on the walls: the row goes back
 * to it [TilePages.RETURN_MS] after a page was picked once the highlight has left the row, and when Home is left.
 *
 * Remote (#353): the names are a tab row. Coming in from another row, or Left from the tiles
 * (Right on a right-to-left screen), lands on the lit page's name, never on whichever name is
 * nearest; Left on the first name stops there, Right off the last goes on into the tiles, Up and
 * Down leave the row. Back on a later page shows the first one again with the highlight on its
 * name; one more Back is Home's own.
 */
@Composable
fun PagesRow(pages: List<BoardPage>, look: Look, states: Map<String, EntityState>) {
    var at by remember { mutableIntStateOf(0) }
    var pickedAt by remember { mutableLongStateOf(0L) }
    var inRow by remember { mutableStateOf(false) }
    var focusTab by remember { mutableStateOf<Int?>(null) }
    val visible by Repo.homeVisible.collectAsState()
    LaunchedEffect(visible) { if (!visible) at = 0 }
    LaunchedEffect(at, pickedAt, inRow) {
        if (!BoardPages.returns(at, inRow)) return@LaunchedEffect
        delay(TilePages.RETURN_MS)
        at = 0
    }
    val on = at.coerceIn(0, pages.size - 1)
    BackHandler(enabled = visible && BoardPages.backTo(on, inRow) != null) {
        at = BoardPages.backTo(on, inRow) ?: 0
        focusTab = at
    }
    // the tiles of the page left are gone in the frame after: the highlight goes once the tab is drawn
    LaunchedEffect(focusTab) {
        val to = focusTab ?: return@LaunchedEffect
        withFrameNanos { }
        runCatching { HomeFocus.req(BoardPages.tabKey(to)).requestFocus() }
        focusTab = null
    }
    // Up from the tab row under it lands on the lit page (HomeFocus.aboveTabs)
    SideEffect { HomeFocus.pagesAt = on }
    DisposableEffect(Unit) { onDispose { HomeFocus.pagesAt = null } }
    val page = BoardPages.page(pages, on)
    val ids = BoardPages.ids(page)
    // one line: the page names, then the picked page's tiles beside them
    Row(Modifier.padding(bottom = 10.dp).onFocusChanged { inRow = it.hasFocus }, verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.pageTabs { HomeFocus.req(BoardPages.tabKey(on)) },
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            pages.forEachIndexed { i, p ->
                val lit = i == on
                Surface(onClick = { at = i; pickedAt = System.currentTimeMillis() },
                    modifier = Modifier.homeFocus(BoardPages.tabKey(i)).spokenTab(lit),
                    shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
                    colors = ClickableSurfaceDefaults.colors(
                        containerColor = if (lit) look.accent else look.glassFill,
                        focusedContainerColor = if (lit) look.accent else look.cardFocused),
                    border = ClickableSurfaceDefaults.border(
                        border = Border(BorderStroke(1.dp, look.glassEdge), shape = RoundedCornerShape(50)),
                        focusedBorder = Border(BorderStroke(look.ring(2.dp), look.text), shape = RoundedCornerShape(50))),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1.06f, pressedScale = 1.06f * PRESSED)) {
                    T(p.name, 17, if (lit) look.onAccent else look.text, if (lit) FontWeight.Medium else FontWeight.Normal,
                        Modifier.padding(horizontal = 18.dp, vertical = 7.dp))
                }
            }
        }
        Spacer(Modifier.width(24.dp))
        // keyed by the page: a new page starts on its own first tiles
        Column(Modifier.weight(1f)) {
            key(on) {
                if (ids.isEmpty()) T(stringResource(R.string.pages_empty), 16, look.sub, modifier = Modifier.padding(start = 6.dp))
                else ControlTiles(ids, look, states, BoardPages.labels(page))
            }
        }
    }
}

/**
 * The Pages row's names as a tab row (#353): focus coming in lands on [lit]; the start end
 * stops ([rowEdges]); past the far end it goes on to the tiles beside them.
 */
@OptIn(ExperimentalComposeUiApi::class)
private fun Modifier.pageTabs(lit: () -> FocusRequester): Modifier = this
    .focusProperties { enter = { lit().ifAttached() } }
    .rowEdges(right = false)

/**
 * The order of the home screen's rows (#310): the TV's `home_rows`, top first. Each row once;
 * a row it leaves out, or one this app does not know, keeps the usual place after them.
 */
object HomeRows {
    const val PLEX = "plex"
    const val LIVE = "live_tv"
    const val APPS = "apps"
    val USUAL = listOf(PLEX, LIVE, APPS)
    /** Every order a TV can pick, the usual one first: the same six as the admin's (TvEditor.tsx ROW_ORDERS). */
    val ORDERS = listOf(
        USUAL, listOf(LIVE, PLEX, APPS), listOf(PLEX, APPS, LIVE),
        listOf(LIVE, APPS, PLEX), listOf(APPS, PLEX, LIVE), listOf(APPS, LIVE, PLEX))

    /** Is a row shown above the Plex row, in [order] with these rows shown? */
    fun rowAbovePlex(order: List<String>, plex: Boolean, live: Boolean): Boolean {
        if (!plex) return false
        val shown = order.filter { it == APPS || (it == LIVE && live) || it == PLEX }
        return shown.firstOrNull() != PLEX
    }

    fun order(picked: List<String>): List<String> {
        val known = picked.filter { it in USUAL }.distinct()
        return known + USUAL.filter { it !in known }
    }

    /** Settings → Row order's choices (#315): null is the house's order (none of the TV's own), then the six. */
    val CHOICES: List<List<String>?> = listOf<List<String>?>(null) + ORDERS

    /** The choice a TV is on: null while it follows the house's order, else its own. */
    fun picked(c: TvConfig): List<String>? =
        if (!c.home_rows_own) null else order(c.home_rows).takeIf { it in ORDERS } ?: USUAL

    /** What the TV sends the hub for a choice: its own order, or null to go back to the house's. */
    fun patch(choice: List<String>?): JsonObject = buildJsonObject {
        put("home_rows", choice?.let { o -> JsonArray(o.map { JsonPrimitive(it) }) }
            ?: JsonNull)
    }

    /**
     * A config patch as the hub answers it (tv_api.py `bundle_for`), for the TV to show before the
     * answer comes (Repo.patchConfig) and for the demo house: a row order set is the TV's own; null
     * is the house's order ([house]) again.
     */
    fun echo(patch: JsonObject, house: List<String>): JsonObject {
        val rows = patch["home_rows"] ?: return patch
        val own = rows is JsonArray
        val shown = if (own) rows else JsonArray(order(house).map { JsonPrimitive(it) })
        return JsonObject(patch + mapOf("home_rows" to shown, "home_rows_own" to JsonPrimitive(own)))
    }
}
