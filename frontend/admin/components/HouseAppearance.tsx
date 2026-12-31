/**
 * House-wide appearance — the settings that cannot sensibly differ per board.
 *
 * Distinct from `Appearance.tsx`, which edits ONE dashboard's background, night
 * mode and ambient screen. Those belong to the dashboard because a bedroom and a
 * kitchen genuinely want different answers. What is here does not: a clock format
 * is a locale preference, and letting it vary per board means the kitchen panel
 * can disagree with the office one about what time it is.
 *
 * The clock is why this exists. Every clock in the runtime formatted with an
 * empty locale — "whatever the browser thinks" — so the desk panel showed 16:32
 * while a browser on the same page showed 3:17 PM, and both were correct by that
 * rule. Nobody had chosen either.
 *
 * How screens look (the face, the accents, the night ink) moved to themes
 * (Design → Themes, components/themes/): one theme per house, room or screen
 * replaces those three settings. The house kept its look when themes arrived
 * (the server made the matching theme, with its own colors, on first start).
 */

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

import { api } from '../api';
import type { Appearance as AppearanceSettings, CalendarColour } from '../types';
import { EntityPicker } from './EntityPicker';
import { HouseCalendarGoers } from './HouseCalendarGoers';
import { horizonError, HouseTrips } from './HouseTrips';
import { Button, Check, Field, Input, Segmented, Select, Status } from './ui/ad';
import { useUnsaved } from '../hooks/useUnsavedGuard';
import { choiceFor, languageChoices } from './languages';
import { LanguageCoverage } from './LanguageCoverage';
import { NightOverview } from './NightOverview';
import { Section } from './Shell';
import { applyHouseLanguage } from '../../src/core/locale.js';
import { t } from '../../src/core/i18n.js';

export type Face = 'artifact' | 'bloom';

/** The house's language choices, with the one it has kept even when the list no longer holds it. */
function houseChoices(current: string) {
  const choices = languageChoices('screens');
  const kept = choiceFor(current, 'screens');
  return kept && !choices.some((choice) => choice.value === kept.value) ? [...choices, kept] : choices;
}

/**
 * What a chosen language means beyond its words: how much of it is translated
 * when it is partial, and that it is laid out right to left.
 */
export function LanguageHints({ tag, surface, id }: { tag: string; surface: 'screens' | 'admin'; id: string }) {
  const choice = choiceFor(tag, surface);
  if (!choice) return null;
  const partial = choice.screens < 1 || choice.admin < 1;
  return (
    <>
      {partial && (
        <span className="hda-field__hint" id={`${id}-coverage`}>{t('admin.language.coverage', { screens: choice.screens, admin: choice.admin })}</span>
      )}
      {choice.dir === 'rtl' && <span className="hda-field__hint" id={`${id}-rtl`}>{t('admin.language.rtl')}</span>}
    </>
  );
}

/** The ids of the hints LanguageHints shows for `tag`, for the select's aria-describedby. */
export function languageHintIds(tag: string, surface: 'screens' | 'admin', id: string): string {
  const choice = choiceFor(tag, surface);
  if (!choice) return '';
  return [
    choice.screens < 1 || choice.admin < 1 ? `${id}-coverage` : '',
    choice.dir === 'rtl' ? `${id}-rtl` : '',
  ].filter(Boolean).join(' ');
}

/**
 * Put the house's face on this document. The runtime does the same from
 * `hello.appearance` (`applyHousePalette`); here it is so the admin — which
 * imports runtime.css and renders real tiles in the builder — is the same
 * product as the wall. The artifact is the stylesheet's resting state, so it
 * is the absence of the attribute.
 */
export function wearFace(face: string | undefined, doc: Document = document): void {
  if (face === 'bloom') doc.documentElement.dataset.face = 'bloom';
  else delete doc.documentElement.dataset.face;
}

