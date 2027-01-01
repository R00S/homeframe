/**
 * Household → Countdowns: birthdays, trips and big days, counted down on the
 * screens (backend standalone/countdowns.py). With or without Home Assistant.
 * A yearly one can be somebody's birthday ("Whose birthday", the countdown's
 * `person`): Household trivia asks about those (backend games/trivia.py).
 */

import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { PersonInfo } from '../../api';
import type { CountdownInput, CountdownItem } from '../../api/standalone';
import { formatLocale, t } from '../../../src/core/i18n.js';
import { useAction, StatusLine } from '../action';
import { Section } from '../Shell';
import { Button, Check, Empty, Field, Input, Select } from '../ui/ad';
import { useStandalone } from './Sources';

/** A YYYY-MM-DD day in words ("January 20, 2027"; "January 20" when it comes each year). */
function dayInWords(date: string, yearly: boolean): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Intl.DateTimeFormat(formatLocale(), {
    month: 'long', day: 'numeric', ...(yearly ? {} : { year: 'numeric' }), timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

const BLANK: CountdownInput = { title: '', date: '', yearly: false, show_days: 30, emoji: '', person: '' };

/** Whose birthday a yearly countdown is: a household person, or nobody's. */
function Whose({ people, value, onChange, label }: {
  people: PersonInfo[]; value: string; onChange: (person: string) => void; label?: string;
}) {
  return (
    <Select value={value} aria-label={label} onChange={(event) => onChange(event.target.value)}>
      <option value="">{t('admin.solo.countdowns.nobody')}</option>
      {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      {value && !people.some((person) => person.id === value) ? <option value={value}>{value}</option> : null}
    </Select>
  );
}

export function Countdowns() {
  const [state, setState] = useStandalone();
  const [draft, setDraft] = useState<CountdownInput>(BLANK);
  const [people, setPeople] = useState<PersonInfo[]>([]);
  const { status, run } = useAction();
  useEffect(() => {
    api.listPeople().then((answer) => setPeople(answer.people)).catch(() => setPeople([]));
  }, []);
  if (!state) return null;

  const add = () => run(t('admin.solo.saving'), async () => {
    setState(await api.addCountdown(draft));
    setDraft(BLANK);
    return t('admin.solo.countdowns.added', { title: draft.title });
  });
  const setWhose = (item: CountdownItem, person: string) => run(t('admin.solo.saving'), async () => {
    const { id, ...body } = item;
    setState(await api.changeCountdown(id, { ...body, person }));
    return t('admin.solo.countdowns.changed', { title: item.title });
  });
  const remove = (item: CountdownItem) => run(t('admin.solo.saving'), async () => {
    setState(await api.removeCountdown(item.id));
    return t('admin.solo.countdowns.removed', { title: item.title });
  });

  return (
    <Section id="countdowns" title={t('admin.solo.countdowns.title')} hint={t('admin.solo.countdowns.hint')}>
      {state.countdowns.length ? (
        <ul className="hda-list" aria-label={t('admin.solo.countdowns.title')}>
          {state.countdowns.map((item) => (
            <li key={item.id} className="hda-list__row">
              <span>
                {item.emoji ? `${item.emoji} ` : ''}<strong>{item.title}</strong>{' '}
                <span className="hda-hint">
                  {item.yearly
                    ? t('admin.solo.countdowns.everyYear', { date: dayInWords(item.date, true) })
                    : dayInWords(item.date, false)}
                </span>
              </span>
              {item.yearly && people.length ? (
                <Whose people={people} value={item.person ?? ''} onChange={(person) => setWhose(item, person)}
                  label={t('admin.solo.countdowns.whoseOf', { title: item.title })} />
              ) : null}
              <Button size="sm" variant="quiet" onClick={() => remove(item)}>{t('admin.solo.countdowns.remove')}</Button>
            </li>
          ))}
        </ul>
      ) : <Empty nothingToDo>{t('admin.solo.countdowns.empty')}</Empty>}
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.solo.countdowns.what')}>
          <Input value={draft.title} maxLength={80} placeholder={t('admin.solo.countdowns.placeholder')}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </Field>
        <Field label={t('admin.solo.countdowns.date')}>
          <Input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} />
        </Field>
        <Field label={t('admin.solo.countdowns.emoji')}>
          <Input value={draft.emoji} maxLength={8} onChange={(event) => setDraft({ ...draft, emoji: event.target.value })} />
        </Field>
        <Field label={t('admin.solo.countdowns.showFrom')}>
          <Input type="number" min={1} max={366} value={draft.show_days}
            onChange={(event) => setDraft({ ...draft, show_days: Math.max(1, Math.min(366, Number(event.target.value) || 30)) })} />
        </Field>
      </div>
      <Check label={t('admin.solo.countdowns.yearly')} checked={draft.yearly}
        onChange={(event) => setDraft({ ...draft, yearly: event.target.checked, person: event.target.checked ? draft.person : '' })} />
      {draft.yearly && people.length ? (
        <Field label={t('admin.solo.countdowns.whose')} hint={t('admin.solo.countdowns.whoseHint')}>
          <Whose people={people} value={draft.person} onChange={(person) => setDraft({ ...draft, person })} />
        </Field>
      ) : null}
      <div className="hda-actions">
        <Button variant="primary" disabled={!draft.title.trim() || !draft.date} onClick={add}>
          {t('admin.solo.countdowns.add')}
        </Button>
      </div>
      <StatusLine status={status} />
    </Section>
  );
}
