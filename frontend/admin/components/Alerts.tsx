/**
 * What the panels are allowed to worry about.
 *
 * The seeded set is right for this house *today*. It will be wrong the moment
 * somebody adds a sensor, which is the whole reason this screen exists — the
 * alternative is a list in the source that only I can change.
 *
 * Three things this screen tries to make obvious, because each is a way to end
 * up with an alert area nobody reads:
 *
 * **The delay is the feature.** "The garage is open" is not news. The field is
 * offered in minutes rather than seconds and sits directly beside the states,
 * because the pair is the rule — a state without a duration is a doorbell.
 *
 * **Matching a kind beats naming entities.** A rule that lists six doors goes
 * stale the day a seventh is installed, silently, because nothing appears on
 * screen to be missing. So the domain and device-class fields come first and
 * the explicit list is the escape hatch underneath.
 *
 * **What it excludes matters as much as what it matches.** This house's door
 * and window sensors are mostly a car. The exclusion field is not an advanced
 * option hidden behind a toggle; it is why the defaults are usable at all.
 *
 * The live section at the top is the honest check on all of it: it is exactly
 * what a wall is showing right now, so a rule that is too noisy is visible
 * here before anybody has to walk past a screen to find out.
 *
 * Two stacked sections (design.md § Long Document): "Live now" as rows, then
 * "Rules" as a table with the editor opening inline beneath the row it edits.
 * The table is the list — no card per rule, no card around the list.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { confirmDialog } from './ui/confirm';
import { Button, Check, Chip, Empty, EmptyState, Field, Input, Segmented, Select, Status, Table, type ChipTone, Skeleton, useReveal } from './ui/ad';
import { Section } from './Shell';
import { RowMenu } from './RowMenu';
import { EntityName, EntityPicker } from './EntityPicker';
import {
  api,
  ApiError,
  type AlertRule,
  type AlertSeverity,
  type LiveAlert,
} from '../api';
import { freeId } from '../lib/ids';
import { sentence } from '../lib/sentence';
import { clockWords } from './rules/phrases';
import { t } from '../../src/core/i18n.js';

type ScreenStatus = { tone: 'ok' | 'error' | 'busy'; message: string } | null;

const SEVERITY_ORDER: AlertSeverity[] = ['info', 'warning', 'critical'];
/** A severity in the admin's language. */
const severityWord = (severity: AlertSeverity) => t(`admin.automation.alerts.severity.${severity}`);

/** Severity as the wall's chip grammar: a square red dot for the bad state,
 *  warn for what needs somebody soon, dim for what is only worth knowing. */
const SEVERITY_TONE: Record<AlertSeverity, ChipTone> = {
  critical: 'alert',
  warning: 'warn',
  info: 'idle',
};

/**
 * Common shapes, so the usual rule is three taps rather than six fields. The
 * id is the shape's in every language (a shape already added opens, whatever
 * language added it); its name and what the walls say are the admin's.
 */
const PRESETS: { id: string; key: string; says?: boolean; rule: Partial<AlertRule> }[] = [
  { id: 'a_lock_left_unlocked', key: 'lock', says: true,
    rule: { domain: 'lock', states: ['unlocked'], delay_seconds: 300, severity: 'warning' } },
  { id: 'a_door_or_window_left_open', key: 'door', says: true,
    rule: { domain: 'binary_sensor', device_classes: ['door', 'window'], states: ['on'], delay_seconds: 600, severity: 'warning' } },
  { id: 'a_garage_left_open', key: 'garage', says: true,
    rule: { domain: 'cover', device_classes: ['garage'], states: ['open', 'opening'], delay_seconds: 600, severity: 'warning' } },
  { id: 'smoke_gas_or_water', key: 'smoke',
    rule: { domain: 'binary_sensor', device_classes: ['smoke', 'gas', 'moisture'], states: ['on'], delay_seconds: 0, severity: 'critical', text: '{name}' } },
  { id: 'a_battery_running_out', key: 'battery', says: true,
    rule: { domain: 'binary_sensor', device_classes: ['battery'], states: ['on'], delay_seconds: 3600, severity: 'info' } },
];
/**
 * A preset's name, and its wall sentence. The sentence's {name} is the
 * server's to fill, so the catalog quotes it ('{name}'): text, never a value
 * of `t`, which would isolate it on a right-to-left page.
 */
const presetName = (key: string) => t(`admin.automation.alerts.preset.${key}`);
const presetSays = (key: string) => t(`admin.automation.alerts.preset.${key}.says`);

const EMPTY: Omit<AlertRule, 'id'> = {
  name: '',
  enabled: true,
  severity: 'warning',
  entity_ids: [],
  domain: '',
  device_classes: [],
  exclude: [],
  states: [],
  delay_seconds: 0,
  text: '{name}',
  notify: false,
  notify_service: 'persistent_notification',
};

