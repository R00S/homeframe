/**
 * Countdowns: a yearly one can be somebody's birthday (#355), picked from the
 * household's people when it is added or later on its row, so Household
 * trivia can ask about it. A one-off countdown asks nobody. Dates are said in
 * words, not as 2027-01-20 or 01-09 (#393).
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import type { CountdownItem, StandaloneState } from '../../api/standalone';

registerCatalog('en', adminWords);

const mocks = vi.hoisted(() => ({
  standalone: vi.fn(),
  listPeople: vi.fn(),
  addCountdown: vi.fn(),
  changeCountdown: vi.fn(),
  features: vi.fn(async () => ({ features: [], groups: [] })),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { Countdowns } from './Countdowns';

const birthday: CountdownItem = {
  id: 'c1', title: "Mia's birthday", date: '2016-04-12', yearly: true, show_days: 30, emoji: '', person: '',
};
const trip: CountdownItem = { ...birthday, id: 'c2', title: 'Beach trip', date: '2027-07-01', yearly: false };

function state(countdowns: CountdownItem[]): StandaloneState {
  return { countdowns } as unknown as StandaloneState;
}

afterEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
});

describe('Countdowns: whose birthday', () => {
  it('ties a yearly countdown to a person on its row, and leaves a one-off alone', async () => {
    mocks.standalone.mockResolvedValue(state([birthday, trip]));
    mocks.listPeople.mockResolvedValue({ people: [{ id: 'p_mia', name: 'Mia' }, { id: 'p_sam', name: 'Sam' }] });
    mocks.changeCountdown.mockImplementation(async (_id: string, body: CountdownItem) =>
      state([{ ...birthday, ...body }, trip]));
    render(<Countdowns />);
    const whose = await screen.findByLabelText("Whose birthday Mia's birthday is") as HTMLSelectElement;
    expect(screen.queryByLabelText('Whose birthday Beach trip is')).toBeNull();
    fireEvent.change(whose, { target: { value: 'p_mia' } });
    await waitFor(() => expect(mocks.changeCountdown).toHaveBeenCalledWith('c1', expect.objectContaining({
      title: "Mia's birthday", yearly: true, person: 'p_mia',
    })));
    expect(await screen.findByText("Mia's birthday saved.")).toBeTruthy();
  });

  it('asks whose birthday only once Every year is ticked, and sends it with the new countdown', async () => {
    mocks.standalone.mockResolvedValue(state([]));
    mocks.listPeople.mockResolvedValue({ people: [{ id: 'p_sam', name: 'Sam' }] });
    mocks.addCountdown.mockImplementation(async (body: CountdownItem) => state([{ ...body, id: 'c9' }]));
    render(<Countdowns />);
    fireEvent.change(await screen.findByLabelText('What'), { target: { value: "Sam's birthday" } });
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2019-09-03' } });
    expect(screen.queryByLabelText('Whose birthday')).toBeNull();
    fireEvent.click(screen.getByLabelText('Every year (a birthday or anniversary)'));
    fireEvent.change(await screen.findByLabelText('Whose birthday'), { target: { value: 'p_sam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add countdown' }));
    await waitFor(() => expect(mocks.addCountdown).toHaveBeenCalledWith(expect.objectContaining({
      title: "Sam's birthday", yearly: true, person: 'p_sam',
    })));
  });
});

describe('Countdowns: dates', () => {
  it('says each date in words', async () => {
    mocks.standalone.mockResolvedValue(state([
      { ...trip, id: 'a', title: 'Trip', date: '2027-01-20' },
      { ...birthday, id: 'b', title: 'Birthday', date: '2027-01-09' },
    ]));
    mocks.listPeople.mockResolvedValue({ people: [] });
    render(<Countdowns />);
    expect(await screen.findByText('January 20, 2027')).toBeTruthy();
    expect(screen.getByText('every year on January 9')).toBeTruthy();
    expect(screen.queryByText(/2027-01-20|01-09/)).toBeNull();
  });
});
