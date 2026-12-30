// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { installGlance } from './window-glance.js';

/* The glance's reads are asked together, so they go out as one request with
 * the board's other reads (runtime/api.js readsTogether): one after another
 * they were three more requests on a kitchen wall's start, each a round trip
 * behind the last (2026-12-30). */
function glance(api) {
  const mk = () => document.createElement('div');
  const w = {
    config: { morning: false },
    root: { classList: { toggle() {} }, clientHeight: 800 },
    timeNode: mk(), ampmNode: mk(), dateNode: mk(), linesNode: mk(), hoursNode: mk(), quietNode: mk(),
    live: { states: {}, dashboard: {}, api }, alerts: [], hourly: [], daily: [], events: [], countdowns: [],
    roomy: () => false, nowPlaying: () => null, changed: () => true,
    faceImage: () => document.createElement('span'), personName: () => '', moreButton: null,
  };
  installGlance(w);
  return w;
}

describe("the glance's reads", () => {
  it("asks for the trip, the countdowns, the trash day and the air at once", async () => {
    const later = [];
    const ask = (value) => vi.fn(() => new Promise((resolve) => later.push(() => resolve(value))));
    const api = { trip: ask({ to: 'Lisbon' }), countdowns: ask([{ n: 1 }]), trashDay: ask({ day: 'mon' }), air: ask([]) };
    const w = glance(api);
    const done = w.refreshTrip();
    expect([api.trip, api.countdowns, api.trashDay, api.air].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1, 1]);
    later.forEach((fn) => fn());
    await done;
    expect(w.trip).toEqual({ to: 'Lisbon' });
    expect(w.countdowns).toEqual([{ n: 1 }]);
    expect(w.trash).toEqual({ day: 'mon' });
  });

  it('asks for leave-by, the packages, what is playing and the power at once', async () => {
    const later = [];
    const ask = (value) => vi.fn(() => new Promise((resolve) => later.push(() => resolve(value))));
    const api = { leaveBy: ask([{ id: 'e1' }]), energyNow: ask({ on: true }) };
    const w = glance(api);
    w.refreshPackages = ask(undefined);
    w.refreshGames = ask(undefined);
    const done = w.refreshLeave();
    expect([api.leaveBy, w.refreshPackages, w.refreshGames, api.energyNow].map((fn) => fn.mock.calls.length)).toEqual([1, 1, 1, 1]);
    later.forEach((fn) => fn());
    await done;
    expect(w.leave).toEqual([{ id: 'e1' }]);
    expect(w.energyNow).toEqual({ on: true });
  });
});
