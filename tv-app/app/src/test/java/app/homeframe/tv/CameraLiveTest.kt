package app.homeframe.tv

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A Home Assistant camera's live video that doesn't start (#378), and what the screen says meanwhile. */
class CameraLiveTest {
    @Test fun `starts are tried again a few times, further apart, then it gives up`() {
        assertEquals(0L, LiveRetry.nextWait(0, 0))
        assertEquals(2_000L, LiveRetry.nextWait(1, 1_000))
        assertEquals(5_000L, LiveRetry.nextWait(2, 10_000))
        assertEquals(10_000L, LiveRetry.nextWait(3, 20_000))
        // four starts in all
        assertNull(LiveRetry.nextWait(4, 30_000))
        assertEquals(4, LiveRetry.ATTEMPTS)
    }

    @Test fun `no start begins a minute after the camera opened`() {
        assertEquals(2_000L, LiveRetry.nextWait(1, 57_999))
        assertNull(LiveRetry.nextWait(1, 58_000))
        assertNull(LiveRetry.nextWait(2, 59_000))
    }

    @Test fun `a slow first playlist has longer than Media3's 8 s, and a start longer still`() {
        assertTrue(LiveRetry.HLS_READ_TIMEOUT_MS > 30_000)                  // the hub waits 30 s for Home Assistant
        assertTrue(LiveRetry.ATTEMPT_MS > LiveRetry.HLS_READ_TIMEOUT_MS)
        assertTrue(LiveRetry.ATTEMPT_MS < LiveRetry.GIVE_UP_MS)
    }

    @Test fun `LIVE shows only over a playing frame`() {
        val opened = LiveTry(openedAt = 0)
        assertEquals(LiveLabel.STARTING, opened.label)
        val playing = opened.onFrame()
        assertEquals(LiveLabel.LIVE, playing.label)
        // the video stopped (its player reconnects): the frozen frame isn't called live
        assertEquals(LiveLabel.STARTING, playing.onLost().label)
        assertEquals(LiveLabel.LIVE, playing.onLost().onFrame().label)
    }

    @Test fun `a failed start waits, says it is starting, and starts again`() {
        val failed = LiveTry(openedAt = 0).onFailed(now = 6_000)
        assertEquals(LiveLabel.STARTING, failed.label)
        assertTrue(failed.waiting)
        assertFalse(failed.playing)
        assertEquals(2_000L, failed.nextInMs)
        val again = failed.next()
        assertEquals(2, again.attempt)
        assertTrue(again.playing)
        assertEquals(1, again.failures)
    }

    @Test fun `after its last start it says live video isn't available, and OK tries again`() {
        var t = LiveTry(openedAt = 0)
        var now = 0L
        repeat(LiveRetry.ATTEMPTS) {
            now += 6_000
            t = t.onFailed(now)
            if (t.waiting) { now += t.nextInMs; t = t.next() }
        }
        assertTrue(t.gaveUp)
        assertFalse(t.playing)
        assertEquals(LiveLabel.UNAVAILABLE, t.label)
        assertEquals(4, t.attempt)
        val retried = t.tryAgain(now = 100_000)
        assertEquals(LiveLabel.STARTING, retried.label)
        assertTrue(retried.playing)
        assertEquals(5, retried.attempt)        // a new player
        assertEquals(0, retried.failures)
        assertEquals(2_000L, retried.onFailed(100_000 + 6_000).nextInMs)   // a whole new minute
    }

    @Test fun `a start that never plays and never fails counts as failed at its time`() {
        // one start of 45 s, then 2 s: the second ends past the minute, so no third
        var t = LiveTry(openedAt = 0).onFailed(LiveRetry.ATTEMPT_MS)
        assertEquals(2_000L, t.nextInMs)
        t = t.next().onFailed(LiveRetry.ATTEMPT_MS + 2_000 + LiveRetry.ATTEMPT_MS)
        assertTrue(t.gaveUp)
    }

    @Test fun `a frame starts the count over`() {
        val t = LiveTry(openedAt = 0).onFailed(5_000).next().onFrame()
        assertEquals(0, t.failures)
        assertTrue(t.framed)
    }

    @Test fun `why it failed is told without an address or token`() {
        val line = PlaybackWhy.describe("camera.front_door", "HLS", "ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT",
            listOf("HttpDataSourceException" to "java.net.SocketTimeoutException: timeout reading http://hub:8000/api/tv/frigate/camera.front_door/live.m3u8?token=abc",
                "SocketTimeoutException" to "timeout"), attempts = 4)
        assertEquals("camera.front_door (HLS): no live video after 4 tries, ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT " +
            "(HttpDataSourceException: java.net.SocketTimeoutException: timeout reading <address> ← SocketTimeoutException: timeout)", line)
        assertFalse(line.contains("token"))
        assertFalse(line.contains("http"))
        assertTrue(PlaybackWhy.describe("c", "HLS", "X", listOf("E" to "a".repeat(1000)), 1).length <= PlaybackWhy.MAX)
        assertEquals("camera.x (HLS): no live video after 1 try, no frame in 45 s",
            PlaybackWhy.describe("camera.x", "HLS", "no frame in 45 s", emptyList(), 1))
    }

    @Test fun `a cause chain is read by class and message`() {
        val e = RuntimeException("outer", java.io.IOException("Response code: 409"))
        assertEquals(listOf("RuntimeException" to "outer", "IOException" to "Response code: 409"), PlaybackWhy.causes(e))
        assertEquals(emptyList<Pair<String, String?>>(), PlaybackWhy.causes(null))
    }

    @Test fun `the words say what is on screen`() {
        val en = ResWords()
        assertEquals("Starting live video…", en.s(R.string.cameras_starting))
        assertEquals("Live video isn't available", en.s(R.string.cameras_no_live))
        assertEquals("This is the camera's last saved picture.", en.s(R.string.cameras_last_picture))
        for (tag in listOf("en-GB", "de", "ar")) {
            val w = ResWords(tag)
            for (id in listOf(R.string.cameras_starting, R.string.cameras_no_live, R.string.cameras_last_picture,
                R.string.cameras_ok_try_again, R.string.cameras_hint_try_again, R.string.pip_hint_try_again,
                R.string.door_pip_hint_try_again)) assertTrue("$tag", w.s(id).isNotBlank())
        }
        assertEquals("Live-Video ist nicht verfügbar", ResWords("de").s(R.string.cameras_no_live))
    }

    /** #382: the still's age, from the hub's X-Picture-Taken. */
    @Test fun `the last saved picture says how old it is`() {
        val en = ResWords()
        val t = 1_798_617_600L
        assertEquals("This is the camera's last saved picture.", PictureAge.line(en, null, t))
        assertEquals("This is the camera's last saved picture, from a moment ago.", PictureAge.line(en, t, t + 59))
        // a TV clock behind the hub's
        assertEquals("a moment ago", PictureAge.age(en, t, t - 300))
        assertEquals("1 minute ago", PictureAge.age(en, t, t + 60))
        assertEquals("59 minutes ago", PictureAge.age(en, t, t + 3599))
        assertEquals("This is the camera's last saved picture, from 2 hours ago.", PictureAge.line(en, t, t + 2 * 3600 + 1800))
        assertEquals("1 hour ago", PictureAge.age(en, t, t + 3600))
        assertEquals("1 day ago", PictureAge.age(en, t, t + 86_400))
        assertEquals("3 days ago", PictureAge.age(en, t, t + 3 * 86_400))
        assertEquals("Das ist das zuletzt gespeicherte Bild der Kamera, aufgenommen vor 2 Stunden.",
            PictureAge.line(ResWords("de"), t, t + 2 * 3600))
        assertEquals("vor 1 Minute", PictureAge.age(ResWords("de"), t, t + 60))
        val ar = ResWords("ar")
        assertEquals("منذ ساعتين", PictureAge.age(ar, t, t + 2 * 3600))
        assertTrue(PictureAge.line(ar, t, t + 5 * 86_400).startsWith("هذه آخر صورة"))
        assertTrue(PictureAge.line(ResWords("en-GB"), t, t + 120).endsWith("from 2 minutes ago."))
    }

    @Test fun `the header is a time or nothing`() {
        assertEquals("X-Picture-Taken", PictureAge.HEADER)
        assertEquals(1_798_617_600L, PictureAge.parse(" 1798617600 "))
        for (h in listOf(null, "", "soon", "0", "-5", "1798617600.5")) assertNull(h, PictureAge.parse(h))
    }

    /** The full-screen camera's LIVE is drawn only for LiveLabel.LIVE, and no Home Assistant camera goes
     *  to stills for good after one error (the `stillsOnly` that was #378). */
    @Test fun `the screens use the policy`() {
        val dir = listOf(File("src/main/java/app/homeframe/tv"), File("app/src/main/java/app/homeframe/tv")).first { it.isDirectory }
        val cams = File(dir, "CamerasActivity.kt").readText()
        val alerts = File(dir, "Alerts.kt").readText()
        val full = cams.substringAfter("private fun FullCamera").substringBefore("fun inflatePlayer")
        assertFalse(full.contains("stillsOnly"))
        assertFalse(alerts.contains("stillsOnly"))
        assertTrue(full.contains("if (label == LiveLabel.LIVE) {"))
        assertEquals(1, Regex("""R\.string\.cameras_live""").findAll(full).count())
        assertTrue(alerts.contains("HaLiveVideo("))
    }
}
