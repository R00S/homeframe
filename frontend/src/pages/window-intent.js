/**
 * Somebody is at this screen: what the pages built ahead wait for before they
 * spend the network.
 *
 * The window builds the menu's heavy pages in idle time (window-open.js
 * warmNext) so that opening one is a class change. Built ahead, they also
 * fetched every picture they hold: the recipe book's, the music library's
 * covers, Watch's posters and the Cameras grid's stills, about 65 pictures and
 * 2 MB in a kitchen wall's first seconds (2026-12-30), on a board nobody had
 * touched and might not touch all day. Now a page built ahead is parked
 * unrendered (`is-ahead`, runtime/css/pages/window.css), so its lazy pictures
 * wait, and the stills prefetch waits too, until there is intent:
 *
 *   - on a wall, the first touch, key or wheel on the screen: somebody is
 *     using it, and the page they open next opens on its pictures;
 *   - in somebody's hand (a phone), only a page asked for: a phone builds
 *     nothing ahead until its menu or a page has been opened.
 *
 * Intent lasts for the life of the page: a wall that has been used once keeps
 * its pages ready, as before.
 */

const INPUT_EVENTS = ['pointerdown', 'touchstart', 'keydown', 'wheel'];

/** The window's intent, while it has one (one window to a page). */
let current = null;

/** Whether nobody has been at this screen yet: a picture made now may be
 *  behind a page built ahead, and should load lazily (recipes.js EAGER_CARDS:
 *  a kept page's cards can be made, from its cached book, before their sheet
 *  is parked unrendered). False where there is no window. */
export const beforeIntent = () => Boolean(current && !current.on);

/**
 * @param {Document} [doc]
 * @param {{ counts?: () => boolean }} [options] `counts()` says whether a plain
 *   touch is intent on this screen (not in somebody's hand: there only an open
 *   page is).
 */
export function createIntent(doc = globalThis.document, { counts = () => true } = {}) {
  let on = false;
  const waiting = new Set();
  const onInput = () => {
    if (counts()) intend();
  };
  const unwatch = () => {
    for (const type of INPUT_EVENTS) doc?.removeEventListener?.(type, onInput, { capture: true });
  };
  for (const type of INPUT_EVENTS) doc?.addEventListener?.(type, onInput, { capture: true, passive: true });

  function intend() {
    if (on) return;
    on = true;
    unwatch();
    for (const fn of [...waiting]) {
      waiting.delete(fn);
      try {
        fn();
      } catch (error) {
        console.error('homeframe: a wait for intent failed', error);
      }
    }
  }

  const api = {
    /** Whether somebody has shown intent yet. */
    get on() {
      return on;
    },
    /** Somebody asked for something (a page opened): intent wherever the screen is. */
    intend,
    /** Runs `fn` once there is intent, at once if there is. Returns a cancel. */
    whenOn(fn) {
      if (on) {
        fn();
        return () => {};
      }
      waiting.add(fn);
      return () => waiting.delete(fn);
    },
    stop() {
      unwatch();
      waiting.clear();
      if (current === api) current = null;
    },
  };
  current = api;
  return api;
}

/** Runs `fn` once the page is shown again (at once if it is). Returns a cancel. */
export function whenShown(fn, doc = globalThis.document) {
  if (!doc?.hidden) {
    fn();
    return () => {};
  }
  const onChange = () => {
    if (doc.hidden) return;
    doc.removeEventListener('visibilitychange', onChange);
    fn();
  };
  doc.addEventListener('visibilitychange', onChange);
  return () => doc.removeEventListener('visibilitychange', onChange);
}

const HELD = 'data-hd-held-src';

/**
 * Holds the lazy pictures under `root` (a sheet built ahead and parked
 * `is-ahead`): their `src` waits in `data-hd-held-src`, so nothing is fetched,
 * until the returned release puts it back. Unrendered is not enough on its
 * own: Chromium loaded a parked sheet's lazy covers and posters anyway on a
 * reload, when the page's cached data drew them before its first frame (86
 * pictures, kitchen wall, 2026-12-30). Lazy pictures only: a lazy one has not
 * been asked for before the microtask the observer runs in, an eager one is
 * already on its way (recipes.js makes none while `beforeIntent()`).
 */
export function holdPictures(root) {
  if (!root?.querySelectorAll) return () => {};
  const hold = (img) => {
    if (img.tagName !== 'IMG' || img.getAttribute('loading') !== 'lazy') return;
    const src = img.getAttribute('src');
    if (!src) return;
    img.setAttribute(HELD, src);
    img.removeAttribute('src');
  };
  const sweep = (node) => {
    if (node.nodeType !== 1) return;
    hold(node);
    for (const img of node.querySelectorAll('img[loading="lazy"][src]')) hold(img);
  };
  sweep(root);
  const observer = typeof MutationObserver === 'function'
    ? new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') hold(record.target);
        else for (const node of record.addedNodes) sweep(node);
      }
    })
    : null;
  observer?.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'loading'] });
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    observer?.disconnect();
    for (const img of root.querySelectorAll(`img[${HELD}]`)) {
      const src = img.getAttribute(HELD);
      img.removeAttribute(HELD);
      if (!img.getAttribute('src')) img.setAttribute('src', src);
    }
  };
}
