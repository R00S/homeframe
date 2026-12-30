/**
 * A wall in a plain browser keeps its screen on (#387): the Screen Wake Lock,
 * where the browser has it. It needs a secure page (HTTPS, or localhost), and
 * the browser lets it go whenever the page is hidden, so it is asked for again
 * each time the page is shown. Where there is none (plain HTTP, an old
 * browser, a webview without it) nothing happens and nothing is said: the
 * Homeframe apps and the Pi's kiosk keep their screens on themselves, and the
 * browser guide in the admin says how to set the device not to sleep.
 *
 * Only for a room's screen: a person's own phone is theirs to lock.
 */

let held = null;

/**
 * Keep the screen awake while this page is shown. Returns a function that
 * stops it. A second call while one is running is the same one.
 */
export function keepAwake({ nav = globalThis.navigator, doc = globalThis.document, secure = globalThis.isSecureContext } = {}) {
  if (held) return held;
  const lock = nav?.wakeLock;
  if (!lock || typeof lock.request !== 'function' || secure === false || !doc) return () => {};
  let sentinel = null;
  let asking = false;
  let stopped = false;

  const ask = () => {
    if (stopped || asking || sentinel || doc.visibilityState !== 'visible') return;
    asking = true;
    Promise.resolve()
      .then(() => lock.request('screen'))
      .then((got) => {
        asking = false;
        if (stopped) {
          got?.release?.().catch?.(() => {});
          return;
        }
        sentinel = got;
        // The browser let it go (the page hidden, the battery low): asked again when shown.
        got?.addEventListener?.('release', () => { if (sentinel === got) sentinel = null; });
      }, () => {
        // Refused (no permission, the battery saver): it is asked again next time the page is shown.
        asking = false;
      });
  };

  doc.addEventListener('visibilitychange', ask);
  ask();
  held = () => {
    stopped = true;
    held = null;
    doc.removeEventListener('visibilitychange', ask);
    const was = sentinel;
    sentinel = null;
    was?.release?.().catch?.(() => {});
  };
  return held;
}
