/** Synology Photos: the NAS's address, a DSM account and a password that is never shown again. */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';

registerCatalog('en', adminWords);

const mocks = vi.hoisted(() => ({ getSynology: vi.fn(), saveSynology: vi.fn(), forgetSynology: vi.fn() }));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { Synology } from './Synology';

const STORED = { configured: true, base_url: 'http://nas.test:5000', account: 'frame', verified: true, has_password: true };

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.getSynology.mockResolvedValue({ configured: false, base_url: '', account: '', verified: false, has_password: false });
});

describe('Synology Photos', () => {
  it('signs in, says how many albums, and clears the password field', async () => {
    mocks.saveSynology.mockResolvedValue({ ok: true, albums: 2, connection: STORED });
    render(<Synology />);
    fireEvent.change(await screen.findByLabelText(/^Address/), { target: { value: 'http://nas.test:5000' } });
    fireEvent.change(screen.getByLabelText(/^DSM account/), { target: { value: 'frame' } });
    const password = screen.getByLabelText(/^Password/) as HTMLInputElement;
    expect(password.type).toBe('password');
    fireEvent.change(password, { target: { value: 'correct horse' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Connected. 2 albums in Synology Photos.')).toBeTruthy();
    expect(mocks.saveSynology).toHaveBeenCalledWith({ base_url: 'http://nas.test:5000', account: 'frame', password: 'correct horse' });
    expect(password.value).toBe('');
  });

  it('keeps the stored password when saved with the field empty, and says why a sign-in failed', async () => {
    mocks.getSynology.mockResolvedValue(STORED);
    mocks.saveSynology.mockResolvedValue({ ok: false, error: 'Synology refused the account name or password.', connection: { ...STORED, verified: false } });
    render(<Synology />);
    await waitFor(() => expect((screen.getByLabelText(/^DSM account/) as HTMLInputElement).value).toBe('frame'));
    expect(screen.getByText('A password is stored. Type a new one to replace it.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/refused the account name or password/)).toBeTruthy();
    expect(mocks.saveSynology).toHaveBeenCalledWith({ base_url: 'http://nas.test:5000', account: 'frame', password: undefined });
  });
});
