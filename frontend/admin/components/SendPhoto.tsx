/**
 * Household → **Send a photo**, beside Send a message (outside review, Dec
 * 29): one photo onto every screen, a room's screens or one screen, with a
 * caption, the same send as a phone's (backend pictures/send.py, the
 * runtime's pages/window-photo.js). A screen in its night stays dark unless
 * it was picked on its own; the answer says which.
 */

import { useEffect, useRef, useState } from 'react';

import { api } from '../api';
import type { PhotoSent, PhotoTargets } from '../api/sendPhoto';
import { isolate } from '../../src/core/format.js';
import { formatList, t } from '../../src/core/i18n.js';
import { useAction } from './action';
import { Section } from './Shell';
import { Button, Check, Field, Input, Select, Status } from './ui/ad';

/** "On 3 screens", and the screens it waits for: the phone's words, in the admin's catalog. */
export function sentLine(result: PhotoSent): string {
  const head = result.shown > 0 ? t('admin.sendPhoto.on', { count: result.shown }) : t('admin.sendPhoto.none');
  const held = (result.held ?? []).filter(Boolean).map((name) => isolate(name));
  const line = held.length ? t('admin.sendPhoto.held', { head, names: formatList(held) }) : head;
  return result.kept ? t('admin.sendPhoto.kept', { line }) : line;
}

export function SendPhoto() {
  const [targets, setTargets] = useState<PhotoTargets | null | undefined>(undefined);
  const [file, setFile] = useState<File | null>(null);
  const [to, setTo] = useState('everywhere');
  const [caption, setCaption] = useState('');
  const [keep, setKeep] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const { status, run, busy } = useAction();

  useEffect(() => {
    Promise.resolve().then(() => api.photoTargets()).then(setTargets, () => setTargets(null));
  }, []);

  const tooLarge = Boolean(file && targets && file.size > targets.max_bytes);
  const send = () => {
    if (!file) return;
    void run(t('admin.sendPhoto.sending'), async () => {
      const result = await api.sendPhoto(file, { target: to, caption: caption.trim(), keep });
      setFile(null);
      setCaption('');
      if (input.current) input.current.value = '';
      return sentLine(result);
    });
  };

  const noScreens = targets !== undefined && (targets === null || targets.screens.length === 0);
  return (
    <Section id="send-photo" title={t('admin.sendPhoto.title')} hint={t('admin.sendPhoto.hint')}>
      {noScreens ? (
        <p className="hda-empty m-0" data-nothing-to-do="">{targets === null ? t('admin.sendPhoto.unreachable') : t('admin.sendPhoto.noScreens')}</p>
      ) : (
        <>
          <Field label={t('admin.sendPhoto.photo')} htmlFor="send-photo-file" error={tooLarge ? t('admin.sendPhoto.tooLarge', { mb: Math.round((targets?.max_bytes ?? 0) / (1024 * 1024)) }) : undefined}>
            <input
              id="send-photo-file"
              ref={input}
              type="file"
              accept="image/*"
              className="hda-input"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </Field>
          <Field label={t('admin.sendPhoto.to')} htmlFor="send-photo-to">
            <Select id="send-photo-to" value={to} onChange={(event) => setTo(event.target.value)} disabled={!targets}>
              <option value="everywhere">{t('admin.sendPhoto.everywhere')}</option>
              {targets?.rooms.length ? (
                <optgroup label={t('admin.sendPhoto.rooms')}>
                  {targets.rooms.map((room) => <option key={room.id} value={`room:${room.id}`}>{room.name}</option>)}
                </optgroup>
              ) : null}
              {targets?.screens.length ? (
                <optgroup label={t('admin.sendPhoto.screens')}>
                  {targets.screens.map((screen) => <option key={screen.id} value={`screen:${screen.id}`}>{screen.name}</option>)}
                </optgroup>
              ) : null}
            </Select>
          </Field>
          <Field label={t('admin.sendPhoto.caption')} htmlFor="send-photo-caption">
            <Input id="send-photo-caption" value={caption} maxLength={targets?.caption_max ?? 140} onChange={(event) => setCaption(event.target.value)} />
          </Field>
          <Check
            label={t('admin.sendPhoto.keep', { album: targets?.family_album ?? '' })}
            checked={keep}
            onChange={(event) => setKeep(event.target.checked)}
          />
          <div className="hda-row">
            <Button variant="primary" disabled={!file || tooLarge || busy || !targets} onClick={send}>{t('admin.sendPhoto.send')}</Button>
          </div>
          <Status status={status} />
        </>
      )}
    </Section>
  );
}
