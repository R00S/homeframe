/**
 * `fetch` for a plain JSON read (`GET /api/...`), sent with the others asked
 * for in the same moment once the runtime gathers reads (runtime/api.js
 * `readsTogether`). Until then, and for anything else, it is `fetch`.
 *
 * Here rather than in runtime/api.js so the small caches under core/ (the
 * people, the ignored entities, the cover limits) can default to it without
 * reaching up into the runtime.
 */
let reader = null;

/** Set by runtime/api.js; null puts plain `fetch` back. */
export function setReader(fn) {
  reader = typeof fn === 'function' ? fn : null;
}

export function readFetch(input, init) {
  return reader ? reader(input, init) : fetch(input, init);
}
