import { describe, expect, it, vi } from 'vitest';

import { PREVIEW_READS, quietForPreview } from './preview-quiet.js';

/* A picture of the board in the admin (`?preview=1`): the board's own reads,
 * none of what a screen shows the people at it. */
describe("the admin's picture of a board", () => {
  it('answers the per-screen reads itself, with nothing, and leaves the board its own', async () => {
    const api = {
      alerts: vi.fn(), notes: vi.fn(), messages: vi.fn(), alarmsState: vi.fn(), intercom: vi.fn(), musicMode: vi.fn(),
      people: vi.fn(async () => ({ people: [] })),
    };
    const quiet = quietForPreview(api);
    expect(await quiet.alerts()).toEqual([]);
    expect(await quiet.notes()).toEqual([]);
    expect(await quiet.messages()).toEqual([]);
    expect(await quiet.alarmsState()).toBe(null);
    expect(await quiet.intercom()).toBe(null);
    expect(await quiet.musicMode()).toBe(null);
    expect(await quiet.people()).toEqual({ people: [] });
    expect(api.people).toHaveBeenCalled();
  });

  it('gathers its reads longer than a wall does, and never long', () => {
    expect(PREVIEW_READS.quietMs).toBeGreaterThan(8);
    expect(PREVIEW_READS.maxWaitMs).toBeLessThanOrEqual(1000);
  });
});
