/**
 * Playing now on the consoles (#342, backend consoles/playing.py `view_for`): the consoles
 * being played, each `{ console, name, room, game, person, person_name,
 * since }`, as this screen may see them (a Guest screen is told of none, a
 * Kid screen of nobody's name). Read when a screen opens and with its
 * calendar, and pushed by the server (a `playing` directive) whenever it
 * changes. A module-level cache like the packages', so the glance's line and
 * the People sheet always agree. `null` until read, and with the feature off.
 */

import { isolate } from './format.js';
import { t } from './i18n.js';

const listeners = new Set();
let playing = null;

export function setGames(next) {
  playing = next && typeof next === 'object' && next.on && Array.isArray(next.playing) ? next.playing : null;
  for (const listener of [...listeners]) {
    try {
      listener(playing);
    } catch (error) {
      console.error('homeframe: playing listener threw', error);
    }
  }
}

/** What the server last said (a list, maybe empty), or null with the feature off. */
export function getGames() {
  return playing;
}

/** Called on every change. Returns an unsubscribe. */
export function onGames(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One console's line: "Robin is playing Astro Bot on the PS5", "Robin is on
 *  the PS5", "Astro Bot on the PS5", "The PS5 is on". */
export function gameLine(row) {
  const values = { console: isolate(row?.name || ''), game: isolate(row?.game || ''), person: isolate(row?.person_name || '') };
  if (row?.person_name && row?.game) return t('playing.line', values);
  if (row?.person_name) return t('playing.lineNoGame', values);
  if (row?.game) return t('playing.lineNobody', values);
  return t('playing.lineOn', values);
}

/** The glance's lines, at most `max`: one console each. */
export function gameLines(rows, max = 1) {
  return (Array.isArray(rows) ? rows : []).slice(0, max).map(gameLine);
}
