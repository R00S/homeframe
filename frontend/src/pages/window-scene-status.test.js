// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { _resetSurfaceManager } from '../core/surface-manager.js';
import { pinClock } from '../../test-clock.js';
import { tileValue } from './window-tiles.js';

/* A scene tile with `status_entity`: a compact live icon value in place of
 * static words, still a scene. And a board whose glance weather line is off. */

beforeEach(() => {
  _resetSurfaceManager();
  pinClock('2026-12-22T14:00:00');
});

describe('what a scene tile with a status entity says', () => {
  it('a weather entity: its condition icon and temperature, compact', () => {
    const tile = { kind: 'scene', entity: 'scene.weather_view', icon: 'weather', label: 'Weather', value: 'Open', status_entity: 'weather.home' };
    const states = { 'weather.home': { state: 'cloudy', attributes: { temperature: 4.4 } } };
    expect(tileValue(tile, states)).toEqual({ value: '4°', weather: 'cloudy', compact: true });
  });

  it('another entity: its level with the tile icon, the long aside dropped', () => {
    const pollen = { kind: 'scene', entity: 'scene.pollen_view', icon: 'fan', label: 'Pollen', status_entity: 'sensor.pollen' };
    expect(tileValue(pollen, { 'sensor.pollen': { state: 'Låg (gräs, gråbo)' } })).toEqual({ value: 'Låg', unit: undefined, compact: true, icon: 'fan' });
    expect(tileValue(pollen, { 'sensor.pollen': { state: 'unavailable' } })).toMatchObject({ value: '—', compact: true });
  });

  it('without a status entity the scene tile says its set words as before', () => {
    expect(tileValue({ kind: 'scene', entity: 'scene.x', value: 'Open' }, {})).toEqual({ value: 'Open' });
    expect(tileValue({ kind: 'scene', entity: 'scene.x' }, {})).toEqual({ value: 'Set' });
  });
});

describe('a scene tile with a live status on the window', () => {
  it('shows the compact icon value, still runs its scene, and leaves the weather line off', async () => {
    const { default: widget } = await import('./window.js');
    const calls = [];
    const states = {
      'weather.home': { state: 'cloudy', attributes: { temperature: 4.4 } },
      'sensor.pollen': { state: 'Låg (gräs, gråbo)' },
    };
    const ctx = {
      states,
      config: {
        morning: false,
        weather: { entity: 'weather.home', line: false },
        tiles: [
          { kind: 'scene', entity: 'scene.weather_view', icon: 'weather', label: 'Weather', value: 'Open', status_entity: 'weather.home' },
          { kind: 'scene', entity: 'scene.pollen_view', icon: 'fan', label: 'Pollen', value: 'Open', status_entity: 'sensor.pollen' },
        ],
      },
      callService: (domain, service, opts) => calls.push([domain, service, opts]),
      api: {},
    };
    const root = widget.render(ctx);
    document.body.append(root);
    const values = [...root.querySelectorAll('.hd-win__tile-value')];
    expect(values[0].classList.contains('is-status')).toBe(true);
    expect(values[0].textContent).toBe('4°');
    expect(values[0].querySelector('.hd-wx--cloudy')).not.toBeNull();
    expect(values[1].textContent).toBe('Låg');
    expect(values[1].querySelector('.hd-win__tile-status svg')).not.toBeNull();
    expect(root.textContent).not.toContain('Öppna');
    expect(root.querySelector('.hd-win__lines')?.textContent ?? '').not.toContain('cloudy');
    root.querySelector('.hd-win__tile--scene').click();
    expect(calls[0]).toEqual(['scene', 'turn_on', { target: { entity_id: 'scene.weather_view' } }]);
    root._face?.destroy?.();
    root.remove();
  });
});
