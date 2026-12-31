import { afterEach, describe, expect, it, vi } from 'vitest';

import { keepAwake } from './wake-lock.js';

function fakeDoc(state = 'visible') {
  const listeners = new Set();
  return {
    visibilityState: state,
    addEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener: (type, fn) => { if (type === 'visibilitychange') listeners.delete(fn); },
    show() { this.visibilityState = 'visible'; listeners.forEach((fn) => fn()); },
    hide() { this.visibilityState = 'hidden'; listeners.forEach((fn) => fn()); },
    listeners,
  };
}

function fakeLock() {
  const sentinels = [];
  return {
    sentinels,
    request: vi.fn(async () => {
      const handlers = [];
      const sentinel = {
        released: false,
        addEventListener: (type, fn) => { if (type === 'release') handlers.push(fn); },
        release: vi.fn(async () => { sentinel.released = true; handlers.forEach((fn) => fn()); }),
        drop() { sentinel.released = true; handlers.forEach((fn) => fn()); },
      };
      sentinels.push(sentinel);
      return sentinel;
    }),
  };
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

let stop = () => {};
afterEach(() => { stop(); stop = () => {}; });

describe('a wall in a browser keeps its screen on (#387)', () => {
  it('asks for the screen wake lock, and again each time the page is shown', async () => {
    const lock = fakeLock();
    const doc = fakeDoc();
    stop = keepAwake({ nav: { wakeLock: lock }, doc, secure: true });
    await flush();
    expect(lock.request).toHaveBeenCalledWith('screen');
    // Hidden: the browser lets it go; shown: asked for again.
    doc.hide();
    lock.sentinels[0].drop();
    await flush();
    expect(lock.request).toHaveBeenCalledTimes(1);
    doc.show();
    await flush();
    expect(lock.request).toHaveBeenCalledTimes(2);
    // Shown while held: not asked twice.
    doc.show();
    await flush();
    expect(lock.request).toHaveBeenCalledTimes(2);
  });

  it('lets it go when stopped', async () => {
    const lock = fakeLock();
    const doc = fakeDoc();
    keepAwake({ nav: { wakeLock: lock }, doc, secure: true })();
    await flush();
    expect(doc.listeners.size).toBe(0);
    expect(lock.sentinels.every((s) => s.released)).toBe(true);
  });

  it('does nothing, and says nothing, where there is no wake lock or the page is not secure', async () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const lock = fakeLock();
    keepAwake({ nav: {}, doc: fakeDoc(), secure: true })();
    keepAwake({ nav: { wakeLock: lock }, doc: fakeDoc(), secure: false })();
    await flush();
    expect(lock.request).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it('a refusal is quiet, and asked again next time the page is shown', async () => {
    const lock = { request: vi.fn(async () => { throw new DOMException('denied', 'NotAllowedError'); }) };
    const doc = fakeDoc();
    stop = keepAwake({ nav: { wakeLock: lock }, doc, secure: true });
    await flush();
    doc.show();
    await flush();
    expect(lock.request).toHaveBeenCalledTimes(2);
  });
});
