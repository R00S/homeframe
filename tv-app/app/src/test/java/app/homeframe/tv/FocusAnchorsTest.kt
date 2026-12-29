package app.homeframe.tv

import androidx.compose.ui.focus.FocusRequester
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * #377: a key press on a Shield died with "FocusRequester is not initialized" from inside
 * HomeActivity.dispatchKeyEvent. A focus destination (focusProperties' up / down / enter / exit)
 * that is on no element throws from Compose's own key handling, where no runCatching reaches.
 */
class FocusAnchorsTest {
    @Test fun `a requester on nothing is not a destination`() {
        val r = FocusRequester()
        assertSame(FocusRequester.Default, r.ifAttached())
        FocusAnchors.attach(r)
        assertSame(r, r.ifAttached())
        FocusAnchors.detach(r)
        assertSame(FocusRequester.Default, r.ifAttached())
    }

    @Test fun `on two elements it stays until both are gone`() {
        val r = FocusRequester()
        FocusAnchors.attach(r); FocusAnchors.attach(r)
        FocusAnchors.detach(r)
        assertTrue(FocusAnchors.attached(r))
        FocusAnchors.detach(r)
        assertFalse(FocusAnchors.attached(r))
        FocusAnchors.detach(r)                      // one detach too many leaves it at none, not below
        FocusAnchors.attach(r)
        assertTrue(FocusAnchors.attached(r))
        FocusAnchors.detach(r)
    }

    @OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
    @Test fun `Default and Cancel pass through`() {
        assertSame(FocusRequester.Default, FocusRequester.Default.ifAttached())
        assertSame(FocusRequester.Cancel, FocusRequester.Cancel.ifAttached())
    }

    @Test fun `the guard knows Compose's own error and nothing else`() {
        // the real thing: Compose's requester on no element, asked for focus
        val e = runCatching { FocusRequester().requestFocus() }.exceptionOrNull()
        assertTrue("Compose no longer throws here: $e", e != null && FocusAnchors.isUnattached(e))
        assertFalse(FocusAnchors.isUnattached(IllegalStateException("something else")))
        assertFalse(FocusAnchors.isUnattached(IllegalArgumentException("FocusRequester is not initialized")))
    }

    @Test fun `a caught error is said to be caught and kept short`() {
        val note = Watchdog.caughtNote("x".repeat(5000))
        assertTrue(note.startsWith("caught, kept running: "))
        assertEquals(3000, note.length)
    }

    /**
     * Every focus destination in the TV app is Default, Cancel, a HomeFocus stop (each guarded
     * inside) or given through ifAttached(): a bare requester here is how the Shield's crash came
     * about (the Plex row's remembered poster from the last tab, Search's first recent search under
     * the on-screen keyboard, the guide's tab scrolled away).
     */
    @Test fun `every focus destination is guarded`() {
        val dir = listOf(File("src/main/java/app/homeframe/tv"), File("app/src/main/java/app/homeframe/tv")).first { it.isDirectory }
        val bare = dir.listFiles { f -> f.name.endsWith(".kt") }!!.sortedBy { it.name }.flatMap { f ->
            FocusDestinations.bare(f.readText()).map { "${f.name}: $it" }
        }
        assertEquals("focus destinations not given through ifAttached()", emptyList<String>(), bare)
    }

    @Test fun `the scan finds a bare destination`() {
        val src = """
            Modifier.focusProperties { down = if (a.isEmpty()) first else FocusRequester.Default }
            Modifier.focusProperties { exit = { d -> when (d) {
                FocusDirection.Down -> HomeFocus.tabTarget()
                FocusDirection.Up, FocusDirection.Left -> picture
                else -> FocusRequester.Default
            } } }
            Modifier.focusProperties { enter = { tabs[tab] ?: FocusRequester.Default }; canFocus = on }
            Modifier.focusProperties { start = back.ifAttached(); end = FocusRequester.Cancel }
        """
        assertEquals(listOf("first", "picture", "tabs[tab]"), FocusDestinations.bare(src))
    }
}

/** The focusProperties destinations in Kotlin source that are not guarded (see FocusAnchorsTest). */
object FocusDestinations {
    private val dirs = Regex("""(?:this\.)?\b(up|down|left|right|start|end|next|previous|enter|exit)\s*=(?!=)\s*""")
    private val arm = Regex("""^\s*((?:FocusDirection\.\w+\s*,?\s*)+|else)\s*->\s*(.*)$""")
    private val ok = listOf(
        Regex("""(androidx\.compose\.ui\.focus\.)?FocusRequester\.(Default|Cancel)"""),
        Regex(""".+\.ifAttached\(\)"""),
        Regex("""HomeFocus\.\w+\(.*\)"""),
    )

    fun bare(src: String): List<String> = blocks(src).flatMap { b -> expressions(b) }.flatMap { unguarded(it) }

    private fun blocks(src: String): List<String> = Regex("""focusProperties\s*\{""").findAll(src).map { m ->
        var i = m.range.last + 1; var depth = 1
        while (depth > 0 && i < src.length) { depth += when (src[i]) { '{' -> 1; '}' -> -1; else -> 0 }; i++ }
        src.substring(m.range.last + 1, i - 1)
    }.toList()

    private fun expressions(block: String): List<String> = block.lines().flatMap { line ->
        dirs.findAll(line).map { line.substring(it.range.last + 1).substringBefore(';') }.toList() +
            listOfNotNull(arm.find(line)?.groupValues?.get(2))
    }

    /** Drops each `if (...)` / `when (...)` condition, parentheses matched. */
    private fun withoutConditions(s: String): String {
        val out = StringBuilder(); var i = 0
        val start = Regex("""^(if|when)\s*\(""")
        while (i < s.length) {
            val m = if (i == 0 || !(s[i - 1].isLetterOrDigit() || s[i - 1] == '_')) start.find(s.substring(i)) else null
            if (m != null) {
                var j = i + m.value.length; var depth = 1
                while (depth > 0 && j < s.length) { depth += when (s[j]) { '(' -> 1; ')' -> -1; else -> 0 }; j++ }
                out.append(' '); i = j
            } else { out.append(s[i]); i++ }
        }
        return out.toString()
    }

    private fun unguarded(expr: String): List<String> {
        val e = withoutConditions(expr.replace(Regex("""^\s*\{\s*(\w+\s*->)?"""), "")).trimEnd().trimEnd('}').trim()
        return e.split(Regex("""\belse\b|\?:|;""")).map { it.trim().trimEnd('}').trim() }
            .filter { it.isNotEmpty() && !it.endsWith("{") && !it.startsWith("canFocus") }
            .filterNot { a -> ok.any { it.matches(a) } }
    }
}
