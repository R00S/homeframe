// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { beforeIntent, createIntent, holdPictures, whenShown } from './window-intent.js';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('intent: somebody at this screen (window-intent.js)', () => {
  let intent;
  afterEach(() => intent?.stop());

  it('a wall has intent at its first touch, and keeps it', () => {
    intent = createIntent(document);
    const ran = vi.fn();
    intent.whenOn(ran);
    expect(intent.on).toBe(false);
    expect(beforeIntent()).toBe(true);
    document.dispatchEvent(new Event('pointerdown'));
    expect(intent.on).toBe(true);
    expect(beforeIntent()).toBe(false);
    expect(ran).toHaveBeenCalledTimes(1);
    // Once: a later wait runs at once, a later touch runs nothing again.
    const later = vi.fn();
    intent.whenOn(later);
    expect(later).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('keydown'));
    expect(ran).toHaveBeenCalledTimes(1);
  });

  it('in somebody\'s hand a touch is not intent; a page asked for is', () => {
    intent = createIntent(document, { counts: () => false });
    const ran = vi.fn();
    const cancel = intent.whenOn(ran);
    document.dispatchEvent(new Event('touchstart'));
    expect(intent.on).toBe(false);
    const other = vi.fn();
    intent.whenOn(other);
    cancel();
    intent.intend();
    expect(ran).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('no window, no wait: beforeIntent is false once the window has gone', () => {
    intent = createIntent(document);
    intent.stop();
    expect(beforeIntent()).toBe(false);
  });
});

describe('holdPictures: a sheet built ahead fetches no picture until released', () => {
  const lazy = (src) => {
    const img = document.createElement('img');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('src', src);
    return img;
  };

  it('holds what is there, what comes later and a source changed later; releases them all', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const first = lazy('/cover/1.jpg');
    const eager = document.createElement('img');
    eager.setAttribute('src', '/eager.jpg');
    root.append(first, eager);
    const release = holdPictures(root);
    expect(first.hasAttribute('src')).toBe(false);
    expect(first.getAttribute('data-hd-held-src')).toBe('/cover/1.jpg');
    // An eager picture is already on its way: left alone.
    expect(eager.getAttribute('src')).toBe('/eager.jpg');

    const shelf = document.createElement('div');
    const second = lazy('/cover/2.jpg');
    shelf.append(second);
    root.append(shelf);
    first.setAttribute('src', '/cover/1b.jpg');
    await flush();
    expect(second.hasAttribute('src')).toBe(false);
    expect(first.hasAttribute('src')).toBe(false);
    expect(first.getAttribute('data-hd-held-src')).toBe('/cover/1b.jpg');

    release();
    expect(first.getAttribute('src')).toBe('/cover/1b.jpg');
    expect(second.getAttribute('src')).toBe('/cover/2.jpg');
    expect(root.querySelector('[data-hd-held-src]')).toBeNull();
    // Released: a picture added now loads as any other.
    const third = lazy('/cover/3.jpg');
    root.append(third);
    await flush();
    expect(third.getAttribute('src')).toBe('/cover/3.jpg');
    root.remove();
  });
});

describe('whenShown', () => {
  it('runs at once on a shown page, else on the first visibilitychange to shown', () => {
    const doc = { hidden: true, listeners: [], addEventListener(type, fn) { this.listeners.push(fn); }, removeEventListener(type, fn) { this.listeners = this.listeners.filter((f) => f !== fn); } };
    const ran = vi.fn();
    whenShown(ran, doc);
    doc.listeners.forEach((fn) => fn());
    expect(ran).not.toHaveBeenCalled();
    doc.hidden = false;
    [...doc.listeners].forEach((fn) => fn());
    expect(ran).toHaveBeenCalledTimes(1);
    expect(doc.listeners).toHaveLength(0);
    const now = vi.fn();
    whenShown(now, { hidden: false });
    expect(now).toHaveBeenCalledTimes(1);
  });
});
