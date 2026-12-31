/**
 * Wrong PINs on screens (Settings → Network & sign-in): on by default, five
 * tries then fifteen minutes; the tries are checked and the wait is a day at most.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import adminWords from '../../src/i18n/en/admin';
import { registerCatalog } from '../../src/core/i18n.js';

registerCatalog('en', adminWords);

const mocks = vi.hoisted(() => ({
  pinLockout: vi.fn(),
  savePinLockout: vi.fn(),
}));
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { PinLockoutSection } from './PinLockout';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pinLockout.mockResolvedValue({ enabled: true, tries: 5, minutes: 15 });
  mocks.savePinLockout.mockImplementation(async (value) => value);
});

describe('wrong PINs on screens', () => {
  it('shows the setting with its hint and saves a new count and wait', async () => {
    render(<PinLockoutSection />);
    const tries = await screen.findByLabelText('Wrong PINs in a row') as HTMLInputElement;
    expect(screen.getByText(/door, garage and alarm controls wait/)).toBeTruthy();
    expect(tries.value).toBe('5');
    const wait = screen.getByLabelText('Then it waits') as HTMLSelectElement;
    expect(Array.from(wait.options).map((o) => Number(o.value))).toEqual([5, 15, 30, 60, 240, 1440]);
    fireEvent.change(tries, { target: { value: '8' } });
    fireEvent.change(wait, { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.savePinLockout).toHaveBeenCalledWith({ enabled: true, tries: 8, minutes: 60 }));
    expect(await screen.findByText(/Saved/)).toBeTruthy();
  });

  it('will not save a count out of range, and can be switched off', async () => {
    render(<PinLockoutSection />);
    const tries = await screen.findByLabelText('Wrong PINs in a row');
    fireEvent.change(tries, { target: { value: '2' } });
    expect(screen.getByText('A number from 3 to 50.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Make a screen wait after too many wrong PINs' }));
    expect(screen.queryByLabelText('Wrong PINs in a row')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.savePinLockout).toHaveBeenCalledWith(expect.objectContaining({ enabled: false })));
  });
});