/** WCAG 2.x contrast between two sRGB hex colors; 1 when either is unreadable as a color. */
export function contrastRatio(a: string, b: string): number {
  const parse = (hex: string): [number, number, number] | null => {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
    if (!match) return null;
    let value = match[1] ?? '';
    if (value.length === 3) value = value.split('').map((c) => c + c).join('');
    return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as [number, number, number];
  };
  const luminance = (rgb: [number, number, number]) => {
    const lin = (chan: number) => {
      const c = chan / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const [r, g, b] = rgb;
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const fg = parse(a);
  const bg = parse(b);
  if (!fg || !bg) return 1;
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The house-wide settings, one form with one save, shown a part at a time
 * (#358): Design → Look (contrast, calendar words, trips), Settings →
 * Language and units (the clock, the language, the units) and Design → Night.
 */
export type AppearancePart = 'look' | 'language' | 'night';

/** Each part's own Save (#368): what it saves, in its own words. */
const SAVE_WORDS: Record<AppearancePart, string> = {
  look: 'admin.appearance.save.look',
  language: 'admin.language.save',
  night: 'admin.appearance.save.night',
};

export function HouseAppearance({ part }: { part: AppearancePart }) {
  const [saved, setSaved] = useState<AppearanceSettings | null>(null);
  const [settings, setSettings] = useState<AppearanceSettings | null>(null);
  // The words as typed: the list is derived on each change, so a trailing comma
  // being typed is not swallowed.
  const [calendarText, setCalendarText] = useState('');
  const [status, setStatus] = useState<{ tone: 'ok' | 'error' | 'busy'; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getAppearance()
      .then((body) => {
        setSaved(body);
        setSettings(body);
        setCalendarText((body.calendar_hide ?? []).join(', '));
      })
      .catch((cause: Error) => setStatus({ tone: 'error', message: cause?.message ?? t('admin.appearance.loadFailed') }));
  }, []);

  const dirty = settings !== null && saved !== null && JSON.stringify(settings) !== JSON.stringify(saved);
  // A tab, the menu or Back with a change not saved asks first: Design → Look dropped a °C change silently (#356).
  useUnsaved(dirty, t(`admin.appearance.unsaved.${part}`));

  if (!settings) {
    return status ? <Status status={status} /> : <p className="hda-empty">{t('admin.appearance.loading')}</p>;
  }

  const patch = (change: Partial<AppearanceSettings>) => {
    setSettings({ ...settings, ...change });
  };

  const save = async () => {
    setSaving(true);
    setStatus({ tone: 'busy', message: t('admin.appearance.saving') });
    try {
      // The reply is the record plus a count; only the record is state.
      const { panels_reloaded, ...next } = await api.saveAppearance(settings);
      setSaved(next);
      setSettings(next);
      // The admin wears the face too — the builder's canvas must show the face
      // the wall has — and it should turn the moment the house does, not on the
      // next full load.
      wearFace(next.face);
      // And speaks its language: the admin's own dates and spelling follow.
      await applyHouseLanguage(next);
      // The count, not just "saved". A change that reached no panel is something
      // the user needs told, rather than left to discover at a wall.
      setStatus({ tone: 'ok', message: t('admin.appearance.saved', { count: panels_reloaded ?? 0 }) });
    } catch (cause) {
      setStatus({ tone: 'error', message: (cause as Error)?.message ?? t('admin.appearance.saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {part === 'look' ? (<>
      <p className="hda-field__hint">
        How screens look, their colors, type and night face, is their theme. Choose one under{' '}
        <a href="#/design/themes">Themes</a>.
      </p>

      <Section
        id="contrast"
        title={t('admin.appearance.contrastTitle')}
      >
        <Check
          label={t('admin.appearance.contrastAuto')}
          checked={settings.auto_high_contrast ?? true}
          onChange={(event) => patch({ auto_high_contrast: event.target.checked })}
        />
      </Section>

      {/* One text size for the house (#358), beside each screen's own on its page. */}
      <Section id="house-text-size" title={t('admin.appearance.textSize.title')} hint={t('admin.appearance.textSize.hint')}>
        <Segmented
          label={t('admin.appearance.textSize.title')}
          value={settings.text_size ?? 'standard'}
          options={(['standard', 'large', 'larger'] as const).map((value) => ({ value, label: t(`admin.screen.textSize.${value}`) }))}
          onChange={(value) => patch({ text_size: value as 'standard' | 'large' | 'larger' })}
        />
      </Section>
      </>) : null}

      {part === 'language' ? (<>

      <Section
        id="clock"
        title={t('admin.language.clock.title')}
        hint={t('admin.language.clock.hint')}
      >
        {/* Not a `Field`: a label wrapping a group of buttons would press the
            first one whenever somebody clicked the words "Time format". */}
        <div className="hda-field">
          <span className="hda-field__label" id="hda-house-time-format">{t('admin.language.clock.format')}</span>
          <div>
            <Segmented
              label={t('admin.language.clock.format')}
              value={settings.hour12 === null ? 'locale' : settings.hour12 ? '12' : '24'}
              options={[
                { value: '12', label: t('admin.language.clock.h12') },
                { value: '24', label: t('admin.language.clock.h24') },
                { value: 'locale', label: t('admin.language.clock_auto') },
              ]}
              onChange={(value) => patch({ hour12: value === 'locale' ? null : value === '12' })}
            />
          </div>
        </div>
        <Check
          label={t('admin.language.clock.seconds')}
          checked={settings.show_seconds}
          onChange={(event) => patch({ show_seconds: event.target.checked })}
        />
        <p className="hda-field__hint">{t('admin.language.clock.secondsHint')}</p>
      </Section>

      <Section
        id="language"
        title={t('admin.language.title')}
        hint={t('admin.language.hint')}
      >
        <div className="hda-field">
          <label className="hda-field__label" htmlFor="house-language">{t('admin.language.language')}</label>
          <div>
            <Select
              id="house-language"
              aria-describedby={[languageHintIds(settings.locale ?? 'en-US', 'screens', 'house-language'), 'house-language-auto'].filter(Boolean).join(' ')}
              value={settings.locale ?? 'en-US'}
              onChange={(event) => patch({ locale: event.target.value })}
            >
              {houseChoices(settings.locale ?? 'en-US').map((choice) => (
                <option key={choice.value} value={choice.value} dir="auto">{choice.label}</option>
              ))}
              <option value="auto">{t('admin.language.auto')}</option>
            </Select>
          </div>
          <LanguageHints tag={settings.locale ?? 'en-US'} surface="screens" id="house-language" />
          <span className="hda-field__hint" id="house-language-auto">
            {t('admin.language.auto_hint')}
          </span>
        </div>
        <LanguageCoverage />
        <div className="hda-field">
          <span className="hda-field__label">{t('admin.language.temperature')}</span>
          <div>
            <Segmented
              label={t('admin.language.temperature')}
              value={settings.temperature_unit ?? 'auto'}
              options={[
                { value: 'F', label: '°F' },
                { value: 'C', label: '°C' },
                { value: 'auto', label: t('admin.language.as_language') },
              ]}
              onChange={(value) => patch({ temperature_unit: value })}
            />
          </div>
          <span className="hda-field__hint">{t('admin.language.temperature_hint')}</span>
        </div>
        <div className="hda-field">
          <span className="hda-field__label">{t('admin.language.distance')}</span>
          <div>
            <Segmented
              label={t('admin.language.distance')}
              value={settings.distance_unit ?? 'auto'}
              options={[
                { value: 'mi', label: t('admin.language.miles') },
                { value: 'km', label: t('admin.language.km') },
                { value: 'auto', label: t('admin.language.as_language') },
              ]}
              onChange={(value) => patch({ distance_unit: value })}
            />
          </div>
        </div>
      </Section>
      </>) : null}

      {/* The one home for night (#332): the house's own settings, then every
          board's and every screen's night in a line each, linked to where it
          is changed. The board editor and each screen's night form link here. */}
      {part === 'night' ? (
      <Section
        id="night"
        title={t('admin.nightHome.title')}
        hint={t('admin.nightHome.hint')}
      >
        <Check
          label={t('admin.nightHome.hideCameras')}
          checked={settings.night_hide_cameras}
          onChange={(event) => patch({ night_hide_cameras: event.target.checked })}
        />
        <p className="hda-field__hint">{t('admin.nightHome.hideCamerasHint')}</p>
        <Field
          as="div"
          label={t('admin.nightHome.sleep')}
          hint={t('admin.nightHome.sleepHint')}
        >
          <EntityPicker
            label={t('admin.nightHome.sleepPicker')}
            domains={['input_select', 'select', 'sensor', 'binary_sensor', 'input_boolean']}
            value={settings.sleep_entity ?? null}
            onChange={(id) => patch({ sleep_entity: id })}
          />
        </Field>
        <NightOverview />
      </Section>
      ) : null}

      {part === 'look' ? (<>
      <Section
        id="calendar"
        title="Calendar"
        hint="Events the house reads but nobody wants on a screen — a work-shift pattern, say. Any event whose title holds one of these words stays off every wall, phone view and TV."
      >
        <Field label="Leave out events containing" hint="Separate with commas. Capitals don’t matter.">
          <Input
            value={calendarText}
            placeholder="Such as working, on call"
            onChange={(event) => {
              setCalendarText(event.target.value);
              patch({ calendar_hide: event.target.value.split(',').map((word) => word.trim()).filter(Boolean) });
            }}
          />
        </Field>
        <CalendarColours
          rules={settings.calendar_colours ?? []}
          onChange={(calendar_colours) => patch({ calendar_colours })}
        />
      </Section>

      {/* Who a shared calendar's events are for, for the leave-by (#365). */}
      <HouseCalendarGoers settings={settings} patch={patch} />

      {/* The trip countdown: chosen beside the calendar's other house-wide rule. */}
      {saved && <HouseTrips settings={settings} saved={saved} patch={patch} />}
      </>) : null}

      {/* The one save, under the last section. */}
      <div className="hda-row gap-md border-t border-rule pt-xl">
        <Button
          variant="primary"
          state={saving ? 'loading' : 'idle'}
          disabled={!dirty || saving || Boolean(horizonError(settings.trip_horizon_days))}
          onClick={() => void save()}
        >
          {saving ? t('admin.appearance.saving') : t(SAVE_WORDS[part])}
        </Button>
        <Status status={status} />
      </div>
    </>
  );
}

/* Spaced around the wheel, so each new word starts a color of its own. */
const WORD_COLOURS = ['#2f9e6a', '#4b8bf5', '#d9822b', '#a371f7', '#e8595c', '#31c7c7', '#f778ba', '#d29922'];

/**
 * Colors by word (#398): "soccer" green, "Dad" blue. A row a word, its color
 * beside it; the boards that turn it on draw them (This room). An empty word
 * is kept while it is typed and left out of what is saved.
 */
function CalendarColours({ rules, onChange }: { rules: CalendarColour[]; onChange: (rules: CalendarColour[]) => void }) {
  const [rows, setRows] = useState<CalendarColour[]>(rules);
  // The saved list arriving (the first read) replaces what is shown.
  const saved = JSON.stringify(rules);
  useEffect(() => {
    setRows((current) => (JSON.stringify(current.filter((row) => row.word.trim())) === saved ? current : rules));
  }, [saved]);
  const put = (next: CalendarColour[]) => {
    setRows(next);
    onChange(next.map((row) => ({ ...row, word: row.word.trim() })).filter((row) => row.word));
  };
  return (
    <Field as="div" label={t('admin.appearance.calendarColours.label')} hint={t('admin.appearance.calendarColours.hint')}>
      <div className="grid gap-xs">
        {rows.map((row, index) => (
          <div key={index} className="hda-row gap-sm">
            <Input
              type="color"
              className="hda-input--color"
              aria-label={t('admin.appearance.calendarColours.colour', { word: row.word || t('admin.appearance.calendarColours.word') })}
              value={row.colour}
              onChange={(event) => put(rows.map((r, i) => (i === index ? { ...r, colour: event.target.value } : r)))}
            />
            <Input
              aria-label={t('admin.appearance.calendarColours.word')}
              value={row.word}
              maxLength={80}
              placeholder={t('admin.appearance.calendarColours.placeholder')}
              onChange={(event) => put(rows.map((r, i) => (i === index ? { ...r, word: event.target.value } : r)))}
            />
            <Button
              variant="quiet"
              icon
              aria-label={t('admin.appearance.calendarColours.remove', { word: row.word || t('admin.appearance.calendarColours.word') })}
              onClick={() => put(rows.filter((_, i) => i !== index))}
            >
              <X size={16} aria-hidden="true" />
            </Button>
          </div>
        ))}
        {rows.length < 30 ? (
          <div>
            <Button onClick={() => put([...rows, { word: '', colour: WORD_COLOURS[rows.length % WORD_COLOURS.length] ?? '#2f9e6a' }])}>
              {t('admin.appearance.calendarColours.add')}
            </Button>
          </div>
        ) : null}
      </div>
    </Field>
  );
}
