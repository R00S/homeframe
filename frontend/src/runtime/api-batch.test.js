import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BATCH_MAX_WAIT_MS, READS_HELD_MAX_MS, getJson, holdReadsUntil, readsAside, readsNow, readsTogether } from './api.js';
import { readFetch } from '../core/reads.js';

/* Reads made together go as one `GET /api/batch` (runtime/api.js, backend
 * core/batch.py), each answered as it would have been on its own. */

const wait = (ms = BATCH_MAX_WAIT_MS + 10) => new Promise((resolve) => setTimeout(resolve, ms));

const lines = (...items) => items.map((item) => `${JSON.stringify(item)}\n`).join('');

/** A streamed NDJSON answer, a chunk per piece (a line may be cut in two). */
function streamed(pieces) {
  const encoder = new TextEncoder();
  const chunks = pieces.map((piece) => encoder.encode(piece));
  return {
    getReader: () => ({
      read: async () => (chunks.length ? { done: false, value: chunks.shift() } : { done: true, value: undefined }),
    }),
  };
}

// What fetch hands back, where the test's window has no Response of its own.
class FakeResponse {
  constructor(text, { status = 200 } = {}) {
    this.status = status;
    this.ok = status >= 200 && status < 300;
    this.text = async () => text;
    this.json = async () => JSON.parse(text);
  }
}

