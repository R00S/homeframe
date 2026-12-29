/**
 * Console time (#341), inside Screen time: each kid's console minutes a day,
 * and the consoles themselves. A console is whatever Home Assistant already
 * has for it (a PlayStation or Xbox media player, or the smart plug it is
 * plugged into), its room for the heads-up, who plays it by default (the
 * chore chart can switch who's playing), and what happens when the time is
 * up: only the heads-up unless the admin picks more. Turning off a plug
 * cuts the power mid-game, and the form says so before it is picked.
 */

import { useEffect, useState } from 'react';

import { allowanceApi, type Allowance, type AllowanceSetup, type Console } from '../../api/allowance';
import { roomsApi, type RoomInfo } from '../../api/household';
import { EntityPicker } from '../EntityPicker';
import { featureById, useFeatures } from '../features/useFeatures';
import { RowMenu } from '../RowMenu';
import { Button, Field, FIELD_FLOW, Input, Note, RowForm, Select, Table } from '../ui/ad';
import { bedtimeWords, minutesWords, RuleForm } from './ScreenTime';
import { isolate } from '../../../src/core/format.js';
import { t } from '../../../src/core/i18n.js';

const KIND = 'console';
const WATCH_DOMAINS = ['media_player', 'switch', 'sensor', 'binary_sensor', 'input_boolean'];
const OFF_DOMAINS = ['switch', 'media_player', 'remote'];
/** Where a game's name can be read (#342): a media player's title, Steam's sensor, a select. */
const GAME_DOMAINS = ['media_player', 'sensor', 'select', 'input_text'];
const NO_APPS = { blocked: [], free: [] };

type Run = (action: () => Promise<unknown>, message: string) => Promise<boolean>;
type Kid = { id: string; name: string };

/** A console's id from its name: "Xbox Series X" is "xbox-series-x", kept apart from the others. */
export function consoleId(name: string, taken: string[]): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'console';
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

function blank(): Console {
  return { id: '', name: '', entity_id: '', watts: null, room: '', player: '', action: 'none', action_entity: '', active: true };
}