/** A comma-separated field, forgiving about spaces. */
const asList = (value: string): string[] =>
  value.split(',').map((part) => part.trim()).filter(Boolean);

/** "for 12 min" — how long a live alert has been true, in the units a person
 *  would use. Under a minute is said as such rather than as a count of seconds. */
function forHowLong(seconds: number): string {
  if (seconds < 60) return t('admin.automation.alerts.for.underMinute');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('admin.automation.alerts.for.minutes', { minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest
    ? t('admin.automation.alerts.for.hoursMinutes', { hours, minutes: rest })
    : t('admin.automation.alerts.for.hours', { hours });
}

/** The delay as the row reads it: "after 5 min" or "at once". */
function afterHowLong(seconds: number): string {
  if (!seconds) return t('admin.automation.alerts.after.now');
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? t('admin.automation.alerts.after.minutes', { minutes })
    : t('admin.automation.alerts.after.hours', { hours: Math.round(minutes / 60) });
}

/**
 * A field whose control is a group of buttons (the severity segments, the
 * entity chips). `Field` wraps its children in a `<label>`, and a label's click
 * lands on its first labelable descendant — which for a button group is the
 * first button, so clicking "Severity" would pick Info. A div, then, with the
 * same classes, and the group labeled through `aria-label` on itself.
 */
function GroupField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="hda-field">
      <span className="hda-field__label">{label}</span>
      {children}
      {hint ? <span className="hda-field__hint">{hint}</span> : null}
    </div>
  );
}

/** Minutes, because nobody thinks about a door in seconds. */
function DelayField({
  seconds,
  onChange,
}: {
  seconds: number;
  onChange: (seconds: number) => void;
}) {
  return (
    <Field
      label={t('admin.automation.alerts.delay')}
      hint={
        seconds === 0
          // Right for a smoke alarm and wrong for a door, and the difference is
          // invisible unless it is said.
          ? t('admin.automation.alerts.delay.now')
          : t('admin.automation.alerts.delay.hint')
      }
    >
      {/* Minutes, a number beside its unit; the input four digits wide. */}
      <span className="flex items-center gap-xs">
        <Input
          className="w-26 tabular-nums"
          type="number"
          min={0}
          max={1440}
          value={Math.round(seconds / 60)}
          onChange={(event) => onChange(Math.max(0, Number(event.target.value) || 0) * 60)}
        />
        <span className="text-sm text-ink-2">{t('admin.automation.alerts.minutes')}</span>
      </span>
    </Field>
  );
}

/**
 * The explicit list, as chips with a picker to add to them. The picker is
 * single-valued, so it is used as an "add" control: it never shows a selection,
 * and each pick lands in the list beside it.
 */
function EntityList({
  ids,
  onChange,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="grid gap-xs">
      {ids.length ? (
        <div className="hda-chips">
          {ids.map((id) => (
            <button
              key={id}
              type="button"
              className="hda-chip hda-chip--plain hda-chip--mono group"
              aria-label={t('admin.automation.alerts.unwatchOne', { id })}
              title={t('admin.automation.alerts.unwatch')}
              onClick={() => onChange(ids.filter((other) => other !== id))}
            >
              {id}
              <span aria-hidden="true" className="ms-0.5 text-ink-2 group-hover:text-alert">×</span>
            </button>
          ))}
        </div>
      ) : null}
      <EntityPicker
        label={t('admin.automation.alerts.addEntity')}
        value={null}
        allowClear={false}
        onChange={(id) => {
          if (id && !ids.includes(id)) onChange([...ids, id]);
        }}
      />
    </div>
  );
}

/**
 * What an alert watches, said in words (#390): each a kind of thing with the
 * states worth saying, so the usual alert is picked, never typed. Anything
 * else is "Something else", and its code words are under Advanced.
 */
type Watch = {
  key: string;
  domain: string;
  classes: string[];
  states: string[];
  picked: string[];
  delay: number;
  severity: AlertSeverity;
};
const WATCH: Watch[] = [
  { key: 'lock', domain: 'lock', classes: [], states: ['unlocked', 'jammed'], picked: ['unlocked'], delay: 300, severity: 'warning' },
  { key: 'door', domain: 'binary_sensor', classes: ['door', 'window'], states: ['on'], picked: ['on'], delay: 600, severity: 'warning' },
  { key: 'garage', domain: 'cover', classes: ['garage'], states: ['open', 'opening', 'closing'], picked: ['open', 'opening'], delay: 600, severity: 'warning' },
  { key: 'smoke', domain: 'binary_sensor', classes: ['smoke', 'gas', 'moisture', 'carbon_monoxide'], states: ['on'], picked: ['on'], delay: 0, severity: 'critical' },
  { key: 'battery', domain: 'binary_sensor', classes: ['battery'], states: ['on'], picked: ['on'], delay: 3600, severity: 'info' },
  { key: 'problem', domain: 'binary_sensor', classes: ['problem', 'tamper'], states: ['on'], picked: ['on'], delay: 60, severity: 'warning' },
  { key: 'screen', domain: 'panel', classes: [], states: ['offline'], picked: ['offline'], delay: 600, severity: 'warning' },
  { key: 'tablet', domain: 'panel_battery', classes: [], states: ['hot', 'not_charging', 'poor_health'], picked: ['hot', 'not_charging', 'poor_health'], delay: 0, severity: 'warning' },
];
/** Only the devices picked, by name. */
const EXACTLY = 'exactly';
/** Not one of the kinds: the code words, under Advanced. */
const OTHER = 'other';

