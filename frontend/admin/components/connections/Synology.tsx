/**
 * Settings → Connections → Synology Photos (backend pictures/synology.py): the
 * NAS's address, a DSM account and its password. Saving signs in and counts
 * the albums. The password is write-only: the form says one is stored, never
 * shows it, and saving with the field empty keeps it.
 */

import { useEffect, useState } from 'react';

import { api } from '../../api';
import { t } from '../../../src/core/i18n.js';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Field, Input } from '../ui/ad';
import { ActionRow, forget, StateChip, usePending, type ConnectionState } from './shared';

export function Synology() {
  const title = t('admin.synology.title');
  const [baseUrl, setBaseUrl] = useState('');
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [configured, setConfigured] = useState(false);
  const [verified, setVerified] = useState(false);
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget'>();

  useEffect(() => {
    Promise.resolve().then(() => api.getSynology()).then((current) => {
      setConfigured(current.configured);
      setVerified(current.verified);
      if (current.base_url) setBaseUrl(current.base_url);
      if (current.account) setAccount(current.account);
    }).catch(() => undefined);
  }, []);

  const onSave = () =>
    track('save', () =>
      run(t('admin.connections.form.testing'), async () => {
        const result = await api.saveSynology({ base_url: baseUrl, account, password: password || undefined });
        setConfigured(result.connection.configured);
        setVerified(result.ok);
        if (!result.ok) throw new Error(result.error ?? t('admin.connections.form.couldNotReach', { service: title }));
        setPassword('');
        return t('admin.synology.connected', { count: Number(result.albums ?? 0) });
      }));

  const onForget = () =>
    track('forget', () =>
      run(t('admin.connections.form.forgetting'), async () => {
        const done = await forget(title, t('admin.synology.consequence'), api.forgetSynology);
        if (!done) return t('admin.connections.form.nothingChanged');
        setConfigured(false);
        setVerified(false);
        setPassword('');
        return t('admin.connections.form.forgotten', { service: title });
      }));

  const state: ConnectionState = configured ? (verified ? 'connected' : 'configured') : 'unconfigured';
  return (
    <Section id="connection-synology" title={title} hint={t('admin.synology.hint')} actions={<StateChip state={state} detail={null} />}>
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')}>
          <Input mono value={baseUrl} placeholder={t('admin.synology.placeholder')} autoComplete="off" onChange={(event) => setBaseUrl(event.target.value)} />
        </Field>
        <Field label={t('admin.synology.account')}>
          <Input value={account} autoComplete="off" spellCheck={false} onChange={(event) => setAccount(event.target.value)} />
        </Field>
        <Field label={t('admin.connections.form.password')} hint={configured ? t('admin.synology.passwordStored') : t('admin.synology.passwordHint')}>
          <Input type="password" value={password} autoComplete="new-password" placeholder={configured ? '••••••••' : ''} onChange={(event) => setPassword(event.target.value)} />
        </Field>
      </div>
      <ActionRow>
        <Button variant="primary" disabled={!baseUrl || !account || (!configured && !password) || pending !== null} onClick={onSave} state={pending === 'save' ? 'loading' : 'idle'}>
          {pending === 'save' ? t('admin.connections.form.testing') : t('admin.connections.form.save')}
        </Button>
        {configured ? (
          <Button variant="danger" onClick={onForget} disabled={pending !== null} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}
