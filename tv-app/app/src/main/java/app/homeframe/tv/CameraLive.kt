package app.homeframe.tv

/**
 * A Home Assistant camera's live video, opened full screen or in the doorbell window (#378).
 *
 * A battery camera (a Eufy doorbell, say) has to wake up before Home Assistant has any video,
 * and Home Assistant holds the first playlist until a whole segment exists: one failed start
 * is not the end of it. The video is tried again a few times, a little longer apart each time,
 * and none is started a minute after the camera opened ([LiveRetry]). Until a frame plays the
 * screen says it is starting; when it gives up it says live video isn't available and that
 * the picture is the camera's last saved one, and OK tries again. LIVE shows only over a
 * playing frame ([LiveTry.label]).
 */
object LiveRetry {
    /** At most this many starts of the video, the first among them. */
    const val ATTEMPTS = 4
    /** The waits before the second, third and fourth start. */
    val WAITS_MS = longArrayOf(2_000, 5_000, 10_000)
    /** No start begins this long after the camera opened (or after Try again). */
    const val GIVE_UP_MS = 60_000L
    /** A start with no frame after this long counts as failed. Longer than [HLS_READ_TIMEOUT_MS],
     *  so a first playlist that is slow to come still has time to play. */
    const val ATTEMPT_MS = 45_000L

    /**
     * Home Assistant's HLS through the hub: how long to wait for an answer. Media3's default
     * (8 s) is too short for the first playlist, which Home Assistant answers only once the
     * camera has sent one whole segment and started the next; a battery camera waking up takes
     * longer than that. 40 s is a little over the hub's own 30 s wait for Home Assistant
     * (ha/cameras.py `_relay_get`), so the hub's answer, an error or the playlist, comes first.
     */
    const val HLS_READ_TIMEOUT_MS = 40_000
    /** Reaching the hub itself: it is on the same network, so this only covers a busy one. */
    const val HLS_CONNECT_TIMEOUT_MS = 10_000

    /**
     * After [failures] failed starts, [elapsedMs] after the camera opened: how long to wait
     * before the next start, or null to stop trying.
     */
    fun nextWait(failures: Int, elapsedMs: Long): Long? {
        if (failures <= 0) return 0
        if (failures >= ATTEMPTS) return null
        val wait = WAITS_MS[(failures - 1).coerceAtMost(WAITS_MS.size - 1)]
        return if (elapsedMs + wait >= GIVE_UP_MS) null else wait
    }
}

/** What a camera's name has beside it, over the picture. */
enum class LiveLabel {
    /** The red dot and LIVE: a frame of the video is playing. */
    LIVE,
    /** The video is starting (or about to be tried again): the still shows, and says so. */
    STARTING,
    /** Gave up: live video isn't available, the still is the camera's last saved picture. */
    UNAVAILABLE,
}

/**
 * Where a camera's live video is: which start this is ([attempt], the player's key), how many
 * failed in a row, whether a frame is playing now ([frame]) or has this start ([framed]),
 * whether the next start is waiting, whether it gave up. [openedAt] is when trying began.
 */