/** The kind a rule reads as: its domain, and classes within the kind's. */
export function watchOf(rule: Pick<AlertRule, 'domain' | 'device_classes' | 'entity_ids'>): string {
  if (!rule.domain) return rule.entity_ids.length ? EXACTLY : OTHER;
  const found = WATCH.find((w) => w.domain === rule.domain && (w.classes.length
    ? rule.device_classes.length > 0 && rule.device_classes.every((c) => w.classes.includes(c))
    : rule.device_classes.length === 0));
  return found?.key ?? OTHER;
}
const watchWord = (key: string) => t(`admin.automation.alerts.watch.${key}`);
/** A new alert's name and wall sentence for a kind: its example's, where it has one. */
const alertName = (key: string) => (PRESETS.some((p) => p.key === key) ? presetName(key) : watchWord(key));
const watchSays = (key: string) => (PRESETS.some((p) => p.key === key && p.says) ? presetSays(key) : '{name}');

/** A new alert: the first kind, named and worded, so the usual one is picked, not typed. */
function freshAlert(): AlertRule {
  const first = WATCH[0]!;
  return {
    id: '', ...EMPTY, name: alertName(first.key), domain: first.domain, device_classes: first.classes,
    states: first.picked, delay_seconds: first.delay, severity: first.severity, text: watchSays(first.key),
  };
}
const stateWord = (key: string, state: string) => t(`admin.automation.alerts.watch.${key}.${state}`);

/** The delays offered, in seconds; another is kept as it is, and typed under Advanced. */
const DELAYS = [0, 60, 300, 600, 900, 1800, 3600, 7200];
/** Every half hour, for the hours an alert shows. */
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** A screen an alert can be ticked for: a wall, or an e-ink display. */
type Screen = { id: string; name: string };

