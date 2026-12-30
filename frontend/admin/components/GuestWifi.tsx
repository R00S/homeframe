/**
 * Settings → On its own → **The guests' Wi-Fi** (#142, #351; backend
 * moments/wifi.py, docs/help/guest-wifi.md): the guest network's name, its
 * password (kept in the encrypted secret store and never sent back, so the
 * field is empty and says so) or the Home Assistant entity that holds a
 * rotating one, the screens that show it besides every Guest screen, and who
 * sees the password in words. Saving a network turns the Guest Wi-Fi feature
 * on; forgetting it turns it off.
 */

import { useState } from 'react';

import { api } from '../api';
import type { MomentsOverview, WifiSecurity, WifiWords } from '../api';
import { t } from '../../src/core/i18n.js';
import { useAction } from './action';
import { EntityPicker } from './EntityPicker';
import { Section } from './Shell';
import { Button, Check, Field, FieldGroup, Input, Note, Select, Status } from './ui/ad';

/** What a rotating password can be read from (backend moments/wifi.py SOURCE_DOMAINS). */
const SOURCE_DOMAINS = ['sensor', 'input_text', 'text'];

export function GuestWifi({ overview, onSaved }: { overview: MomentsOverview; onSaved: (body: MomentsOverview) => void }) {
  const kept = overview.wifi;
  const [ssid, setSsid] = useState(kept?.ssid ?? '');
  const [password, setPassword] = useState('');
  const [security, setSecurity] = useState<WifiSecurity>(kept?.security ?? 'WPA');
  const [fromHouse, setFromHouse] = useState(Boolean(kept?.source_entity));
  const [entity, setEntity] = useState(kept?.source_entity ?? '');
  const [screens, setScreens] = useState<string[]>(kept?.screens ?? []);
  const [words, setWords] = useState<WifiWords>(kept?.words ?? 'household');
  const [tvs, setTvs] = useState<string[]>(kept?.tvs ?? []);
  const [hidden, setHidden] = useState(Boolean(kept?.hidden));
  const [guestNetwork, setGuestNetwork] = useState(false);
  const { status, run, busy } = useAction();
  // A new name is asked again: is it the guest network? (never the main one).
  const renamed = ssid.trim() !== (kept?.ssid ?? '');
  const toggle = (id: string, on: boolean) => (now: string[]) =>
    (on ? [...now.filter((s) => s !== id), id] : now.filter((s) => s !== id));
  const toggleScreen = (id: string, on: boolean) => setScreens(toggle(id, on));
  const toggleTv = (id: string, on: boolean) => setTvs(toggle(id, on));
  const allTvs = overview.tvs ?? [];

  const saveIt = (forget = false) => {
    void run(t('admin.moments.saving'), async () => {
      const open = security === 'nopass';
      const body = forget
        ? { ssid: '' }
        : {
          ssid: ssid.trim(), security, screens, tvs, words, hidden, guest_network: guestNetwork,
          source_entity: !open && fromHouse ? entity : '',
          ...(open ? { password: '' } : password ? { password } : {}),
        };
      const saved = await api.saveWifi(body);
      setPassword('');
      setGuestNetwork(false);
      if (forget) {
        setSsid('');
        setScreens([]);
        setTvs([]);
        setHidden(false);
        setEntity('');
        setFromHouse(false);
      }
      onSaved(saved);
      return forget ? t('admin.moments.wifi.forgotten') : t('admin.moments.wifi.saved');
    });
  };

  return (
    <Section id="guest-wifi" title={t('admin.moments.wifi.title')} hint={t('admin.moments.wifi.hint')}>
      <Note>{t('admin.moments.wifi.notMain')}</Note>
      <Field label={t('admin.moments.wifi.ssid')} htmlFor="guest-wifi-ssid" hint={t('admin.moments.wifi.ssidHint')}>
        <Input id="guest-wifi-ssid" maxLength={32} value={ssid} onChange={(event) => setSsid(event.target.value)} />
      </Field>
      <Check label={t('admin.moments.wifi.hidden')} checked={hidden}
        onChange={(event) => setHidden(event.target.checked)} />
      <Field label={t('admin.moments.wifi.security')} htmlFor="guest-wifi-security" hint={t('admin.moments.wifi.securityHint')}>
        <Select id="guest-wifi-security" value={security} onChange={(event) => setSecurity(event.target.value as WifiSecurity)}>
          <option value="WPA">{t('admin.moments.wifi.wpa')}</option>
          <option value="WEP">{t('admin.moments.wifi.wep')}</option>
          <option value="nopass">{t('admin.moments.wifi.open')}</option>
        </Select>
      </Field>
      {security !== 'nopass' ? (
        <>
          <Field label={t('admin.moments.wifi.password')} htmlFor="guest-wifi-password"
            hint={kept?.has_password ? t('admin.moments.wifi.passwordKept') : undefined}>
            <Input id="guest-wifi-password" type="password" autoComplete="new-password" maxLength={63}
              value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Check label={t('admin.moments.wifi.fromHouse')} checked={fromHouse}
            onChange={(event) => setFromHouse(event.target.checked)} />
          {fromHouse ? (
            <>
              <EntityPicker label={t('admin.moments.wifi.entity')} value={entity || null}
                domains={SOURCE_DOMAINS} allowClear onChange={(next) => setEntity(next ?? '')} />
              <Note>{t('admin.moments.wifi.entityHint')}</Note>
            </>
          ) : null}
        </>
      ) : null}

      <FieldGroup legend={t('admin.moments.wifi.where')} hint={t('admin.moments.wifi.whereHint')}>
        {overview.screens.length === 0 ? <Note>{t('admin.moments.wifi.noScreens')}</Note> : null}
        {overview.screens.map((screen) => (
          <Check key={screen.id} label={screen.name || screen.id} checked={screens.includes(screen.id)}
            onChange={(event) => toggleScreen(screen.id, event.target.checked)} />
        ))}
      </FieldGroup>
      {allTvs.length ? (
        <FieldGroup legend={t('admin.moments.wifi.tvs')} hint={t('admin.moments.wifi.tvsHint')}>
          {allTvs.map((tv) => (
            <Check key={tv.id} label={tv.name || tv.id} checked={tvs.includes(tv.id)}
              onChange={(event) => toggleTv(tv.id, event.target.checked)} />
          ))}
        </FieldGroup>
      ) : null}

      <Field label={t('admin.moments.wifi.words')} htmlFor="guest-wifi-words" hint={t('admin.moments.wifi.wordsHint')}>
        <Select id="guest-wifi-words" value={words} onChange={(event) => setWords(event.target.value as WifiWords)}>
          <option value="household">{t('admin.moments.wifi.words.household')}</option>
          <option value="everyone">{t('admin.moments.wifi.words.everyone')}</option>
        </Select>
      </Field>

      {renamed && ssid.trim() ? (
        <Check label={t('admin.moments.wifi.guestNetwork')} checked={guestNetwork}
          onChange={(event) => setGuestNetwork(event.target.checked)} />
      ) : null}
      <div className="hda-row">
        <Button variant="primary" onClick={() => saveIt(false)}
          disabled={busy || !ssid.trim() || (renamed && !guestNetwork)}>{t('admin.moments.wifi.save')}</Button>
        {kept ? <Button onClick={() => saveIt(true)} disabled={busy}>{t('admin.moments.wifi.forget')}</Button> : null}
        {status ? <Status status={status} className="hda-grow" /> : null}
      </div>
    </Section>
  );
}
