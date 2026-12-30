/**
 * Games (#355), inside Household → Chores: what the Kids' quiz pays a child
 * of the house when they finish one (chore points for each right answer, up
 * to a day's most; TV minutes once a day for a pass), each child's level, and
 * whether games on a TV count as a kid's TV time (the household picks; off
 * out of the box, as Games always was).
 * Every amount starts at zero: nothing pays until a grown-up sets it here,
 * and every payout is theirs (approved by them in the ledger). Shown only
 * where the house turned Games on.
 */

import { useEffect, useState } from 'react';

import { gamesApi, type GameSettings } from '../../api/games';
import type { ChoreMember } from '../../api/chores';
import { useAction } from '../action';
import { featureById, useFeatures } from '../features/useFeatures';
import { Section } from '../Shell';
import { Button, Field, FIELD_FLOW, Input, Note, Select, Status, Table } from '../ui/ad';
import { t } from '../../../src/core/i18n.js';

export const GAMES_FEATURE = 'party_games';
const LEVELS = [1, 2, 3, 4];
/** The limits the server holds them to (backend games/model.py). */
const LIMITS = {
  points_per_right: [0, 10], daily_points: [0, 100], tv_minutes: [0, 120], pass_percent: [50, 100],
} as const;
type Amount = keyof typeof LIMITS;

/** "2 points a right answer, up to 10 a day · 15 minutes of TV for 80% right" — or that nothing pays. */
export function paysWords(value: GameSettings): string {
  const parts = [];
  if (value.points_per_right && value.daily_points) {
    parts.push(t('admin.games.pays.points', { count: value.points_per_right, most: value.daily_points }));
  }
  if (value.tv_minutes) parts.push(t('admin.games.pays.minutes', { count: value.tv_minutes, percent: value.pass_percent }));
  return parts.length ? parts.join(' · ') : t('admin.games.pays.nothing');
}

export function Games({ people }: { people: ChoreMember[] }) {
  const catalog = useFeatures();
  const [saved, setSaved] = useState<GameSettings | null>(null);
  const [draft, setDraft] = useState<GameSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const action = useAction();
  // Opt-in: hidden until the catalog says it is on (never shown while it loads).
  const on = Boolean(featureById(catalog, GAMES_FEATURE)?.enabled);

  useEffect(() => {
    if (!on) return;
    let live = true;
    gamesApi.settings().then((value) => {
      if (!live) return;
      setSaved(value);
      setDraft(value);
    }, (cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [on]);

  if (!on) return null;
  const title = t('admin.games.title');
  if (error) return <Section id="chores-games" title={title}><Status status={{ tone: 'error', message: error }} /></Section>;
  if (!draft || !saved) return null;

  const kids = people.filter((p) => p.kid);
  const fits = (key: Amount) => Number.isInteger(draft[key]) && draft[key] >= LIMITS[key][0] && draft[key] <= LIMITS[key][1];
  const ok = (Object.keys(LIMITS) as Amount[]).every(fits);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const amount = (key: Amount, label: string, hint: string) => (
    <Field label={label} hint={hint} error={fits(key) ? undefined : t('admin.games.bad', { low: LIMITS[key][0], high: LIMITS[key][1] })}>
      <Input type="number" inputMode="numeric" min={LIMITS[key][0]} max={LIMITS[key][1]} step={1}
        value={Number.isFinite(draft[key]) ? String(draft[key]) : ''}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value === '' ? Number.NaN : Number(event.target.value) })} />
    </Field>
  );
  const setLevel = (person: string, level: string) => {
    const levels = { ...draft.levels };
    if (level) levels[person] = Number(level);
    else delete levels[person];
    setDraft({ ...draft, levels });
  };
  const save = () => void action.run(t('admin.games.saving'), async () => {
    const value = await gamesApi.saveSettings(draft);
    setSaved(value);
    setDraft(value);
    return t('admin.games.saved');
  });

  return (
    <Section id="chores-games" title={title} hint={t('admin.games.hint')}>
      <Note>{paysWords(saved)}</Note>
      <div className={FIELD_FLOW}>
        {amount('points_per_right', t('admin.games.pointsPerRight'), t('admin.games.pointsPerRight.hint'))}
        {amount('daily_points', t('admin.games.dailyPoints'), t('admin.games.dailyPoints.hint'))}
        {amount('tv_minutes', t('admin.games.tvMinutes'), t('admin.games.tvMinutes.hint'))}
        {amount('pass_percent', t('admin.games.passPercent'), t('admin.games.passPercent.hint'))}
      </div>
      <Field label={t('admin.games.tvTime')} hint={t('admin.games.tvTime.hint')}>
        <Select value={draft.counts_as_tv_time ? 'counts' : 'free'}
          onChange={(event) => setDraft({ ...draft, counts_as_tv_time: event.target.value === 'counts' })}>
          <option value="free">{t('admin.games.tvTime.free')}</option>
          <option value="counts">{t('admin.games.tvTime.counts')}</option>
        </Select>
      </Field>
      {kids.length === 0 ? <Note>{t('admin.games.noKids')}</Note> : (
        <Table>
          <caption className="sr-only">{t('admin.games.levels')}</caption>
          <thead><tr>
            <th scope="col">{t('admin.games.col.kid')}</th>
            <th scope="col">{t('admin.games.col.level')}</th>
          </tr></thead>
          <tbody>
            {kids.map((kid) => (
              <tr key={kid.id}>
                <td><span className="hda-table__name" dir="auto">{kid.name}</span></td>
                <td>
                  <Select aria-label={t('admin.games.levelFor', { name: kid.name })} value={String(draft.levels[kid.id] ?? '')}
                    onChange={(event) => setLevel(kid.id, event.target.value)}>
                    <option value="">{t('admin.games.level.screen')}</option>
                    {LEVELS.map((level) => <option key={level} value={level}>{t(`admin.games.level.${level}`)}</option>)}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <div className="flex flex-wrap gap-xs">
        <Button variant="primary" disabled={!ok || !changed || action.busy} onClick={save}>{t('admin.games.save')}</Button>
      </div>
      <Status status={action.status} />
    </Section>
  );
}
