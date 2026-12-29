/**
 * Game started / stopped as rule triggers (#342): offered while Game mode and
 * playing now is on, with the console picked from console time's and a part of
 * the game's name; read out in the list's words.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContextRule } from '../../api';
import { _setFeatures } from '../features/useFeatures';

const mocks = vi.hoisted(() => ({ tv: vi.fn(), consoles: vi.fn() }));
vi.mock('../../api/playing', () => ({ playingApi: mocks }));

import { Editor } from './Editor';
import { triggerPhrase } from './phrases';
import { FIRES, triggerChoices } from './model';

const RULE: ContextRule = {
  id: 'minecraft', name: 'Minecraft lights', enabled: true,
  trigger: { type: 'game_started', console: null, game: null },
  conditions: [], action: { type: 'house_alert', title: '{person} is playing {game}', message: '', kind: 'info', seconds: 0 },
  scope: { kind: 'global' }, priority: 0, cooldown: 5, quiet_hours: null,
} as ContextRule;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no server in this test'); }));
  mocks.consoles.mockResolvedValue({ on: true, consoles: [{ id: 'ps5', name: 'PS5', room: 'den' }] });
  _setFeatures({ mode: 'ha', features: [{ id: 'game_mode', standalone: 'no', enabled: true }] } as never);
});
afterEach(() => {
  mocks.consoles.mockReset();
  _setFeatures(null);
  vi.unstubAllGlobals();
});

describe('a game as a rule trigger', () => {
  it('is offered only with the feature on, and always run', () => {
    expect(triggerChoices(false).map((c) => c.value)).not.toContain('game_started');
    expect(triggerChoices(true).map((c) => c.value)).toEqual(
      ['entity_state', 'presence', 'occupancy', 'game_started', 'game_stopped']);
    expect(FIRES.has('game_stopped')).toBe(true);
  });

  it('picks the console and the game, not an entity', async () => {
    const onSave = vi.fn(async () => true);
    render(<Editor rule={RULE} boards={[]} rooms={[]} panels={[]} cameras={[]} onSave={onSave} onCancel={() => {}} />);
    const consoles = await waitFor(() => {
      const select = (screen.getAllByRole('combobox') as HTMLSelectElement[])
        .find((found) => [...found.options].some((o) => o.textContent === 'Any console'))!;
      expect([...select.options].map((o) => o.textContent)).toEqual(['Any console', 'PS5']);
      return select;
    });
    expect(screen.queryByText('Watch')).toBeNull();
    fireEvent.change(consoles, { target: { value: 'ps5' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^Game/ }), { target: { value: 'Minecraft' } });
    expect(screen.getByText(/can say \{console\}, \{game\} and \{person\}/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = (onSave.mock.calls[0] as unknown as [ContextRule])[0];
    expect(saved.trigger).toMatchObject({ type: 'game_started', console: 'ps5', game: 'Minecraft' });
  });

  it('reads out as a game starting or stopping', () => {
    const { container, rerender } = render(<p>{triggerPhrase(RULE)}</p>);
    expect(container.textContent?.replace(/[\u2066-\u2069]/g, '')).toBe('a game starts on any console');
    rerender(<p>{triggerPhrase({ ...RULE, trigger: { type: 'game_stopped', console: 'ps5', game: 'Minecraft' } })}</p>);
    expect(container.textContent?.replace(/[\u2066-\u2069]/g, '')).toBe('Minecraft stops on ps5');
  });
});
