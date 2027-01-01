/**
 * Household → Meals (#398): the household's own meal plan, for a house with no
 * Mealie. A dish for each day, with a recipe link if there is one, kept on
 * this server (backend mealie/home_plan.py). The screens show it in Meals and
 * as tonight's dinner, read through the same routes as Mealie's plan.
 *
 * Off until a dish is planned; planning the first one turns the
 * `home_meal_plan` feature on, and Features turns it off. A house with Mealie
 * connected is told its screens show Mealie's plan, and is not offered a
 * second one to keep.
 */

import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';
import type { HomeDish, HomePlan } from '../api/homeMeals';
import { formatLocale, t } from '../../src/core/i18n.js';
import { StatusLine, useAction } from './action';
import { refreshFeatures } from './features/useFeatures';
import { Section } from './Shell';
import { Button, Input, Note, Skeleton, Table } from './ui/ad';

/** Two weeks at a time: this week's dinners and next week's. */
const DAYS = 14;

/** YYYY-MM-DD of a local date. */
function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shift(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDay(new Date(y!, m! - 1, d! + days));
}

/** "Thursday, January 7", in the admin's language. */
function dayWords(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(formatLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
}

const same = (a: HomeDish | undefined, b: HomeDish) => a?.title.trim() === b.title.trim() && a?.url.trim() === b.url.trim();

export function HomeMeals() {
  const today = isoDay(new Date());
  const [start, setStart] = useState(today);
  const [plan, setPlan] = useState<HomePlan | null>(null);
  const [draft, setDraft] = useState<HomeDish[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const { status, run, busy } = useAction();

  const read = useCallback(async (from: string) => {
    try {
      const body = await api.homePlan(from, DAYS);
      setPlan(body);
      setDraft(body.days);
      setReadError(null);
    } catch (error) {
      setReadError(error instanceof Error ? error.message : String(error));
    }
  }, []);
  useEffect(() => { void read(start); }, [read, start]);

  if (readError && !plan) return <Section id="home-meals" title={t('admin.homeMeals.title')}><Note tone="alert">{readError}</Note></Section>;
  if (!plan) return <Section id="home-meals" title={t('admin.homeMeals.title')}><Skeleton rows={4} /></Section>;

  if (plan.mealie) {
    return (
      <Section id="home-meals" title={t('admin.homeMeals.title')} hint={t('admin.homeMeals.hint')}>
        <Note>{t('admin.homeMeals.mealie')}</Note>
      </Section>
    );
  }

  const changed = draft.filter((day, index) => !same(plan.days[index], day));
  const edit = (index: number, part: Partial<HomeDish>) =>
    setDraft((current) => current.map((day, i) => (i === index ? { ...day, ...part } : day)));
  const save = () => run(t('admin.homeMeals.saving'), async () => {
    const wasOn = plan.enabled;
    let on = wasOn;
    for (const day of changed) {
      const saved = await api.setHomeDish(day.date, day.title.trim(), day.title.trim() ? day.url.trim() : '', today);
      on = saved.enabled;
    }
    if (on !== wasOn) void refreshFeatures();
    await read(start);
    return on && !wasOn ? t('admin.homeMeals.savedOn') : t('admin.homeMeals.saved', { count: changed.length });
  });

  return (
    <Section id="home-meals" title={t('admin.homeMeals.title')} hint={t('admin.homeMeals.hint')}>
      {!plan.enabled && <Note>{t('admin.homeMeals.off')}</Note>}
      <div className="flex flex-wrap items-center gap-sm">
        <Button size="sm" disabled={changed.length > 0} onClick={() => setStart(shift(start, -7))}>{t('admin.homeMeals.earlier')}</Button>
        <span className="hda-dim hda-small" dir="auto">{t('admin.homeMeals.range', { from: dayWords(start), to: dayWords(shift(start, DAYS - 1)) })}</span>
        <Button size="sm" disabled={changed.length > 0} onClick={() => setStart(shift(start, 7))}>{t('admin.homeMeals.later')}</Button>
        {start !== today && <Button size="sm" disabled={changed.length > 0} onClick={() => setStart(today)}>{t('admin.homeMeals.today')}</Button>}
      </div>
      <Table>
        <thead>
          <tr>
            <th scope="col">{t('admin.homeMeals.day')}</th>
            <th scope="col">{t('admin.homeMeals.dish')}</th>
            <th scope="col">{t('admin.homeMeals.link')}</th>
          </tr>
        </thead>
        <tbody>
          {draft.map((day, index) => {
            const words = dayWords(day.date);
            return (
              <tr key={day.date} aria-current={day.date === today ? 'date' : undefined}>
                <th scope="row" className="text-start font-normal" dir="auto">
                  {words}{day.date === today ? ` · ${t('admin.homeMeals.tonight')}` : ''}
                </th>
                <td>
                  <Input
                    size="sm"
                    value={day.title}
                    maxLength={120}
                    placeholder={t('admin.homeMeals.dishPlaceholder')}
                    aria-label={t('admin.homeMeals.dishLabel', { day: words })}
                    onChange={(event) => edit(index, { title: event.target.value })}
                  />
                </td>
                <td>
                  <Input
                    size="sm"
                    type="url"
                    inputMode="url"
                    value={day.url}
                    maxLength={500}
                    disabled={!day.title.trim()}
                    placeholder="https://"
                    aria-label={t('admin.homeMeals.linkLabel', { day: words })}
                    onChange={(event) => edit(index, { url: event.target.value })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <div className="hda-actions">
        <Button variant="primary" disabled={busy || changed.length === 0} onClick={save}>{t('admin.homeMeals.save')}</Button>
      </div>
      <StatusLine status={status} />
    </Section>
  );
}
