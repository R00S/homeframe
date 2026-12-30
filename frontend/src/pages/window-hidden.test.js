/**
 * A hidden page asks for nothing (pages/window.js): the camera tile's still
 * was fetched every fifteen seconds while the page was out of sight (an app in
 * the background, a phone's locked browser). Back on the glass, it is fetched
 * at once rather than at the next tick.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

function setHidden(hidden) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  setHidden(false);
  vi.useRealTimers();
});

describe('a camera tile on a hidden page', () => {
  it('takes no new still while hidden, and one at once when shown again', async () => {
    vi.useFakeTimers();
    const { default: widget } = await import('./window.js');
    const asked = [];
    const ctx = {
      states: {},
      config: { tiles: [{ kind: 'camera', camera: 'porch', label: 'Porch' }] },
      frigate: { snapshotUrl: (camera) => { asked.push(camera); return `/snap/${camera}`; } },
      callService: () => {},
    };
    const root = widget.render(ctx);
    document.body.append(root);
    try {
      vi.advanceTimersByTime(31_000);
      const awake = asked.length;
      expect(awake).toBeGreaterThan(0);

      setHidden(true);
      const before = asked.length;
      vi.advanceTimersByTime(60_000);
      expect(asked.length).toBe(before);

      setHidden(false);
      expect(asked.length).toBeGreaterThan(before);
    } finally {
      root._face?.destroy?.();
      root.remove();
    }
  });

  it('asks for the still at a height a tile can use, not the camera\'s full size', async () => {
    const { snapshotFor, SNAPSHOT_HEIGHT } = await import('./window-common.js');
    const url = snapshotFor({ snapshotUrl: (c) => `/api/frigate/snapshot/${c}` }, 'porch', 7);
    expect(url).toBe(`/api/frigate/snapshot/porch?h=${SNAPSHOT_HEIGHT}&t=7`);
    expect(SNAPSHOT_HEIGHT).toBeLessThanOrEqual(720);
  });
});
