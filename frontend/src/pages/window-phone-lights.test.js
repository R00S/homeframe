// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { _resetSurfaceManager } from '../core/surface-manager.js';
import { pinClock } from '../../test-clock.js';
import { phonePart } from './window-phone-lazy.js';
import { sheetsPart } from './window-open.js';

/* A room's own board on a phone (release review, Dec 29): every room board
 * whose wall has lights has them on the phone too, and one tap switches them.
 * Room boards never carry a house rooms list, so the Rooms card is not there to
 * hold them: the board's light tile is in Quick, as on the wall. */

beforeAll(() => Promise.all([phonePart.load(), sheetsPart.load()]));
beforeEach(() => {
  _resetSurfaceManager();
  pinClock('2026-12-22T14:00:00');
});

const mounted = [];
afterEach(() => {
  for (const root of mounted.splice(0)) {
    root._face?.destroy();
    root.remove();
  }
});

const light = (id, state) => ({ entity_id: id, state, attributes: { friendly_name: id } });

/** The demo house's room boards, as the server generates their tiles (api/window.py). */
const BOARDS = {
  kitchen: [
    { kind: 'timer', entity: 'timer.oven', label: 'Timer' },
    { kind: 'light', entity: 'light.kitchen_main', entities: ['light.kitchen_main', 'light.kitchen_under_cabinet'], label: 'Kitchen lights' },
    { kind: 'media', entity: 'media_player.kitchen_speaker', label: 'Kitchen Speaker' },
  ],
  bedroom: [
    { kind: 'light', entity: 'light.bedroom_bedside', entities: ['light.bedroom_bedside', 'light.bedroom_ceiling'], label: 'Lights' },
    { kind: 'cover', entities: ['cover.bedroom_blinds'], label: 'Blinds' },
  ],
  hall: [{ kind: 'light', entity: 'light.hall', entities: ['light.hall'], label: 'Lights' }],
  office: [{ kind: 'light', entity: 'light.office_ceiling', entities: ['light.office_ceiling', 'light.office_desk'], label: 'Lights' }],
};

async function phone(room, tiles, extra = {}) {
  const { default: widget } = await import('./window.js');
  const ids = tiles.flatMap((tile) => (tile.kind === 'light' ? tile.entities : []));
  const states = Object.fromEntries(ids.map((id) => [id, light(id, 'off')]));
  const calls = [];
  const root = widget.render({
    states,
    config: { tiles, face: 'phone', job: room, ...extra },
    dashboard: { id: `${room}-window` },
    callService: (domain, service, data) => calls.push([domain, service, data]),
  });
  document.body.append(root);
  mounted.push(root);
  return { root, calls };
}

const lightTiles = (root) => [...root.querySelectorAll('.hd-ph__grid .hd-ph__tile')]
  .filter((node) => /light/i.test(node.textContent ?? ''));

describe("a room board's lights on a phone", () => {
  for (const [room, tiles] of Object.entries(BOARDS)) {
    it(`${room}: the lights are there, and one tap switches them`, async () => {
      const { root, calls } = await phone(room, tiles);
      const [tile] = lightTiles(root);
      expect(tile, 'a light tile in Quick').toBeTruthy();
      tile.click();
      const lights = tiles.find((each) => each.kind === 'light').entities;
      const switched = calls.find(([domain]) => domain === 'light');
      expect(switched?.[1]).toBe('turn_on');
      expect([switched?.[2]?.target?.entity_id].flat().sort()).toEqual([...lights].sort());
    });
  }

  it('an empty rooms list on a room board does not take its lights away', async () => {
    const { root } = await phone('office', BOARDS.office, { rooms: [] });
    expect(lightTiles(root)).toHaveLength(1);
  });
});