let calls;
function stubFetch(handler) {
  calls = [];
  globalThis.fetch = vi.fn(async (url, init) => {
    calls.push(String(url));
    return handler(new URL(String(url), 'http://x'), init);
  });
}
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  if (typeof globalThis.Response !== 'function') vi.stubGlobal('Response', FakeResponse);
  readsTogether(true);
});
afterEach(() => {
  readsTogether(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('reads together', () => {
  it('reads asked for in the same moment go as one request, each answered as its own', async () => {
    stubFetch(async (url) => {
      expect(url.pathname).toBe('/api/batch');
      expect(url.searchParams.getAll('p')).toEqual(['/api/notes/here', '/api/ha/weather/forecast?entity_id=weather.home&forecast_type=daily', '/api/nope']);
      const body = lines({ i: 1, s: 200, b: { forecast: [1] } }, { i: 2, s: 404, b: { detail: 'Not Found' } }, { i: 0, s: 200, b: { notes: ['a'] } });
      return { ok: true, status: 200, body: streamed([body.slice(0, 20), body.slice(20)]) };
    });
    const notes = getJson('/api/notes/here');
    const weather = getJson('/api/ha/weather/forecast', { entity_id: 'weather.home', forecast_type: 'daily' });
    const nope = getJson('/api/nope');
    expect(await notes).toEqual({ notes: ['a'] });
    expect(await weather).toEqual({ forecast: [1] });
    await expect(nope).rejects.toMatchObject({ status: 404, message: 'Not Found' });
    expect(calls).toHaveLength(1);
  });

  it('one read alone is fetched as before', async () => {
    stubFetch(async () => json({ ok: 1 }));
    expect(await getJson('/api/alarms')).toEqual({ ok: 1 });
    expect(calls.map((c) => new URL(c).pathname)).toEqual(['/api/alarms']);
  });

  it('what the batch cannot carry, and what it never answered, is fetched on its own', async () => {
    stubFetch(async (url) => {
      if (url.pathname === '/api/batch') return { ok: true, status: 200, body: streamed([lines({ i: 0, x: 1 })]) };
      return json({ alone: url.pathname });
    });
    const a = getJson('/api/a');
    const b = getJson('/api/b');
    expect(await a).toEqual({ alone: '/api/a' });
    expect(await b).toEqual({ alone: '/api/b' });
    expect(calls.map((c) => new URL(c).pathname)).toEqual(['/api/batch', '/api/a', '/api/b']);
  });

  it('a server with no batch: every read on its own from then on', async () => {
    stubFetch(async (url) => (url.pathname === '/api/batch' ? json({ detail: 'Not Found' }, 404) : json({ at: url.pathname })));
    const first = [getJson('/api/a'), getJson('/api/b')];
    expect(await Promise.all(first)).toEqual([{ at: '/api/a' }, { at: '/api/b' }]);
    calls.length = 0;
    await Promise.all([getJson('/api/c'), getJson('/api/d')]);
    expect(calls.map((c) => new URL(c).pathname)).toEqual(['/api/c', '/api/d']);
  });

  it('readFetch (the core caches) goes with the others and answers as fetch would', async () => {
    stubFetch(async () => ({ ok: true, status: 200, body: streamed([lines({ i: 0, s: 200, b: { entity_ids: ['light.x'] } }, { i: 1, s: 401, b: { detail: 'No' } })]) }));
    const ignored = readFetch('/api/ignored', { credentials: 'same-origin' });
    const people = readFetch('/api/people', { credentials: 'same-origin' });
    const a = await ignored;
    expect(a.ok).toBe(true);
    expect(await a.json()).toEqual({ entity_ids: ['light.x'] });
    const b = await people;
    expect(b.ok).toBe(false);
    expect(b.status).toBe(401);
    expect(calls).toHaveLength(1);
  });

  it('off (the tests, the admin): reads go on their own', async () => {
    readsTogether(false);
    stubFetch(async (url) => json({ at: url.pathname }));
    await Promise.all([getJson('/api/a'), getJson('/api/b')]);
    await wait();
    expect(calls.map((c) => new URL(c).pathname)).toEqual(['/api/a', '/api/b']);
  });
});

describe('reads together, held and set aside', () => {
  const batchOf = (url) => url.searchParams.getAll('p');
  const answerAll = async (url) => {
    if (url.pathname !== '/api/batch') return json({ alone: url.pathname });
    return { ok: true, status: 200, body: streamed([lines(...batchOf(url).map((p, i) => ({ i, s: 200, b: { p } })))]) };
  };

  it('the same read asked twice in one wave is asked once, each caller with its own copy', async () => {
    stubFetch(answerAll);
    const a = getJson('/api/playing');
    const b = getJson('/api/playing');
    const c = getJson('/api/trips/next');
    const [first, second] = [await a, await b];
    expect(first).toEqual({ p: '/api/playing' });
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    await c;
    expect(calls).toHaveLength(1);
    expect(batchOf(new URL(calls[0]))).toEqual(['/api/playing', '/api/trips/next']);
  });

  it("a preview's reads wait for its hello and go with the board's (holdReadsUntil)", async () => {
    stubFetch(answerAll);
    readsTogether(true, { quietMs: 5, maxWaitMs: 20 });
    let hello;
    holdReadsUntil(new Promise((resolve) => { hello = resolve; }));
    const early = getJson('/api/ignored');
    await wait(60);
    expect(calls).toHaveLength(0);
    hello();
    const board = getJson('/api/people');
    await Promise.all([early, board]);
    expect(calls).toHaveLength(1);
    expect(batchOf(new URL(calls[0]))).toEqual(['/api/ignored', '/api/people']);
  });

  it('a hello that never comes holds reads no longer than READS_HELD_MAX_MS', async () => {
    vi.useFakeTimers();
    try {
      stubFetch(answerAll);
      holdReadsUntil(new Promise(() => {}));
      const read = getJson('/api/ignored');
      await vi.advanceTimersByTimeAsync(READS_HELD_MAX_MS - 1);
      expect(calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(BATCH_MAX_WAIT_MS + 2);
      expect(calls).toHaveLength(1);
      await read;
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads set aside wait for the next ones and go together; a touch sends them at once', async () => {
    vi.useFakeTimers();
    try {
      stubFetch(answerAll);
      let end = readsAside();
      const meals = getJson('/api/mealie/mealplan');
      end();
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls).toHaveLength(0);
      end = readsAside();
      const recipes = getJson('/api/mealie/recipes');
      end();
      await vi.advanceTimersByTimeAsync(5100);
      expect(calls).toHaveLength(1);
      expect(batchOf(new URL(calls[0]))).toEqual(['/api/mealie/mealplan', '/api/mealie/recipes']);
      await Promise.all([meals, recipes]);
      // Somebody touches the screen: what waits goes now.
      end = readsAside();
      const music = getJson('/api/music/library');
      end();
      await vi.advanceTimersByTimeAsync(50);
      expect(calls).toHaveLength(1);
      readsNow();
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toHaveLength(2);
      await music;
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read set aside starts its clock when it is sent', async () => {
    vi.useFakeTimers();
    try {
      stubFetch(answerAll);
      const end = readsAside({ quietMs: 5000, maxMs: 15000 });
      const kept = getJson('/api/mealie/mealplan', {}, 3000);
      end();
      await vi.advanceTimersByTimeAsync(5100);
      await expect(kept).resolves.toEqual({ alone: '/api/mealie/mealplan' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a read anybody waits for takes what was set aside along, at the usual pace', async () => {
    vi.useFakeTimers();
    try {
      stubFetch(answerAll);
      const end = readsAside();
      const kept = getJson('/api/mealie/mealplan');
      end();
      const now = getJson('/api/ha/weather/forecast');
      await vi.advanceTimersByTimeAsync(BATCH_MAX_WAIT_MS + 1);
      expect(calls).toHaveLength(1);
      await Promise.all([kept, now]);
    } finally {
      vi.useRealTimers();
    }
  });
});
