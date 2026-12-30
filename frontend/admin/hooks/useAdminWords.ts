/**
 * The admin's words in its language, a page's at a time (#332).
 *
 * Another language's admin catalog comes in parts, one file per feature
 * (i18n/<tag>/admin/<group>.json, registered in components/Shell.tsx), each
 * fetched the first time one of its sentences is asked for (core/i18n.js
 * registerCatalogParts). Until it arrives the sentence is English. English
 * itself bundles only the groups every page needs and comes in parts too
 * (lib/adminEnglishWords.ts); until one of those arrives its sentence says
 * nothing. So:
 *
 *  - the page is held back (hidden, never longer than HOLD_MAX_MS) from the
 *    moment a render asks for a part until the redraw with its words is in:
 *    the English (or, in English, an empty label) never paints. Only the page
 *    (`#hda-main`): the rail, the band and the tabs say bundled words and stay
 *    where they are. Holding the whole admin blanked everything for a few
 *    hundred milliseconds each time a page was first opened, which read as
 *    the admin reloading on every click (December 2026);
 *  - each arrival redraws the whole admin (App holds this hook; nothing in the
 *    admin is memoized against it);
 *  - soon after the admin shows, the rest of the language's parts are fetched,
 *    a few at a time in idle moments, so a page opened later has its words
 *    already: one at a time, three seconds in, a big house's 150 parts took
 *    the first minute, and a page opened meanwhile was held back.
 *
 * A part that does not arrive (offline) leaves English: the hold ends with it
 * (an English part that does not arrive leaves its ids, as a missing word does).
 */
import { useEffect, useLayoutEffect, useReducer } from 'react';
import { getLocale, onLocale, onWords, onWordsWanted, prefetchCatalogParts, wordsPending } from '../../src/core/i18n.js';

/** Longest the page is held back for its words. */
export const HOLD_MAX_MS = 1500;
/** How long after the admin shows (or its language changes) the rest of the parts start arriving. */
const PREFETCH_DELAY_MS = 400;
/** How many parts are on their way at once while they are fetched ahead. */
const PREFETCH_AT_ONCE = 4;

/** What a hold hides: the page under the menus, else (before the shell is drawn) the whole admin. */
function page(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return document.getElementById('hda-main') ?? document.getElementById('admin-root') ?? document.body;
}

let held: HTMLElement | null | false = false;
let holdTimer: ReturnType<typeof setTimeout> | undefined;

function release(): void {
  if (holdTimer !== undefined) clearTimeout(holdTimer);
  holdTimer = undefined;
  if (held === false) return;
  held?.style.removeProperty('visibility');
  held = false;
}

function hold(redraw: () => void): void {
  const pending = wordsPending();
  if (!pending) return;
  if (held === false) {
    held = page();
    if (held) held.style.visibility = 'hidden';
    holdTimer = setTimeout(release, HOLD_MAX_MS);
  }
  // A failed part brings no words (no onWords): redraw anyway, and the layout
  // effect below lets the page show.
  void pending.then(redraw);
}

function idle(next: () => void): void {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(next, { timeout: 2000 });
  } else setTimeout(next, 50);
}

/** Whether the page is held back for its words now (for tests). */
export function wordsHeld(): boolean {
  return held !== false;
}

export function useAdminWords(): void {
  const [version, redraw] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    const stopWords = onWords(() => redraw());
    const stopWanted = onWordsWanted(() => hold(redraw));
    // Parts the first render asked for, before these listeners were here.
    hold(redraw);
    return () => {
      stopWords();
      stopWanted();
      release();
    };
  }, []);

  // After each redraw: the page shows once no part it asked for is on its way.
  useLayoutEffect(() => {
    if (!wordsPending()) release();
  }, [version]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => { void prefetchCatalogParts(getLocale(), idle, PREFETCH_AT_ONCE); }, PREFETCH_DELAY_MS);
    };
    later();
    const stop = onLocale(later);
    return () => {
      stop();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
}
