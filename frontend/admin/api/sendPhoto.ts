/** Admin API: a photo onto the screens from Household (backend api/photos.py `/api/photos/send`). */

import { request, requestForm } from './http';

export interface PhotoTargets {
  rooms: { id: string; name: string; screens: number; night: boolean }[];
  screens: { id: string; name: string; kind: 'wall' | 'tablet' | 'tv'; room: string | null; online: boolean; night: boolean }[];
  /** The album "Also keep in the family album" keeps it in. */
  family_album: string;
  max_bytes: number;
  caption_max: number;
}

export interface PhotoSent {
  ok: boolean;
  kept: boolean;
  /** How many screens show it now. */
  shown: number;
  /** The screens left dark because it is night there. */
  held: string[];
}

export const sendPhotoApi = {
  photoTargets: () => request<PhotoTargets>('GET', '/api/photos/send/targets'),
  /** `target`: "everywhere", "room:<id>" or "screen:<id>". */
  sendPhoto: (photo: File, { target, caption, keep }: { target: string; caption: string; keep: boolean }) => {
    const form = new FormData();
    form.append('target', target);
    form.append('caption', caption);
    form.append('keep', keep ? 'true' : 'false');
    form.append('photo', photo, photo.name || 'photo.jpg');
    return requestForm<PhotoSent>('POST', '/api/photos/send', form);
  },
};
