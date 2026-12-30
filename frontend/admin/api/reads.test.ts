/**
 * Reads the admin does not send again (api/http.ts, December 2026): lists
 * kept a minute, the event stream's own answers, and a page's reads brought
 * together in one request (`readTogether`, backend api/bundle.py). Each is
 * made stale by a write; a part the bundle could not answer reads alone.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Http = typeof import('./http');

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let http: Http;
beforeEach(async () => {
  (globalThis as { homeframeKeepReads?: boolean }).homeframeKeepReads = true;
  vi.resetModules();
  http = await import('./http');
});
afterEach(() => {
  delete (globalThis as { homeframeKeepReads?: boolean }).homeframeKeepReads;
  vi.unstubAllGlobals();
});

const paths = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.map(([url]) => {
  const u = new URL(String(url));
  return u.pathname + u.search;
});

describe('reads brought together', () => {
  it('sends one request for a page’s reads, and each part’s read is answered from it', async () => {
    const fetch = vi.fn(async (url: URL) => {
      if (url.pathname === '/api/bundle') {
        return json({ answers: {
          '/api/ha/status': { status: 200, body: { connected: true } },
          '/api/setup/ha': { status: 200, body: { configured: true } },
          '/api/chores/ledger?limit=50': { status: 200, body: { entries: [] } },
        } });
      }
      return json({ alone: url.pathname });
    });
    vi.stubGlobal('fetch', fetch);
    http.readTogether(['/api/ha/status', '/api/setup/ha', '/api/chores/ledger?limit=50']);
    const [status, setup, ledger] = await Promise.all([
      http.request('GET', '/api/ha/status'),
      http.request('GET', '/api/setup/ha'),
      http.request('GET', '/api/chores/ledger', undefined, { person: undefined, limit: 50 }),
    ]);
    expect(status).toEqual({ connected: true });
    expect(setup).toEqual({ configured: true });
    expect(ledger).toEqual({ entries: [] });
    expect(paths(fetch)).toEqual([
      '/api/bundle?path=%2Fapi%2Fha%2Fstatus&path=%2Fapi%2Fsetup%2Fha&path=%2Fapi%2Fchores%2Fledger%3Flimit%3D50',
    ]);
    // A part drawn a moment later is answered too; a kept setting for a minute.
    await http.request('GET', '/api/ha/status');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads alone a part the bundle could not answer, with its own error', async () => {
    const fetch = vi.fn(async (url: URL) => {
      if (url.pathname === '/api/bundle') return json({ answers: { '/api/ha/status': { status: 500, body: null } } });
      if (url.pathname === '/api/ha/status') return json({ detail: 'Home Assistant is down' }, 503);
      return json({ alone: url.pathname });
    });
    vi.stubGlobal('fetch', fetch);
    http.readTogether(['/api/ha/status', '/api/setup/ha']);
    await expect(http.request('GET', '/api/ha/status')).rejects.toThrow('Home Assistant is down');
    expect(await http.request('GET', '/api/setup/ha')).toEqual({ alone: '/api/setup/ha' });
    expect(paths(fetch)).toEqual(['/api/bundle?path=%2Fapi%2Fha%2Fstatus&path=%2Fapi%2Fsetup%2Fha', '/api/ha/status', '/api/setup/ha']);
  });

  it('leaves out what is here already, and sends nothing for one read', async () => {
    const fetch = vi.fn(async (url: URL) => json(url.pathname === '/api/bundle' ? { answers: {} } : { ok: true }));
    vi.stubGlobal('fetch', fetch);
    await http.request('GET', '/api/setup/ha');
    http.readTogether(['/api/setup/ha', '/api/setup/mqtt']);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps what it brought for the page that asked, not the next one', async () => {
    const fetch = vi.fn(async (url: URL) => json(url.pathname === '/api/bundle'
      ? { answers: { '/api/setup/progress': { status: 200, body: { step: 'done' } }, '/api/updates': { status: 200, body: {} } } }
      : { step: 'ha' }));
    vi.stubGlobal('fetch', fetch);
    http.readTogether(['/api/setup/progress', '/api/updates']);
    expect(await http.request('GET', '/api/setup/progress')).toEqual({ step: 'done' });
    expect(await http.request('GET', '/api/setup/progress')).toEqual({ step: 'done' });
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(await http.request('GET', '/api/setup/progress')).toEqual({ step: 'ha' });
  });

  it('forgets what it brought on a write', async () => {
    const fetch = vi.fn(async (url: URL) => json(url.pathname === '/api/bundle'
      ? { answers: { '/api/setup/ha': { status: 200, body: { n: 1 } }, '/api/setup/mqtt': { status: 200, body: { n: 1 } } } }
      : { n: 2 }));
    vi.stubGlobal('fetch', fetch);
    http.readTogether(['/api/setup/ha', '/api/setup/mqtt']);
    expect(await http.request('GET', '/api/setup/ha')).toEqual({ n: 1 });
    await http.request('PUT', '/api/setup/ha', { base_url: 'x' });
    expect(await http.request('GET', '/api/setup/ha')).toEqual({ n: 2 });
  });
});

describe('what the event stream keeps current', () => {
  it('answers the status from the stream while it is up, and from the server once it is down', async () => {
    const fetch = vi.fn(async () => json({ from: 'server' }));
    vi.stubGlobal('fetch', fetch);
    http.streamedRead('/api/status', { from: 'stream' });
    expect(await http.request('GET', '/api/status')).toEqual({ from: 'stream' });
    expect(http.peekRead('/api/status')).toEqual({ from: 'stream' });
    expect(fetch).not.toHaveBeenCalled();
    http.streamEnded();
    expect(await http.request('GET', '/api/status')).toEqual({ from: 'server' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('after a write asks the server once, and that answer is the stream’s until it speaks again', async () => {
    const fetch = vi.fn(async () => json({ from: 'server' }));
    vi.stubGlobal('fetch', fetch);
    http.streamedRead('/api/alerts/live', { alerts: [] });
    await http.request('POST', '/api/panels', { id: 'hall' });
    expect(await http.request('GET', '/api/alerts/live')).toEqual({ from: 'server' });
    expect(await http.request('GET', '/api/alerts/live')).toEqual({ from: 'server' });
    // The POST and one read.
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('settings kept a minute', () => {
  it('reads a setting once, again after a write or when the stream says something changed', async () => {
    const fetch = vi.fn(async () => json({ configured: false }));
    vi.stubGlobal('fetch', fetch);
    await http.request('GET', '/api/mealie/config');
    await http.request('GET', '/api/mealie/config');
    expect(fetch).toHaveBeenCalledTimes(1);
    http.staleReads();
    await http.request('GET', '/api/mealie/config');
    expect(fetch).toHaveBeenCalledTimes(2);
    // Live reads are never kept.
    await http.request('GET', '/api/updates');
    await http.request('GET', '/api/updates');
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