function Editor({
  rule,
  screens,
  onSave,
  onCancel,
  onDelete,
}: {
  rule: AlertRule;
  /** The house's screens, for "only these" (null while they load). */
  screens: Screen[] | null;
  /** Resolves when the save has settled, either way; the editor stays open on failure. */
  onSave: (rule: AlertRule) => Promise<boolean>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<AlertRule>(rule);
  const [saving, setSaving] = useState(false);
  // Opened by Add or Edit: brought to where somebody is looking, the name focused (#356).
  const box = useRef<HTMLDivElement>(null);
  useReveal(box);
  // Error text is for a field somebody has emptied, not for a blank form they
  // have not reached yet — so "no states" is a hint until the field is touched.
  const [statesTouched, setStatesTouched] = useState(rule.states.length > 0);
  const patch = (fields: Partial<AlertRule>) => setDraft((current) => ({ ...current, ...fields }));

  const watch = watchOf(draft);
  const kind = WATCH.find((w) => w.key === watch);
  // Advanced starts open for a rule the words cannot say.
  const [advanced, setAdvanced] = useState(watch === OTHER && Boolean(rule.id));
  const fresh = !rule.id;
  const pickWatch = (key: string) => {
    const next = WATCH.find((w) => w.key === key);
    const before = kind ? alertName(kind.key) : '';
    const named = !draft.name.trim() || draft.name === before;
    if (!next) {
      patch(key === EXACTLY ? { domain: '', device_classes: [] } : {});
      if (key === OTHER) setAdvanced(true);
      return;
    }
    patch({
      domain: next.domain,
      device_classes: next.classes,
      states: next.picked,
      ...(named ? { name: alertName(next.key) } : {}),
      ...(fresh ? { delay_seconds: next.delay, severity: next.severity } : {}),
      ...(fresh && (draft.text === '{name}' || !draft.text || kind && draft.text === watchSays(kind.key))
        ? { text: watchSays(next.key) } : {}),
    });
    setStatesTouched(true);
  };
  const quiet = Boolean(draft.quiet_start && draft.quiet_end);
  const picked = draft.screens ?? [];
  const tickScreen = (id: string, on: boolean) =>
    patch({ screens: on ? [...picked.filter((s) => s !== id), id] : picked.filter((s) => s !== id) });
  const [showsSome, setShowsSome] = useState(picked.length > 0);
  const onlySome = showsSome;

  const noStates = draft.states.length === 0;
  const noScreens = showsSome && picked.length === 0;
  const canSave = Boolean(draft.name.trim()) && !noStates && !noScreens && !saving;

  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={box} className="hda-surface hda-surface--inset hda-surface--reveal grid gap-lg" data-alert-editor="">
      <div className="hda-fields">
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.automation.alerts.watch')}>
            <Select value={watch} onChange={(event) => pickWatch(event.target.value)} data-alert-watch="">
              {WATCH.map((w) => <option key={w.key} value={w.key}>{watchWord(w.key)}</option>)}
              <option value={EXACTLY}>{watchWord(EXACTLY)}</option>
              <option value={OTHER}>{watchWord(OTHER)}</option>
            </Select>
          </Field>
          <Field label={t('admin.automation.alerts.name')} hint={t('admin.automation.alerts.nameHint')}>
            <Input
              type="text"
              value={draft.name}
              maxLength={64}
              placeholder={t('admin.automation.alerts.name.placeholder')}
              onChange={(event) => patch({ name: event.target.value })}
            />
          </Field>
        </div>

        {kind ? (
          <GroupField label={t('admin.automation.alerts.when')}>
            <div className="hda-row gap-sm" data-alert-states="">
              {kind.states.map((state) => (
                <Check
                  key={state}
                  label={stateWord(kind.key, state)}
                  checked={draft.states.includes(state)}
                  onChange={(event) => {
                    setStatesTouched(true);
                    patch({ states: event.target.checked
                      ? [...draft.states.filter((s) => s !== state), state]
                      : draft.states.filter((s) => s !== state) });
                  }}
                />
              ))}
            </div>
            {noStates && statesTouched ? <span className="hda-field__error">{t('admin.automation.alerts.states.needed')}</span> : null}
          </GroupField>
        ) : null}

        {watch === EXACTLY ? (
          <GroupField label={t('admin.automation.alerts.exactly')} hint={t('admin.automation.alerts.exactly.only')}>
            <EntityList ids={draft.entity_ids} onChange={(entity_ids) => patch({ entity_ids })} />
          </GroupField>
        ) : null}

        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.automation.alerts.sayIt')} hint={draft.delay_seconds === 0 ? t('admin.automation.alerts.delay.now') : t('admin.automation.alerts.delay.hint')}>
            <Select
              value={String(draft.delay_seconds)}
              onChange={(event) => patch({ delay_seconds: Number(event.target.value) })}
              data-alert-delay=""
            >
              {[...new Set([...DELAYS, draft.delay_seconds])].sort((x, y) => x - y).map((seconds) => (
                <option key={seconds} value={seconds}>{afterHowLong(seconds)}</option>
              ))}
            </Select>
          </Field>
          <GroupField label={t('admin.automation.alerts.severity')} hint={t('admin.automation.alerts.severity.hint')}>
            <Segmented
              label={t('admin.automation.alerts.severity')}
              value={draft.severity}
              options={SEVERITY_ORDER.map((value) => ({ value, label: severityWord(value) }))}
              onChange={(severity) => patch({ severity })}
            />
          </GroupField>
        </div>

        {/* When and where it shows (#390): hours, and some screens only. */}
        <div className="hda-fields hda-fields--pair">
          <GroupField
            label={t('admin.automation.alerts.hours')}
            hint={quiet ? t('admin.automation.alerts.hours.hint') : undefined}
          >
            <Select
              aria-label={t('admin.automation.alerts.hours')}
              value={quiet ? 'some' : 'any'}
              data-alert-hours=""
              onChange={(event) => patch(event.target.value === 'some'
                ? { quiet_start: '06:00', quiet_end: '22:00' }
                : { quiet_start: '', quiet_end: '' })}
            >
              <option value="any">{t('admin.automation.alerts.hours.any')}</option>
              <option value="some">{t('admin.automation.alerts.hours.some')}</option>
            </Select>
            {quiet ? (
              // Shown from the end of its quiet hours until their start.
              <span className="flex flex-wrap items-center gap-xs">
                <Select
                  aria-label={t('admin.automation.alerts.hours.from')}
                  value={draft.quiet_end}
                  data-alert-from=""
                  onChange={(event) => patch({ quiet_end: event.target.value })}
                >
                  {[...new Set([...HALF_HOURS, draft.quiet_end!])].sort().map((at) => <option key={at} value={at}>{clockWords(at)}</option>)}
                </Select>
                <span className="text-sm text-ink-2">{t('admin.automation.alerts.hours.until')}</span>
                <Select
                  aria-label={t('admin.automation.alerts.hours.untilLabel')}
                  value={draft.quiet_start}
                  data-alert-until=""
                  onChange={(event) => patch({ quiet_start: event.target.value })}
                >
                  {[...new Set([...HALF_HOURS, draft.quiet_start!])].sort().map((at) => <option key={at} value={at}>{clockWords(at)}</option>)}
                </Select>
              </span>
            ) : null}
          </GroupField>
          <GroupField label={t('admin.automation.alerts.screens')} hint={t('admin.automation.alerts.screens.hint')}>
            <Select
              aria-label={t('admin.automation.alerts.screens')}
              value={onlySome ? 'some' : 'all'}
              data-alert-where=""
              onChange={(event) => {
                const some = event.target.value === 'some';
                setShowsSome(some);
                if (!some) patch({ screens: [] });
              }}
            >
              <option value="all">{t('admin.automation.alerts.screens.all')}</option>
              <option value="some">{t('admin.automation.alerts.screens.some')}</option>
            </Select>
            {onlySome ? (
              screens === null ? (
                <span className="text-sm text-ink-2">{t('admin.automation.alerts.screens.loading')}</span>
              ) : (
                <span className="grid gap-3xs" data-alert-screens="">
                  {[...screens, ...picked.filter((id) => !screens.some((s) => s.id === id)).map((id) => ({ id, name: id }))].map((screen) => (
                    <Check
                      key={screen.id}
                      label={screen.name}
                      checked={picked.includes(screen.id)}
                      onChange={(event) => tickScreen(screen.id, event.target.checked)}
                    />
                  ))}
                  {noScreens ? <span className="hda-field__error">{t('admin.automation.alerts.screens.needed')}</span> : null}
                </span>
              )
            ) : null}
          </GroupField>
        </div>
        <p className="hda-field__hint m-0">
          {sentence('admin.automation.alerts.moreInRules', {
            rules: <a className="hda-link" href="#/automations/rules">{t('admin.automation.alerts.moreInRules.link')}</a>,
          })}
        </p>

        {/* Two panels sat dark for a week with the chip on every wall and
            nobody acting on it. The same rule — same delay, same enable —
            can also reach a phone. */}
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.automation.alerts.beyond')} as="div" hint={t('admin.automation.alerts.beyondHint')}>
            <Check
              label={t('admin.automation.alerts.notify')}
              checked={draft.notify ?? false}
              onChange={(event) => patch({ notify: event.target.checked })}
            />
          </Field>
        </div>

        <Field label={t('admin.automation.alerts.text')} hint={t('admin.automation.alerts.text.hint')}>
          <Input
            type="text"
            value={draft.text}
            maxLength={120}
            onChange={(event) => patch({ text: event.target.value })}
          />
        </Field>

        {/* The code words, for a house whose sensors the words above do not cover. */}
        <details
          className="grid gap-md"
          open={advanced}
          onToggle={(event) => setAdvanced((event.currentTarget as HTMLDetailsElement).open)}
          data-alert-advanced=""
        >
          <summary className="hda-link cursor-pointer">{t('admin.automation.alerts.advanced')}</summary>
          <div className="hda-fields mt-sm">
            <div className="hda-fields hda-fields--pair">
              <Field label={t('admin.automation.alerts.domain')} hint={t('admin.automation.alerts.domain.hint')}>
                <Input
                  type="text"
                  mono
                  value={draft.domain}
                  placeholder="lock"
                  onChange={(event) => patch({ domain: event.target.value.trim() })}
                />
              </Field>
              <Field label={t('admin.automation.alerts.classes')} hint={t('admin.automation.alerts.classes.hint')}>
                <Input
                  type="text"
                  mono
                  value={draft.device_classes.join(', ')}
                  placeholder="garage, door, window"
                  onChange={(event) => patch({ device_classes: asList(event.target.value) })}
                />
              </Field>
            </div>
            <div className="hda-fields hda-fields--pair">
              <Field
                label={t('admin.automation.alerts.states')}
                hint={noStates && !statesTouched ? t('admin.automation.alerts.states.hint') : undefined}
                // The one rule the server refuses. Saying so here beats a 422 (said
                // above instead for a kind with its states in words).
                error={noStates && statesTouched && !kind ? t('admin.automation.alerts.states.needed') : undefined}
              >
                <Input
                  type="text"
                  mono
                  value={draft.states.join(', ')}
                  placeholder="unlocked, open"
                  aria-invalid={noStates && statesTouched ? true : undefined}
                  onChange={(event) => {
                    setStatesTouched(true);
                    patch({ states: asList(event.target.value) });
                  }}
                />
              </Field>
              <DelayField seconds={draft.delay_seconds} onChange={(s) => patch({ delay_seconds: s })} />
            </div>
            {draft.notify ? (
              <Field label={t('admin.automation.alerts.notifyThrough')} hint={t('admin.automation.alerts.notifyThrough.hint')}>
                <Input
                  type="text"
                  mono
                  value={draft.notify_service ?? 'persistent_notification'}
                  placeholder="persistent_notification"
                  onChange={(event) => patch({ notify_service: event.target.value.trim() })}
                />
              </Field>
            ) : null}
            <Field
              label={t('admin.automation.alerts.exclude')}
              hint={t('admin.automation.alerts.exclude.hint')}
            >
              <Input
                type="text"
                mono
                value={draft.exclude.join(', ')}
                placeholder="car"
                onChange={(event) => patch({ exclude: asList(event.target.value) })}
              />
            </Field>
            {watch === EXACTLY ? null : (
              <GroupField label={t('admin.automation.alerts.exactly')} hint={t('admin.automation.alerts.exactly.hint')}>
                <EntityList ids={draft.entity_ids} onChange={(entity_ids) => patch({ entity_ids })} />
              </GroupField>
            )}
          </div>
        </details>
      </div>

      <div className="hda-row gap-xs">
        <Button
          variant="primary"
          disabled={!canSave}
          state={saving ? 'loading' : 'idle'}
          onClick={save}
        >
          {saving ? t('admin.automation.alerts.saving') : t('admin.automation.alerts.save')}
        </Button>
        <Button onClick={onCancel} disabled={saving}>{t('admin.automation.alerts.cancel')}</Button>
        {onDelete ? (
          <Button variant="danger" onClick={onDelete} disabled={saving} className="ms-auto">
            {t('admin.automation.alerts.delete')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The kind-match and the explicit list, as one short phrase for the row. */
/** What a rule watches, in the household's words: the domain is the code's. */
const DOMAIN_WORDS = new Set([
  'binary_sensor', 'sensor', 'cover', 'lock', 'light', 'switch', 'climate', 'alarm_control_panel', 'media_player',
  'camera', 'person', 'vacuum', 'water_heater', 'panel', 'panel_battery',
]);
export function domainWords(domain: string): string {
  return DOMAIN_WORDS.has(domain)
    ? t(`admin.automation.alerts.domain.${domain}`)
    : domain.charAt(0).toUpperCase() + domain.slice(1).replace(/_/g, ' ');
}

/**
 * What a rule says, as a screen would say it: `{name}` is the name of what
 * changed, so it reads as that (the one entity it watches, else "Its name"),
 * never as the raw placeholder.
 */
function says(rule: AlertRule): ReactNode {
  const pieces = rule.text.split('{name}');
  if (pieces.length === 1) return rule.text;
  const name = rule.entity_ids.length === 1
    ? <EntityName id={rule.entity_ids[0]!} />
    : <em className="not-italic underline decoration-dotted underline-offset-2" title={t('admin.automation.alerts.itsNameTitle')}>{t('admin.automation.alerts.itsName')}</em>;
  return pieces.flatMap((piece, index) => (index ? [<span key={index}>{name}</span>, piece] : [piece]));
}

function watches(rule: AlertRule) {
  const parts: ReactNode[] = [];
  const kind = watchOf(rule);
  if (WATCH.some((w) => w.key === kind)) {
    parts.push(<span key="domain">{watchWord(kind)}</span>);
  } else {
    if (rule.domain) parts.push(<span key="domain">{domainWords(rule.domain)}</span>);
    if (rule.device_classes.length) {
      parts.push(<span key="classes" className="hda-dim">{rule.device_classes.join(', ')}</span>);
    }
  }
  if (rule.entity_ids.length) {
    parts.push(
      <span key="ids" className="hda-dim">
        {t('admin.automation.alerts.entities', { count: rule.entity_ids.length })}
      </span>,
    );
  }
  // When and where (#390), on a line of their own, so a rule's hours and screens read from the list.
  const where: string[] = [];
  if (rule.quiet_start && rule.quiet_end) {
    where.push(t('admin.automation.alerts.hoursShort', { from: clockWords(rule.quiet_end), until: clockWords(rule.quiet_start) }));
  }
  if (rule.screens?.length) where.push(t('admin.automation.alerts.onScreens', { count: rule.screens.length }));
  const line = where.length
    ? <span key="where" className="block text-sm text-ink-2" data-alert-where-line="">{where.join(' · ')}</span>
    : null;
  if (!parts.length) return <>{<span className="hda-dim">—</span>}{line}</>;
  return [
    ...parts.flatMap((part, index) => (index ? [<span key={`sep${index}`} className="hda-dim"> · </span>, part] : [part])),
    line,
  ];
}

export function Alerts() {
  // null until the first answer: "No alert rules yet" and "Nothing is wrong"
  // are claims, never what a page says while it is still asking.
  const [rules, setRules] = useState<AlertRule[] | null>(null);
  const [live, setLive] = useState<LiveAlert[] | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState<ScreenStatus>(null);
  // The screens an alert can be ticked for: read once, when an editor first opens.
  const [screens, setScreens] = useState<Screen[] | null>(null);
  const editorOpen = adding || editing !== null;
  useEffect(() => {
    if (!editorOpen || screens !== null) return undefined;
    let live = true;
    Promise.all([
      api.listPanels().then((body) => body.panels).catch(() => []),
      api.einkDisplays().then((body) => body.displays).catch(() => []),
    ]).then(([walls, einks]) => {
      if (live) setScreens([...walls, ...einks].map((s) => ({ id: s.id, name: s.name || s.id })));
    });
    return () => { live = false; };
  }, [editorOpen, screens]);

  const load = useCallback(async () => {
    // Fetched independently on purpose. `Promise.all` would take the rules
    // list down whenever the live list failed — and the live list is the one
    // that depends on Home Assistant being reachable. Losing the ability to
    // *edit* alerts because the house is briefly unreachable is exactly
    // backwards.
    try {
      setRules((await api.listAlerts()).alerts);
    } catch (error) {
      setRules((current) => current ?? []);
      setStatus({ tone: 'error', message: error instanceof ApiError ? error.message : t('admin.automation.alerts.failed') });
    }
    try {
      setLive((await api.liveAlerts()).alerts);
      setLiveError(null);
    } catch (error) {
      // Not "nothing is wrong": that is a claim, and it could not be checked.
      setLiveError(error instanceof ApiError ? error.message : t('admin.automation.alerts.noAnswer'));
    }
  }, []);

  useEffect(() => {
    load();
    // The live list is the honest check on the rules, so it has to keep up
    // with the house rather than with the page load.
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  // Silent success: "Saved" settles and clears; an error stays until the next
  // attempt, because it is the one thing the author has to act on.
  useEffect(() => {
    if (status?.tone !== 'ok') return undefined;
    const timer = setTimeout(() => setStatus(null), 4000);
    return () => clearTimeout(timer);
  }, [status]);

  const save = async (rule: AlertRule): Promise<boolean> => {
    const { id, ...body } = rule;
    const before = rules ?? [];
    // Applied first, then persisted. A checkbox that only moves once the
    // server has answered is a checkbox that feels broken on any latency —
    // and the toggle here is the control people will use most.
    setRules((current) => {
      const list = current ?? [];
      return list.some((existing) => existing.id === id)
        ? list.map((existing) => (existing.id === id ? rule : existing))
        : [...list, rule].sort((a, b) => a.name.localeCompare(b.name));
    });
    try {
      await api.saveAlert(id, body);
      setEditing(null);
      setAdding(false);
      setStatus({ tone: 'ok', message: t('admin.automation.alerts.saved') });
      load();
      return true;
    } catch (error) {
      // Put it back. A toggle that stayed flipped after a failed save is a
      // lie about what the panels are doing.
      setRules(before);
      setStatus({ tone: 'error', message: error instanceof ApiError ? error.message : t('admin.automation.alerts.failed') });
      return false;
    }
  };

  const remove = async (rule: AlertRule) => {
    if (!(await confirmDialog({
      title: t('admin.automation.alerts.delete.title', { name: rule.name }),
      body: t('admin.automation.alerts.delete.body'),
    }))) return;
    try {
      await api.deleteAlert(rule.id);
      setEditing(null);
      setStatus({ tone: 'ok', message: t('admin.automation.alerts.deleted') });
      load();
    } catch (error) {
      setStatus({ tone: 'error', message: error instanceof ApiError ? error.message : t('admin.automation.alerts.failed') });
    }
  };

  return (
    <>
      <Section
        id="alerts-live"
        title={t('admin.automation.alerts.live')}
        hint={t('admin.automation.alerts.live.hint')}
      >
        {liveError ? (
          <Status status={{ tone: 'error', message: t('admin.automation.alerts.live.unread', { error: liveError }) }} />
        ) : live === null ? (
          <Empty nothingToDo>{t('admin.automation.alerts.liveLoading')}</Empty>
        ) : live.length === 0 ? (
          <Empty nothingToDo>{t('admin.automation.alerts.live.none')}</Empty>
        ) : (
          <div className="hda-rows" data-testid="live-alerts">
            {live.map((alert) => (
              <div key={`${alert.rule_id}:${alert.entity_id}`} className="hda-rowitem">
                <div className="hda-rowitem__lead">
                  <Chip tone={SEVERITY_TONE[alert.severity]}>{severityWord(alert.severity)}</Chip>
                  <div className="hda-grow">
                    <div className="hda-rowitem__title">{alert.text}</div>
                    <div className="hda-rowitem__meta"><EntityName id={alert.entity_id} /></div>
                  </div>
                </div>
                {/* How long it has held — a number that lines up down the column. */}
                <span className="text-sm whitespace-nowrap text-ink-2 tabular-nums">{forHowLong(alert.seconds)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        id="alerts-rules"
        title={t('admin.automation.alerts.rules')}
        hint={t('admin.automation.alerts.rules.hint')}
        actions={
          adding ? null : (
            <Button variant="primary" onClick={() => { setEditing(null); setAdding(true); }}>
              {t('admin.automation.alerts.add')}
            </Button>
          )
        }
      >
        {rules === null ? (
          <Skeleton label={t('admin.automation.alerts.loading')} />
        ) : rules.length === 0 && !adding ? (
          <EmptyState
            title={t('admin.automation.alerts.empty')}
            action={<Button variant="primary" onClick={() => { setEditing(null); setAdding(true); }}>{t('admin.automation.alerts.add')}</Button>}
          >
            {t('admin.automation.alerts.empty.body')}
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <th scope="col"><span className="hda-sr-only">{t('admin.automation.alerts.column.on')}</span></th>
                <th scope="col">{t('admin.automation.alerts.column.name')}</th>
                <th scope="col">{t('admin.automation.alerts.column.watches')}</th>
                <th scope="col">{t('admin.automation.alerts.column.severity')}</th>
                <th scope="col" className="min-[641px]:max-[1100px]:hidden">{t('admin.automation.alerts.column.says')}</th>
                <th scope="col" className="hda-num">{t('admin.automation.alerts.column.after')}</th>
                <th scope="col"><span className="hda-sr-only">{t('admin.automation.alerts.column.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => {
                const open = editing === rule.id;
                return [
                  <tr
                    key={rule.id}
                    className={[rule.enabled ? '' : 'is-off', open ? 'is-open' : ''].filter(Boolean).join(' ') || undefined}
                    data-alert-id={rule.id}
                  >
                    <td className="hda-table__toggle">
                      <Check
                        checked={rule.enabled}
                        aria-label={t('admin.automation.alerts.enabled', { name: rule.name })}
                        label={<span className="hda-sr-only">{t('admin.automation.alerts.column.on')}</span>}
                        onChange={(event) => save({ ...rule, enabled: event.target.checked })}
                      />
                    </td>
                    <td><span className="hda-table__name" dir="auto">{rule.name}</span></td>
                    {/* One line each while there is room: wrapped, a list of rules turns ragged
                        and the action buttons stop lining up. The message goes first when narrow. */}
                    <td className="min-[1101px]:whitespace-nowrap [&_.hda-id]:text-ink">{watches(rule)}</td>
                    <td><Chip tone={SEVERITY_TONE[rule.severity]}>{severityWord(rule.severity)}</Chip></td>
                    <td className="hda-dim min-[641px]:max-w-72 min-[641px]:truncate min-[641px]:max-[1100px]:hidden">{says(rule)}</td>
                    <td className="hda-num">{afterHowLong(rule.delay_seconds)}</td>
                    <td>
                      <div className="hda-table__actions">
                        <Button
                          size="tiny"
                          variant={open ? 'default' : 'quiet'}
                          aria-expanded={open}
                          onClick={() => { setAdding(false); setEditing(open ? null : rule.id); }}
                        >
                          {open ? t('admin.automation.alerts.close') : t('admin.automation.alerts.edit')}
                        </Button>
                        {/* Delete is kept apart from Edit, behind More… as on Rooms and Boards (#332). */}
                        <RowMenu name={rule.name} actions={[{ label: t('admin.automation.alerts.delete'), danger: true, onSelect: () => void remove(rule) }]} />
                      </div>
                    </td>
                  </tr>,
                  open ? (
                    <tr key={`${rule.id}-editor`} className="hda-table__drawer">
                      <td colSpan={7}>
                        <Editor
                          rule={rule}
                          screens={screens}
                          onSave={save}
                          onCancel={() => setEditing(null)}
                          onDelete={() => remove(rule)}
                        />
                      </td>
                    </tr>
                  ) : null,
                ];
              })}
            </tbody>
          </Table>
        )}

        {adding ? (
          <Editor
            rule={freshAlert()}
            screens={screens}
            onSave={(rule) => save({ ...rule, id: rule.id || freeId(rule.name, (rules ?? []).map((r) => r.id), 'alert') })}
            onCancel={() => setAdding(false)}
          />
        ) : rules === null ? null : (
          <div className="grid gap-xs">
            <span className="hda-field__label">{t('admin.automation.alerts.shapes')}</span>
            {/* Presets rather than a blank form: the usual rule is one of five
                shapes, and starting from one turns six fields into a name. */}
            <div className="hda-row">
              {PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  size="sm"
                  onClick={() => {
                    // A shape already in the list opens that rule; saving it
                    // again would reset whatever was changed in it since.
                    const { id } = preset;
                    if ((rules ?? []).some((rule) => rule.id === id)) {
                      setEditing(id);
                      return;
                    }
                    const text = preset.says ? presetSays(preset.key) : preset.rule.text;
                    void save({ ...EMPTY, ...preset.rule, text, name: presetName(preset.key), id } as AlertRule);
                  }}
                >
                  {presetName(preset.key)}
                </Button>
              ))}
            </div>
          </div>
        )}

        <Status status={status} />
      </Section>
    </>
  );
}