data class LiveTry(
    val openedAt: Long,
    val attempt: Int = 1,
    val failures: Int = 0,
    val frame: Boolean = false,
    val framed: Boolean = false,
    val waiting: Boolean = false,
    /** While [waiting]: how long until the next start. */
    val nextInMs: Long = 0,
    val gaveUp: Boolean = false,
) {
    val label: LiveLabel get() = when {
        frame -> LiveLabel.LIVE
        gaveUp -> LiveLabel.UNAVAILABLE
        else -> LiveLabel.STARTING
    }

    /** Whether the player is on now (not between starts, not given up). */
    val playing: Boolean get() = !waiting && !gaveUp

    /** A frame played: it's live, and the starts' count starts over. */
    fun onFrame() = copy(frame = true, framed = true, failures = 0, waiting = false, gaveUp = false)

    /** The video stopped after it had played (the player reconnects by itself): not live meanwhile. */
    fun onLost() = copy(frame = false)

    /** This start failed before a frame (an error, or nothing by [LiveRetry.ATTEMPT_MS]) at [now]:
     *  wait for the next, or give up. */
    fun onFailed(now: Long): LiveTry {
        val failures = failures + 1
        val wait = LiveRetry.nextWait(failures, now - openedAt)
        return copy(failures = failures, frame = false, framed = false, waiting = wait != null,
            nextInMs = wait ?: 0, gaveUp = wait == null)
    }

    /** The wait is over: the next start. */
    fun next() = copy(attempt = attempt + 1, waiting = false, nextInMs = 0, frame = false, framed = false)

    /** Try again, chosen after it gave up: a fresh round of starts from [now]. */
    fun tryAgain(now: Long) = LiveTry(openedAt = now, attempt = attempt + 1)
}

/**
 * Why a camera's video didn't play, for the hub's TV history (#378): the player's error
 * ([code], Media3's name for it), the stream's kind, and the chain of causes by class and
 * message. Never an address: a web address in a message is cut out, with its query (a
 * token may be in one), and the line is kept short.
 */
object PlaybackWhy {
    private val ADDRESS = Regex("""\b[a-z][a-z0-9+.-]*://\S+""", RegexOption.IGNORE_CASE)
    const val MAX = 300

    fun describe(camera: String, kind: String, code: String, causes: List<Pair<String, String?>>, attempts: Int): String {
        val why = causes.take(3).joinToString(" ← ") { (name, message) ->
            val m = message?.let { clean(it) }?.takeIf { it.isNotBlank() }
            if (m == null) name else "$name: $m"
        }
        val line = "$camera ($kind): no live video after $attempts ${if (attempts == 1) "try" else "tries"}, $code"
        return (if (why.isEmpty()) line else "$line ($why)").take(MAX)
    }

    /** [message] with any web address taken out, on one line. */
    fun clean(message: String): String =
        ADDRESS.replace(message, "<address>").replace(Regex("\\s+"), " ").trim()

    /** A throwable's chain of causes, as [describe] takes it. */
    fun causes(e: Throwable?): List<Pair<String, String?>> =
        generateSequence(e) { it.cause.takeIf { c -> c !== it } }.take(4)
            .map { (it::class.java.simpleName.ifEmpty { it::class.java.name }) to it.message }.toList()
}

/**
 * How old a Home Assistant camera's still is, said under "Live video isn't available" (#382): the
 * hub sends when it was taken with each still ([HEADER], seconds since the epoch). An older hub
 * sends none, and the line says only that it is the last saved picture.
 */
object PictureAge {
    const val HEADER = "X-Picture-Taken"

    /** The header's time, or null when it is missing or not a time. */
    fun parse(header: String?): Long? = header?.trim()?.toLongOrNull()?.takeIf { it > 0 }

    /** "This is the camera's last saved picture, from 2 hours ago." A time ahead of [nowS] (the
     *  TV's clock behind the hub's) is "a moment ago". */
    fun line(w: Say, takenS: Long?, nowS: Long): String {
        if (takenS == null) return w.s(R.string.cameras_last_picture)
        return w.s(R.string.cameras_last_picture_from, age(w, takenS, nowS))
    }

    fun age(w: Say, takenS: Long, nowS: Long): String {
        val m = ((nowS - takenS).coerceAtLeast(0) / 60).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        return when {
            m < 1 -> w.s(R.string.cameras_picture_now)
            m < 60 -> w.n(R.plurals.cameras_picture_minutes, m, m)
            m < 24 * 60 -> (m / 60).let { w.n(R.plurals.cameras_picture_hours, it, it) }
            else -> (m / (24 * 60)).let { w.n(R.plurals.cameras_picture_days, it, it) }
        }
    }
}
