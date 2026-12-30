/**
 * Household → Send a photo, beside Send a message (review, Dec 29).
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ photoTargets: vi.fn(), sendPhoto: vi.fn() }));
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { SendPhoto, sentLine } from './SendPhoto';

const TARGETS = {
  rooms: [{ id: 'kitchen', name: 'Kitchen', screens: 1, night: false }],
  screens: [
    { id: 'kitchen', name: 'Kitchen wall', kind: 'wall', room: 'kitchen', online: true, night: false },
    { id: 'bedroom', name: 'Bedroom wall', kind: 'wall', room: 'bedroom', online: true, night: true },
  ],
  family_album: 'Family',
  max_bytes: 1000,
  caption_max: 140,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.photoTargets.mockResolvedValue(TARGETS);
});

describe('Send a photo', () => {
  it('sends a photo to a room with a caption, and says where it went and where it waits', async () => {
    mocks.sendPhoto.mockResolvedValue({ ok: true, kept: false, shown: 2, held: ['Bedroom wall'] });
    render(<SendPhoto />);
    expect(screen.getByRole('heading', { name: 'Send a photo' })).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    const photo = new File(['x'], 'snow.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [photo] } });
    await waitFor(() => expect((screen.getByLabelText('Send to') as HTMLSelectElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText('Send to'), { target: { value: 'room:kitchen' } });
    fireEvent.change(screen.getByLabelText('Caption (optional)'), { target: { value: ' First snow ' } });
    fireEvent.click(send);
    await waitFor(() => expect(mocks.sendPhoto).toHaveBeenCalledWith(photo, { target: 'room:kitchen', caption: 'First snow', keep: false }));
    expect(await screen.findByText('On 2 screens. Not on Bedroom wall: it is night there.')).toBeTruthy();
  });

  it('refuses a photo past the limit before it is sent', async () => {
    render(<SendPhoto />);
    await waitFor(() => expect(mocks.photoTargets).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Photo'), { target: { files: [new File(['x'.repeat(2000)], 'big.jpg', { type: 'image/jpeg' })] } });
    expect(await screen.findByText(/That photo is larger than/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when there is nowhere to send it', async () => {
    mocks.photoTargets.mockResolvedValue({ ...TARGETS, rooms: [], screens: [] });
    render(<SendPhoto />);
    expect(await screen.findByText(/There are no screens to send to yet/)).toBeTruthy();
  });

  it('says a kept photo was kept', () => {
    expect(sentLine({ ok: true, kept: true, shown: 1, held: [] })).toBe('On 1 screen. Kept in the album too.');
  });
});
