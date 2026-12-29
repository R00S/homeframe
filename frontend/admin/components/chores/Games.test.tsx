/**
 * Games (#355) in Household → Chores: hidden until the house turns Games on,
 * then what the Kids' quiz pays, each child's level, and whether games on a
 * TV count as TV time (the household's pick, off until they pick it). A made-up family:
 * Robin (a kid) and Alex.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  settings: vi.fn(),
  saveSettings: vi.fn(async (value: unknown) => ({ ...(value as object), set_by: 'u1' })),
}));

vi.mock('../../api/games', () => ({ gamesApi: mocks }));

import { Games, paysWords } from './Games';
import { _setFeatures } from '../features/useFeatures';

const people = [
  { id: 'person_alex', name: 'Alex', kid: false, local: false, photo_url: null, points: 0, sensor: '' },
  { id: 'local_robin', name: 'Robin', kid: true, local: true, photo_url: null, points: 0, sensor: '' },
];
const nothing = { points_per_right: 0, daily_points: 10, tv_minutes: 0, pass_percent: 80, levels: {}, counts_as_tv_time: false, set_by: null };
const on = (enabled: boolean) => _setFeatures({ mode: 'full', features: [{ id: 'party_games', standalone: 'full', enabled }] } as never);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.settings.mockResolvedValue(nothing);
});
afterEach(() => _setFeatures(null));

describe('games in chores', () => {
  it('is not there while Games is off, and asks nothing', () => {
    on(false);
    const { container } = render(<Games people={people} />);
    expect(container.textContent).toBe('');
    expect(mocks.settings).not.toHaveBeenCalled();
  });

  it('says nothing pays yet, then saves the amounts and a child\'s level', async () => {
    on(true);
    render(<Games people={people} />);
    await screen.findByText("The Kids' quiz pays nothing yet.");
    // Only the children have a level.
    expect(screen.queryByLabelText('Quiz level for Alex')).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Chore points a right answer/), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/^TV minutes for a pass/), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Quiz level for Robin'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith({ ...nothing, points_per_right: 2, tv_minutes: 15, levels: { local_robin: 3 } }));
    await screen.findByText('2 points a right answer, up to 10 a day · 15 minutes of TV for 80% right, once a day');
  });

  it('leaves games out of TV time until the household picks it, then saves the pick', async () => {
    on(true);
    render(<Games people={people} />);
    const pick = await screen.findByLabelText(/^Games on the TV and TV time/) as HTMLSelectElement;
    expect(pick.value).toBe('free');
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(pick, { target: { value: 'counts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenCalledWith({ ...nothing, counts_as_tv_time: true }));
    // Back to not counting is the same one choice.
    fireEvent.change(pick, { target: { value: 'free' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveSettings).toHaveBeenLastCalledWith({ ...nothing, counts_as_tv_time: false, set_by: 'u1' }));
  });

  it('holds an amount to its limits', async () => {
    on(true);
    render(<Games people={people} />);
    const pass = await screen.findByLabelText(/^A pass is this much right/);
    fireEvent.change(pass, { target: { value: '30' } });
    expect(screen.getByText('From 50 to 100.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says what pays', () => {
    expect(paysWords({ ...nothing, points_per_right: 1, daily_points: 0 })).toBe("The Kids' quiz pays nothing yet.");
  });
});
