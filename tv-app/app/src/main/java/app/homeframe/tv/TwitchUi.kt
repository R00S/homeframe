package app.homeframe.tv

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import coil.compose.AsyncImage
import kotlinx.coroutines.delay

/** The "live" mark's red, with white words on it (6.1:1). */
val TWITCH_LIVE_RED = Color(0xFFC62828)

/**
 * Twitch's Live now row (#343, Twitch.kt): a card per followed channel streaming now, the stream's
 * picture with a "live" mark, then the channel, the game and how many watch, and the stream's
 * title. OK opens it in the Twitch app. Nothing shows while nobody is live.
 */
@Composable
fun TwitchRow(look: Look) {
    val ctx = LocalContext.current
    val list by TwitchLive.live.collectAsState()
    LaunchedEffect(Unit) {
        while (true) { TwitchLive.load(); delay(TwitchLive.EVERY_MS) }
    }
    if (list.isEmpty()) return
    val rowState = rememberLazyListState()
    val mem = remember(rowState) { RowMemory(rowState) }
    Column {
        T(stringResource(R.string.twitch_row), 20, look.text, FontWeight.Medium, Modifier.padding(start = SAFE_X, bottom = 2.dp))
        LazyRow(Modifier.fillMaxWidth().height(132.dp).rowEdges(enter = { mem.enter() }), state = rowState,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            contentPadding = PaddingValues(vertical = 10.dp, horizontal = SAFE_X), verticalAlignment = Alignment.CenterVertically) {
            items(list, key = { it.id }) { c ->
                TwitchCard(c, look, Modifier.homeFocus("twitch:${c.id}")
                    .onFocusChanged { if (it.isFocused) mem.saw(c.id, "twitch:${c.id}") }) { TwitchLinks.open(ctx, c) }
            }
        }
    }
}

@Composable
private fun TwitchCard(c: TwitchLive.Channel, look: Look, modifier: Modifier, onClick: () -> Unit) {
    val watching = pluralStringResource(R.plurals.twitch_watching, (c.viewers ?: 0L).coerceAtMost(Int.MAX_VALUE.toLong()).toInt(),
        c.viewers ?: 0L)
    Card(onClick = onClick, modifier = modifier.width(440.dp).height(108.dp),
        shape = CardDefaults.shape(RoundedCornerShape(12.dp)),
        scale = CardDefaults.scale(focusedScale = 1.06f, pressedScale = 1.06f * PRESSED),
        border = CardDefaults.border(focusedBorder = Border(BorderStroke(look.ring(2.dp), look.accent))),
        colors = CardDefaults.colors(containerColor = look.glassFill, focusedContainerColor = look.cardFocused)) {
        Row(Modifier.fillMaxSize().padding(start = 10.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            StreamPicture(c, look)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                T(c.name, 19, look.text, FontWeight.Medium)
                val sub = TwitchLive.subline(c) { watching }
                if (sub.isNotEmpty()) { Spacer(Modifier.height(3.dp)); T(sub, 15, look.sub) }
                if (c.title.isNotBlank()) { Spacer(Modifier.height(5.dp)); T(c.title, 14, look.sub) }
            }
        }
    }
}

/** The stream's picture, 16:9, with the "live" mark; the channel's own picture, then a plain tile, while it has none. */
@Composable
private fun StreamPicture(c: TwitchLive.Channel, look: Look) {
    val ctx = LocalContext.current
    val shape = RoundedCornerShape(8.dp)
    Box(Modifier.width(STREAM_W.dp).fillMaxHeight().clip(shape).background(look.text.copy(alpha = .12f))) {
        val picture = c.thumbnail.ifBlank { c.avatar }.takeIf { it.isNotBlank() && !Demo.active }
        var failed by remember(picture) { mutableStateOf(false) }
        if (picture != null && !failed) {
            AsyncImage(model = Images.stream(ctx, PlexSource.url(picture)),
                contentDescription = null, modifier = Modifier.fillMaxSize(),
                contentScale = if (picture == c.thumbnail) ContentScale.Crop else ContentScale.Fit,
                onError = { failed = true })
        }
        T(stringResource(R.string.twitch_live_mark), 12, Color.White, FontWeight.Bold,
            Modifier.align(Alignment.TopStart).padding(5.dp).clip(RoundedCornerShape(4.dp)).background(TWITCH_LIVE_RED).padding(horizontal = 5.dp, vertical = 1.dp))
    }
}

private const val STREAM_W = 156
