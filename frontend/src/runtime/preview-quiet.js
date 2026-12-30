/**
 * A picture of the board in the admin (`?preview=1`, runtime/preview-pins.js;
 * admin ui/DevicePreview.tsx): the theme gallery, the board editor, a screen's
 * page. It draws the board as a screen would, from the board's own reads, and
 * nothing a screen does for the people standing at it.
 *
 * The gallery runs three such frames at once, and each was a whole screen:
 * its alerts, the notes and messages for "here", its alarms, its intercom
 * and music mode, every menu page built ahead in idle time, every on-demand
 * file fetched ahead. That was 25 of the 28 requests a revisit of the gallery
 * made (2026-12-30). A preview has no "here" (an admin's session is no
 * screen), nobody rings it and nobody opens its menu, so those reads answer
 * with nothing, at once, and what is drawn is the board itself.
 */

/** The reads a preview answers itself: what a screen shows its own people. */
const NOTHING = {
  alerts: [], notes: [], messages: [],
  alarmsState: null, intercom: null, musicMode: null,
};

/** The api of a preview: the per-screen reads above say nothing, without the network. */
export function quietForPreview(api) {
  for (const [name, value] of Object.entries(NOTHING)) {
    if (typeof api?.[name] === 'function') api[name] = () => Promise.resolve(value);
  }
  return api;
}

/**
 * How long a preview gathers its reads before it sends them (runtime/api.js
 * readsTogether). Its reads also wait for its hello (`holdReadsUntil`,
 * runtime/index.js): the boot's own two (what is hidden, the blinds' limits)
 * came ~80 ms before the board's, and the board's tiles mount up to ~250 ms
 * after the hello with three frames on one admin page (the gallery,
 * 2026-12-30), so a wall's 8 ms window sent two requests a frame, and 120 ms
 * still one frame in three. Nobody waits on a preview's first quarter second.
 */
export const PREVIEW_READS = { quietMs: 250, maxWaitMs: 800 };
