/**
 * An album from a link (#239): a Nextcloud folder is offered once a Nextcloud
 * account is connected, and the album is made from the account picked from
 * the list and the folder typed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';

registerCatalog('en', adminWords);

const mocks = vi.hoisted(() => ({
  standalone: vi.fn(), createAlbum: vi.fn(), getSynology: vi.fn(), synologyAlbums: vi.fn(),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return {
    ...real,
    api: { ...real.api, standalone: mocks.standalone, getSynology: mocks.getSynology, synologyAlbums: mocks.synologyAlbums },
  };
});
vi.mock('../../tvhub', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../tvhub')>();
  return { ...real, tvHub: { ...real.tvHub, createAlbum: mocks.createAlbum } };
});

import { LinkedAlbum } from './LinkedAlbum';

const CLOUD = {
  id: 'nextcloud_sam', provider: 'nextcloud' as const, label: 'Nextcloud', username: 'sam',
  server: 'https://cloud.example.test', connected_at: 1, calendars: 1, error: '',
};

describe('LinkedAlbum', () => {
  beforeEach(() => {
    mocks.standalone.mockReset();
    mocks.createAlbum.mockReset().mockResolvedValue({ id: 'a1' });
    mocks.getSynology.mockReset().mockResolvedValue({ configured: false, base_url: '', account: '', verified: false, has_password: false });
    mocks.synologyAlbums.mockReset().mockResolvedValue({ albums: [], error: '' });
  });

  it('offers no Nextcloud folder without a Nextcloud account', async () => {
    mocks.standalone.mockResolvedValue({ dav_accounts: [{ ...CLOUD, provider: 'icloud' }] });
    render(<LinkedAlbum onDone={() => undefined} />);
    await waitFor(() => expect(mocks.standalone).toHaveBeenCalled());
    expect(screen.queryByRole('radio', { name: 'Nextcloud folder' })).toBeNull();
    expect(screen.queryByText('Nextcloud folder')).toBeNull();
  });

  it('makes an album from a folder of the connected Nextcloud', async () => {
    mocks.standalone.mockResolvedValue({ dav_accounts: [CLOUD] });
    const done = vi.fn();
    render(<LinkedAlbum onDone={done} />);
    fireEvent.click(await screen.findByText('Nextcloud folder'));
    fireEvent.change(screen.getByLabelText('Album name'), { target: { value: 'Frame' } });
    fireEvent.change(screen.getByLabelText(/^Folder/), { target: { value: 'Photos/Frame' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add album' }));
    await waitFor(() => expect(mocks.createAlbum).toHaveBeenCalledWith({
      name: 'Frame', kind: 'nextcloud', source: 'nextcloud_sam:Photos/Frame',
    }));
    await waitFor(() => expect(done).toHaveBeenCalled());
  });

  it('offers Synology Photos only once a NAS is connected, and asks for its albums only when picked', async () => {
    mocks.standalone.mockResolvedValue({ dav_accounts: [] });
    render(<LinkedAlbum onDone={() => undefined} />);
    await waitFor(() => expect(mocks.getSynology).toHaveBeenCalled());
    expect(screen.queryByText('Synology Photos')).toBeNull();
    expect(mocks.synologyAlbums).not.toHaveBeenCalled();
  });

  it('makes an album of a Synology Photos album, named as it is there', async () => {
    mocks.standalone.mockResolvedValue({ dav_accounts: [] });
    mocks.getSynology.mockResolvedValue({ configured: true, base_url: 'http://nas.test:5000', account: 'frame', verified: true, has_password: true });
    mocks.synologyAlbums.mockResolvedValue({ albums: [{ id: '7', name: 'Family frame', count: 3 }], error: '' });
    render(<LinkedAlbum onDone={() => undefined} />);
    fireEvent.click(await screen.findByText('Synology Photos'));
    const pick = await screen.findByLabelText(/Album or space/) as HTMLSelectElement;
    await waitFor(() => expect(pick.disabled).toBe(false));
    expect(screen.getByRole('option', { name: 'Family frame (3)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Every photo in the Shared Space' })).toBeTruthy();
    fireEvent.change(pick, { target: { value: 'album:7' } });
    expect((screen.getByLabelText('Album name') as HTMLInputElement).value).toBe('Family frame');
    fireEvent.click(screen.getByRole('button', { name: 'Add album' }));
    await waitFor(() => expect(mocks.createAlbum).toHaveBeenCalledWith({
      name: 'Family frame', kind: 'synology', source: 'album:7',
    }));
  });
});