function ConsoleForm({ initial, isNew, kids, rooms, onSave, onCancel }: {
  initial: Console; isNew: boolean; kids: Kid[]; rooms: RoomInfo[];
  onSave: (console: Console) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  // Where the game's name is read (#342): only with game mode and playing now on.
  const games = featureById(useFeatures(), 'game_mode')?.enabled === true;
  const [watts, setWatts] = useState(initial.watts === null ? '' : String(initial.watts));
  const sensor = draft.entity_id.startsWith('sensor.');
  const wattsValue = watts.trim() === '' ? null : Number(watts);
  const wattsOk = !sensor || wattsValue === null || (Number.isFinite(wattsValue) && wattsValue >= 0.5 && wattsValue <= 2000);
  const actionOk = draft.action === 'none' || Boolean(draft.action_entity);
  const ok = Boolean(draft.name.trim()) && Boolean(draft.entity_id) && wattsOk && actionOk;
  const setAction = (action: Console['action']) => setDraft({
    ...draft, action,
    // A plug or player picked for "turn off" is not a script, and the other way round.
    action_entity: action === 'turn_off' && OFF_DOMAINS.includes(draft.entity_id.split('.')[0] ?? '') ? draft.entity_id : '',
  });
  return (
    <RowForm reveal title={isNew ? t('admin.chores.consoles.form.new') : t('admin.chores.consoles.form', { name: isolate(initial.name) })}
      hint={t('admin.chores.consoles.form.hint')}>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.consoles.name')}>
          <Input value={draft.name} maxLength={40} placeholder={t('admin.chores.consoles.name.placeholder')}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </Field>
        <Field label={t('admin.chores.consoles.player')} hint={t('admin.chores.consoles.player.hint')}>
          <Select value={draft.player} onChange={(event) => setDraft({ ...draft, player: event.target.value })}>
            <option value="">{t('admin.chores.consoles.player.nobody')}</option>
            {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </Select>
        </Field>
        <Field label={t('admin.chores.consoles.room')} hint={t('admin.chores.consoles.room.hint')}>
          <Select value={draft.room} onChange={(event) => setDraft({ ...draft, room: event.target.value })}>
            <option value="">{t('admin.chores.consoles.room.none')}</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field as="div" label={t('admin.chores.consoles.entity')} hint={t('admin.chores.consoles.entity.hint')}>
        <EntityPicker label={t('admin.chores.consoles.entity.pick')} value={draft.entity_id || null} domains={WATCH_DOMAINS}
          onChange={(id) => setDraft({ ...draft, entity_id: id ?? '' })} />
      </Field>
      {games && (
        <Field as="div" label={t('admin.chores.consoles.game')} hint={t('admin.chores.consoles.game.hint')}>
          <EntityPicker label={t('admin.chores.consoles.game.pick')} value={draft.game_entity || null} domains={GAME_DOMAINS}
            onChange={(id) => setDraft({ ...draft, game_entity: id ?? '' })} />
        </Field>
      )}
      {sensor && (
        <Field label={t('admin.chores.consoles.watts')} hint={t('admin.chores.consoles.watts.hint')}
          error={wattsOk ? undefined : t('admin.chores.consoles.watts.bad')}>
          <Input type="number" inputMode="decimal" min={0.5} max={2000} step="any" placeholder="20" value={watts}
            onChange={(event) => setWatts(event.target.value)} />
        </Field>
      )}
      <Field label={t('admin.chores.consoles.action')} hint={t('admin.chores.consoles.action.hint')}>
        <Select value={draft.action} onChange={(event) => setAction(event.target.value as Console['action'])}>
          <option value="none">{t('admin.chores.consoles.action.none')}</option>
          <option value="turn_off">{t('admin.chores.consoles.action.turnOff')}</option>
          <option value="script">{t('admin.chores.consoles.action.script')}</option>
          <option value="limit">{t('admin.chores.consoles.action.limit')}</option>
        </Select>
      </Field>
      {draft.action === 'turn_off' && (
        <>
          <Note tone="alert">{t('admin.chores.consoles.action.warning')}</Note>
          <EntityPicker label={t('admin.chores.consoles.action.turnOffWhat')} value={draft.action_entity || null} domains={OFF_DOMAINS}
            onChange={(id) => setDraft({ ...draft, action_entity: id ?? '' })} />
        </>
      )}
      {draft.action === 'script' && (
        <Field as="div" label={t('admin.chores.consoles.action.scriptWhich')} hint={t('admin.chores.consoles.action.scriptHint')}>
          <EntityPicker label={t('admin.chores.consoles.action.scriptPick')} value={draft.action_entity || null} domains={['script']}
            onChange={(id) => setDraft({ ...draft, action_entity: id ?? '' })} />
        </Field>
      )}
      {draft.action === 'limit' && (
        <Field as="div" label={t('admin.chores.consoles.action.limitWhich')} hint={t('admin.chores.consoles.action.limitHint')}>
          <EntityPicker label={t('admin.chores.consoles.action.limitPick')} value={draft.action_entity || null} domains={['number']}
            onChange={(id) => setDraft({ ...draft, action_entity: id ?? '' })} />
        </Field>
      )}
      <div className="flex flex-wrap gap-xs">
        <Button variant="primary" disabled={!ok}
          onClick={() => onSave({ ...draft, name: draft.name.trim(), watts: sensor ? wattsValue : null,
            action_entity: draft.action === 'none' ? '' : draft.action_entity })}>
          {t('admin.chores.house.action.save')}
        </Button>
        <Button variant="quiet" onClick={onCancel}>{t('admin.chores.house.action.cancel')}</Button>
      </div>
    </RowForm>
  );
}

/** "Only the heads-up", "Turns off switch.ps5_plug", "Runs script.bedtime". */
function actionWords(console: Console): string {
  if (console.action === 'turn_off') return t('admin.chores.consoles.does.turnOff', { entity: console.action_entity });
  if (console.action === 'script') return t('admin.chores.consoles.does.script', { entity: console.action_entity });
  if (console.action === 'limit') return t('admin.chores.consoles.does.limit', { entity: console.action_entity });
  return t('admin.chores.consoles.does.none');
}

export function Consoles({ setup, kids, nameOf, run }: {
  setup: AllowanceSetup; kids: Kid[]; nameOf: (id: string) => string; run: Run;
}) {
  const [rooms, setRooms] = useState([] as RoomInfo[]);
  const [editingRule, setEditingRule] = useState(null as { person: string | null } | null);
  const [editing, setEditing] = useState(null as { id: string | null } | null);
  useEffect(() => {
    roomsApi.listRooms().then((got) => setRooms(got.rooms), () => setRooms([]));
  }, []);

  const consoles = setup.consoles?.consoles ?? [];
  const now = setup.consoles?.now ?? [];
  const rules = setup.allowances.filter((a) => a.kind === KIND);
  const without = kids.filter((k) => !rules.some((r) => r.person === k.id));
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? id;

  const editedRule: Allowance | null = editingRule
    ? rules.find((r) => r.person === editingRule.person)
      ?? { person: without[0]?.id ?? '', kind: KIND, daily_minutes: 60, weekend_minutes: null, chores_first: false, active: true }
    : null;
  const edited = editing ? consoles.find((c) => c.id === editing.id) ?? blank() : null;

  const saveRule = (rule: Allowance) => void run(() => allowanceApi.saveRule(rule),
    t('admin.chores.consoles.minutes.saved', { name: isolate(nameOf(rule.person)) })).then((ok) => ok && setEditingRule(null));
  const saveConsole = (item: Console) => {
    const isNew = !editing?.id;
    const saved = isNew ? { ...item, id: consoleId(item.name, consoles.map((c) => c.id)) } : item;
    const list = isNew ? [...consoles, saved] : consoles.map((c) => (c.id === saved.id ? saved : c));
    void run(() => allowanceApi.saveConsoles(list), t('admin.chores.consoles.saved', { name: isolate(saved.name) }))
      .then((ok) => ok && setEditing(null));
  };
  const removeConsole = (item: Console) => void run(() => allowanceApi.saveConsoles(consoles.filter((c) => c.id !== item.id)),
    t('admin.chores.consoles.removed', { name: isolate(item.name) }));

  return (
    <div className="flex flex-col gap-sm" data-part="consoles">
      <h3 className="hda-h3 m-0">{t('admin.chores.consoles.title')}</h3>
      <p className="hda-hint m-0">{t('admin.chores.consoles.hint')}</p>
      {rules.length > 0 && (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.wallet.col.person')}</th>
            <th scope="col">{t('admin.chores.screen.col.daily')}</th>
            <th scope="col">{t('admin.chores.screen.col.today')}</th>
            <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
          </tr></thead>
          <tbody>
            {rules.map((rule) => {
              const day = setup.today[rule.person]?.[KIND];
              const name = nameOf(rule.person);
              return (
                <tr key={rule.person}>
                  <td><span className="hda-table__name" dir="auto">{name}</span>{rule.chores_first ? ` · ${t('admin.chores.screen.choresFirst.short')}` : ''}</td>
                  <td>{rule.weekend_minutes === null ? minutesWords(rule.daily_minutes)
                    : t('admin.chores.screen.withWeekend', { daily: minutesWords(rule.daily_minutes), weekend: minutesWords(rule.weekend_minutes) })}{bedtimeWords(rule.bedtime)}</td>
                  <td>{day?.limited ? t('admin.chores.screen.today', { used: minutesWords(day.used), left: minutesWords(day.left) }) : '—'}</td>
                  <td><div className="hda-table__actions">
                    <Button size="tiny" onClick={() => setEditingRule({ person: rule.person })}>{t('admin.chores.house.action.edit')}</Button>
                    <RowMenu name={name} actions={[
                      { label: t('admin.chores.screen.more15'), onSelect: () => void run(() => allowanceApi.adjust(rule.person, KIND, 15, ''), t('admin.chores.screen.added', { name: isolate(name) })) },
                      { label: t('admin.chores.house.action.delete'), danger: true, onSelect: () => void run(() => allowanceApi.deleteRule(rule.person, KIND), t('admin.chores.consoles.minutes.removed', { name: isolate(name) })) },
                    ]} />
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {editedRule && <RuleForm key={`console-${editingRule?.person ?? 'new'}`} kind={KIND} initial={editedRule} isNew={!editingRule?.person}
        kids={kids.filter((k) => k.id === editedRule.person || without.some((w) => w.id === k.id))} apps={[]} kidApps={NO_APPS}
        onCancel={() => setEditingRule(null)} onSave={(rule) => saveRule(rule)} />}
      {consoles.length > 0 && (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.consoles.col.console')}</th>
            <th scope="col">{t('admin.chores.consoles.col.player')}</th>
            <th scope="col">{t('admin.chores.consoles.col.room')}</th>
            <th scope="col">{t('admin.chores.consoles.col.end')}</th>
            <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
          </tr></thead>
          <tbody>
            {consoles.map((item) => {
              const live = now.find((n) => n.id === item.id);
              return (
                <tr key={item.id}>
                  <td><span className="hda-table__name" dir="auto">{item.name}</span>
                    {' · '}{live?.on ? t('admin.chores.consoles.on') : t('admin.chores.consoles.off')}
                    <div className="hda-hint" dir="ltr">{item.entity_id}</div></td>
                  <td dir="auto">{live?.player_name || (item.player ? nameOf(item.player) : t('admin.chores.consoles.player.nobody'))}</td>
                  <td dir="auto">{item.room ? roomName(item.room) : t('admin.chores.consoles.room.none')}</td>
                  <td>{actionWords(item)}</td>
                  <td><div className="hda-table__actions">
                    <Button size="tiny" onClick={() => setEditing({ id: item.id })}>{t('admin.chores.house.action.edit')}</Button>
                    <RowMenu name={item.name} actions={[
                      { label: t('admin.chores.house.action.delete'), danger: true, onSelect: () => removeConsole(item) },
                    ]} />
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {edited && <ConsoleForm key={editing?.id ?? 'new'} initial={edited} isNew={!editing?.id} kids={kids} rooms={rooms}
        onCancel={() => setEditing(null)} onSave={saveConsole} />}
      <div className="flex flex-wrap gap-xs">
        {without.length > 0 && <Button onClick={() => setEditingRule({ person: null })}>{t('admin.chores.consoles.minutes.add')}</Button>}
        {consoles.length < 16 && <Button onClick={() => setEditing({ id: null })}>{t('admin.chores.consoles.add')}</Button>}
      </div>
    </div>
  );
}
