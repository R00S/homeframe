/**
 * Pictures → An album from a link: an iCloud shared album (its public link), a
 * list of picture links, a folder in a Nextcloud already connected for
 * calendars (backend pictures/remote.py, #239), or a Synology Photos album or
 * space once Synology Photos is connected (pictures/synology.py). Homeframe
 * downloads each picture once and keeps it.
 */

import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { SynologyAlbum } from '../../api/connections';
import type { DavAccountInfo } from '../../api/standalone';
import { tvHub } from '../../tvhub';
import { t } from '../../../src/core/i18n.js';
import { useAction, StatusLine } from '../action';
import { HelpLink } from '../help/HelpSheet';
import { Section } from '../Shell';
import { Button, Check, Field, Input, Segmented, Select, Textarea } from '../ui/ad';

type Kind = 'icloud' | 'links' | 'nextcloud' | 'synology';

/** A Synology album's `source`: an album, or a whole space (backend synology.parse_source). */
const WHOLE_SPACES = ['personal', 'shared'] as const;

export function LinkedAlbum({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<Kind>('icloud');
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [clouds, setClouds] = useState<DavAccountInfo[]>([]);
  const [account, setAccount] = useState('');
  const [subfolders, setSubfolders] = useState(false);
  const [synology, setSynology] = useState(false);
  const [synologyAlbums, setSynologyAlbums] = useState<SynologyAlbum[] | null>(null);
  const [synologyError, setSynologyError] = useState('');
  const { status, run } = useAction();
  useEffect(() => {
    let live = true;
    api.standalone().then((state) => {
      if (!live) return;
      const found = (state.dav_accounts ?? []).filter((item) => item.provider === 'nextcloud');
      setClouds(found);
      setAccount((current) => current || found[0]?.id || '');
    }).catch(() => undefined);
    // Offered only once a NAS is connected (Settings → Connections → Synology Photos).
    Promise.resolve().then(() => api.getSynology())
      .then((state) => { if (live) setSynology(state.configured); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  // The NAS's albums are asked for only once someone picks Synology Photos.
  useEffect(() => {
    if (kind !== 'synology' || synologyAlbums !== null) return;
    let live = true;
    Promise.resolve().then(() => api.synologyAlbums()).then((found) => {
      if (!live) return;
      setSynologyAlbums(found.albums);
      setSynologyError(found.error);
    }).catch(() => { if (live) setSynologyAlbums([]); });
    return () => { live = false; };
  }, [kind, synologyAlbums]);
  const steps = {
    icloud: 'admin.solo.photos.icloud.howTo',
    links: 'admin.solo.photos.links.steps',
    nextcloud: 'admin.solo.photos.nextcloud.steps',
    synology: 'admin.solo.photos.synology.steps',
  }[kind];
  const pickSynology = (value: string) => {
    setSource(value);
    // An album's own name, unless one was typed already.
    const album = synologyAlbums?.find((item) => `album:${item.id}` === value);
    const spaceName = value === 'personal' ? t('admin.solo.photos.synology.personal')
      : value === 'shared' ? t('admin.solo.photos.synology.shared') : '';
    if (!name.trim()) setName(album?.name ?? spaceName);
  };
  const create = () => run(t('admin.solo.saving'), async () => {
    const sent = kind === 'nextcloud' ? `${account}:${source.trim()}${subfolders ? '\nsubfolders' : ''}` : source;
    await tvHub.createAlbum({ name: name.trim(), kind, source: sent });
    setName('');
    setSource('');
    onDone();
    return t('admin.solo.photos.added', { name: name.trim() });
  });
  return (
    <Section
      id="picture-albums-link"
      title={t('admin.solo.photos.title')}
      hint={<>{t('admin.solo.photos.hint')} <HelpLink article="without-home-assistant">{t('admin.solo.howItWorks')}</HelpLink></>}
    >
      <Field as="div" label={t('admin.solo.photos.from')}>
        <Segmented
          label={t('admin.solo.photos.from')}
          value={kind}
          onChange={(next) => setKind(next)}
          options={[
            { value: 'icloud', label: t('admin.solo.photos.kind.icloud') },
            { value: 'links', label: t('admin.solo.photos.kind.links') },
            ...(clouds.length ? [{ value: 'nextcloud' as const, label: t('admin.solo.photos.kind.nextcloud') }] : []),
            ...(synology ? [{ value: 'synology' as const, label: t('admin.solo.photos.kind.synology') }] : []),
          ]}
        />
      </Field>
      <p className="hda-hint m-0">
        {t(steps)}{' '}
        {kind === 'nextcloud' ? <HelpLink article="nextcloud-photos">{t('admin.solo.howItWorks')}</HelpLink> : null}
        {kind === 'synology' ? <HelpLink article="synology-photos">{t('admin.solo.howItWorks')}</HelpLink> : null}
      </p>
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.solo.photos.name')}>
          <Input value={name} maxLength={128} onChange={(event) => setName(event.target.value)} />
        </Field>
        {kind === 'synology' ? (
          <Field label={t('admin.solo.photos.synology.pick')} error={synologyError || undefined}>
            <Select value={source} disabled={synologyAlbums === null} onChange={(event) => pickSynology(event.target.value)}>
              <option value="">{synologyAlbums === null ? t('admin.solo.photos.synology.loading') : t('admin.solo.photos.synology.choose')}</option>
              {(synologyAlbums ?? []).map((item) => (
                <option key={item.id} value={`album:${item.id}`}>{t('admin.solo.photos.synology.album', { name: item.name, count: item.count })}</option>
              ))}
              {WHOLE_SPACES.map((space) => (
                <option key={space} value={space}>
                  {space === 'personal' ? t('admin.solo.photos.synology.personalEvery') : t('admin.solo.photos.synology.sharedEvery')}
                </option>
              ))}
            </Select>
          </Field>
        ) : kind === 'nextcloud' ? (
          <>
            {clouds.length > 1 ? (
              <Field label={t('admin.solo.photos.nextcloud.account')}>
                <Select value={account} onChange={(event) => setAccount(event.target.value)}>
                  {clouds.map((item) => <option key={item.id} value={item.id}>{item.label || item.username}</option>)}
                </Select>
              </Field>
            ) : null}
            <Field label={t('admin.solo.photos.nextcloud.folder')} hint={t('admin.solo.photos.nextcloud.folderHint')}>
              <Input value={source} maxLength={300} autoComplete="off" spellCheck={false}
                onChange={(event) => setSource(event.target.value)} />
            </Field>
            <Check label={t('admin.solo.photos.nextcloud.subfolders')} checked={subfolders}
              onChange={(event) => setSubfolders(event.target.checked)} />
          </>
        ) : kind === 'icloud' ? (
          <Field label={t('admin.solo.photos.icloud.link')}>
            <Input mono value={source} autoComplete="off" spellCheck={false}
              placeholder={t('admin.solo.cal.paste')} onChange={(event) => setSource(event.target.value)} />
          </Field>
        ) : (
          <Field label={t('admin.solo.photos.links.list')}>
            <Textarea mono rows={4} value={source} spellCheck={false} onChange={(event) => setSource(event.target.value)} />
          </Field>
        )}
      </div>
      {kind === 'icloud' ? <p className="hda-hint m-0">{t('admin.solo.photos.icloud.caveat')}</p> : null}
      <div className="hda-actions">
        <Button variant="primary" disabled={!name.trim() || !source.trim() || (kind === 'nextcloud' && !account)} onClick={create}>{t('admin.solo.photos.add')}</Button>
      </div>
      <StatusLine status={status} />
    </Section>
  );
}
