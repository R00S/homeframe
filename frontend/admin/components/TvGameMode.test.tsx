/**
 * A TV's game mode and playing now (#342, TvEditor.tsx `GameModeSection`), against
 * a stubbed /api/playing: off until the feature is on, what plays on its consoles,
 * and the setting it edits (off by default; the consoles, lights, switch and hold).
 */

import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TvGameMode } from '../tvhub';
import { _setFeatures } from './features/useFeatures';

const mocks = vi.hoisted(() => ({ tv: vi.fn(), consoles: vi.fn() }));
vi.mock('../api/playing', () => ({ playingApi: mocks }));

import { GameModeSection, playingWords } from './TvEditor';

const ENTITIES = [
  { entity_id: 'light.den_lamp', name: 'Den lamp', state: 'on' },
  { entity_id: 'select.hdmi_switch', name: 'HDMI switch', state: 'HDMI 1' },
];
const ROBIN = { console: 'ps5', name: 'PS5', room: 'den', game: 'Astro Bot', person: 'local_robin', person_name: 'Robin', since: '2026-12-29T16:00:00Z' };
const plain = (text: string | null) => (text ?? '').replace(/[\u2066-\u2069]/g, '');

function Harness({ start, seen }: { start: TvGameMode | null; seen: (next: TvGameMode) => void }) {
  const [value, setValue] = useState(start);
  return <GameModeSection tvId="den-tv" value={value} entities={ENTITIES} onChange={(next) => { setValue(next); seen(next); }} />;
}

beforeEach(() => {
  mocks.tv.mockResolvedValue({
    on: true, consoles: [{ id: 'ps5', name: 'PS5', room: 'den' }], playing: [ROBIN],
    game_mode: { since: '2026-12-29T16:00:00Z', lights: ['light.den_lamp'], input: 'select.hdmi_switch', held: 2 },
  });
});
afterEach(() => {
  mocks.tv.mockReset();
  _setFeatures(null);
});

describe('game mode on a TV', () => {
  it('asks for the feature first, and reads nothing while it is off', () => {
    _setFeatures({ mode: 'ha', features: [{ id: 'game_mode', standalone: 'no', enabled: false }] } as never);
    render(<Harness start={null} seen={() => {}} />);
    expect(screen.getByText(/Turn on Game mode and playing now under Features/)).toBeTruthy();
    expect(mocks.tv).not.toHaveBeenCalled();
  });

  it('says what plays, and edits a setting that starts off', async () => {
    _setFeatures({ mode: 'ha', features: [{ id: 'game_mode', standalone: 'no', enabled: true }] } as never);
    const seen = vi.fn();
    render(<Harness start={null} seen={seen} />);
    await waitFor(() => expect(screen.getByText((_, node) => node?.tagName === 'LI' && plain(node.textContent) === 'Robin is playing Astro Bot on the PS5')).toBeTruthy());
    expect(screen.getByText('Game mode is on: 1 light dimmed, 2 alerts waiting.')).toBeTruthy();
    const use = screen.getByRole('checkbox', { name: 'Use game mode on this TV' }) as HTMLInputElement;
    expect(use.checked).toBe(false);
    fireEvent.click(use);
    fireEvent.click(screen.getByRole('checkbox', { name: 'PS5' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a light' }), { target: { value: 'den' } });
    fireEvent.click(screen.getByRole('option', { name: /Den lamp/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'select.hdmi_switch' } });
    expect(screen.getByText("Type the console's input.")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('HDMI 3'), { target: { value: 'HDMI 3' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hold alerts that can wait' }));
    expect(seen).toHaveBeenLastCalledWith({
      enabled: true, consoles: ['ps5'], lights: ['light.den_lamp'], brightness: 20,
      input: 'select.hdmi_switch', input_option: 'HDMI 3', hold_alerts: false,
    });
  });

  it('says a console with nobody or no game as it can', () => {
    expect(plain(playingWords({ ...ROBIN, game: '' }))).toBe('Robin is on the PS5');
    expect(plain(playingWords({ ...ROBIN, person_name: '', game: '' }))).toBe('The PS5 is on');
  });
});
