/**
 * Settings → Network & sign-in → Wrong PINs on screens (auth/pin_lockout.py):
 * after how many wrong PINs a screen's guarded controls (the door, the garage,
 * the alarm) wait, and for how long; or off. A screen already waiting is
 * unlocked from its own page (screen/ScreenNow.tsx).
 */

import { useEffect, useState } from 'react';

import { api, type PinLockout } from '../api';
import { formatDuration } from '../../src/core/format.js';
import { t } from '../../src/core/i18n.js';
import { StatusLine, useAction } from './action';
import { Section } from './Shell';
import { Button, Field, Input, Select, Switch } from './ui/ad';

/** The waits offered, in minutes: a day at most. */
const WAITS = [5, 15, 30, 60, 240, 1440];

export function PinLockoutSection() {
  const [value, setValue] = useState<PinLockout | null>(null);
  const { status, run, busy } = useAction();

  useEffect(() => { api.pinLockout().then(setValue).catch(() => undefined); }, []);
  if (!value) return null;

  const waits = WAITS.includes(value.minutes) ? WAITS : [...WAITS, value.minutes].sort((a, b) => a - b);
  const triesOk = Number.isInteger(value.tries) && value.tries >= 3 && value.tries <= 50;
  const save = () => run(t('admin.network.pinTries.saving'), async () => {
    setValue(await api.savePinLockout(value));
    return t('admin.network.pinTries.saved');
  });

  return (
    <Section id="pin-tries" title={t('admin.network.pinTries.title')} hint={t('admin.network.pinTries.hint')}>
      <div className="hda-row gap-sm items-center">
        <Switch
          checked={value.enabled}
          label={t('admin.network.pinTries.on')}
          onChange={(enabled) => setValue({ ...value, enabled })}
        />
        <span>{t('admin.network.pinTries.on')}</span>
      </div>
      {value.enabled ? (
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.network.pinTries.tries')} error={triesOk ? undefined : t('admin.network.pinTries.triesRange')}>
            <Input
              type="number"
              inputMode="numeric"
              min={3}
              max={50}
              value={Number.isNaN(value.tries) ? '' : value.tries}
              onChange={(event) => setValue({ ...value, tries: event.target.valueAsNumber })}
            />
          </Field>
          <Field label={t('admin.network.pinTries.minutes')}>
            <Select value={value.minutes} onChange={(event) => setValue({ ...value, minutes: Number(event.target.value) })}>
              {waits.map((minutes) => <option key={minutes} value={minutes}>{formatDuration(minutes * 60)}</option>)}
            </Select>
          </Field>
        </div>
      ) : null}
      <div className="hda-row gap-sm pt-2xs">
        <Button variant="primary" disabled={busy || (value.enabled && !triesOk)} onClick={() => void save()}>
          {t('admin.network.pinTries.save')}
        </Button>
      </div>
      <StatusLine status={status} />
    </Section>
  );
}
