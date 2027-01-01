/**
 * The full calendar's views a board turns on (#398): four weeks, hour by hour
 * (a day or a week), and colors by word over the calendars' own. Off, the
 * sheet is as it was: List, Side by side and Month.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _resetPeople, loadPeople } from '../core/people.js';
import { _resetCalendarView } from '../widgets/calendar-people.js';
import { dayBlocks, hourSpan, hoursDays } from '../widgets/calendar-hours.js';
import { calendarSheet, hoursSpan, offeredViews, setCalendarMode, tinted, weeksSpan } from './window-calendar.js';

vi.mock('../widgets/calendar-people.js', async (original) => ({ ...(await original()), styled: () => Promise.resolve() }));

const ALEX = { id: 'person_alex', entity_id: 'person.alex', name: 'Alex', colour: '#112233', calendars: ['calendar.alex'] };
const SAM = { id: 'local_sam', entity_id: '', name: 'Sam', colour: '#445566', calendars: ['calendar.sam'], local: true };
const CALENDARS = ['calendar.alex', 'calendar.sam', 'calendar.house'];
const at = (h, m = 0, days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};
const isoDay = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const EVENTS = [
  { summary: 'Soccer practice', start: at(16), end: at(17), entity_id: 'calendar.alex', word_colour: '#2f9e6a' },
  { summary: 'Dentist', start: at(16, 30), end: at(17, 30), entity_id: 'calendar.sam' },
  { summary: 'Dinner', start: at(19), end: at(20), entity_id: 'calendar.alex' },
  { summary: 'Field trip', start: isoDay(0), end: isoDay(1), entity_id: 'calendar.house' },
];
const BOARD = { id: 'kitchen', calendar_four_weeks: true, calendar_hours: true, calendar_word_colours: true };
const nameOf = (id) => ({ 'calendar.house': 'House' }[id] ?? id);
const chip = (root, text) => [...root.querySelectorAll('.hd-win__chip')].find((c) => c.textContent === text);

async function opened(options = {}, events = EVENTS) {
  const api = { getCalendarEvents: vi.fn().mockResolvedValue(events) };
  const built = calendarSheet(api, CALENDARS, nameOf, { open: vi.fn(), board: BOARD, ...options });
  const root = document.createElement('div');
  root.append(...built.sections);
  document.body.append(root);
  await built.start();
  return { api, built, root };
}

beforeEach(async () => {
  _resetPeople();
  _resetCalendarView();
  await loadPeople(async () => ({ ok: true, json: async () => ({ people: [ALEX, SAM] }) }));
});

afterEach(() => {
  setCalendarMode('list');
  document.body.replaceChildren();
  _resetPeople();
  _resetCalendarView();
});

describe('what a board offers (#398)', () => {
  it('nothing more unless it says so: the sheet keeps List, Side by side and Month', async () => {
    expect(offeredViews({})).toEqual([]);
    const { root } = await opened({ board: { id: 'kitchen' } });
    expect(chip(root, '4 weeks')).toBeUndefined();
    expect(chip(root, 'Hours')).toBeUndefined();
    expect(chip(root, 'Month')).toBeDefined();
  });

  it('a view kept from a board that offered it is the list on one that does not', async () => {
    setCalendarMode('hours');
    const { root } = await opened({ board: { id: 'kitchen' } });
    expect(root.querySelector('.hd-calhours')).toBeNull();
    expect(root.querySelector('.hd-win__row-name')).not.toBeNull();
  });

  it('a phone keeps the list', async () => {
    setCalendarMode('weeks');
    const { root } = await opened({ sideBySide: false });
    expect(chip(root, '4 weeks')).toBeUndefined();
    expect(root.querySelector('.hd-calmonth')).toBeNull();
  });

  it('colors by word only where the board draws them', () => {
    expect(tinted(EVENTS, { calendar_word_colours: false })[0].hfTint).toBeUndefined();
    expect(tinted(EVENTS, BOARD)[0].hfTint).toBe('#2f9e6a');
    expect(tinted(EVENTS, BOARD)[1].hfTint).toBeUndefined();
  });
});

describe('four weeks (#398)', () => {
  it('reads this week and the three after it, and draws them as a grid', async () => {
    const { api, root } = await opened();
    chip(root, '4 weeks').click();
    await vi.waitFor(() => expect(root.querySelector('.hd-calmonth.is-weeks')).not.toBeNull());
    const { start, end } = weeksSpan(new Date());
    expect(api.getCalendarEvents.mock.calls.at(-1).slice(1)).toEqual([start, end]);
    expect((end - start) / 86400_000).toBeGreaterThanOrEqual(27);
    expect(root.querySelectorAll('.hd-calmonth__week')).toHaveLength(4);
    expect(root.querySelectorAll('.hd-calmonth__day')).toHaveLength(28);
    expect(root.querySelector('.hd-calmonth__day.is-today')).not.toBeNull();
    // Soccer in green by its word, over Alex's own color.
    const soccer = [...root.querySelectorAll('.hd-calmonth__bar')].find((bar) => bar.textContent.includes('Soccer'));
    expect(soccer.style.getPropertyValue('--lane-colour')).toBe('#2f9e6a');
  });

  it('the arrows go four weeks either side, and This week comes back', async () => {
    setCalendarMode('weeks');
    const { api, root } = await opened();
    const first = api.getCalendarEvents.mock.calls.at(-1)[1];
    root.querySelector('[aria-label="Later weeks"]').click();
    await vi.waitFor(() => expect(api.getCalendarEvents.mock.calls.at(-1)[1].getTime() - first.getTime()).toBeGreaterThan(27 * 86400_000));
    await vi.waitFor(() => expect(chip(root, 'This week')).toBeDefined());
    chip(root, 'This week').click();
    await vi.waitFor(() => expect(chip(root, 'This week')).toBeUndefined());
  });

  it('a day opens its sheet', async () => {
    setCalendarMode('weeks');
    const open = vi.fn();
    const { root } = await opened({ open });
    root.querySelector('.hd-calmonth__day.is-today').click();
    expect(open.mock.calls[0][0].title).toBe('Today');
  });
});

describe('hour by hour (#398)', () => {
  it('today as a time grid: the all-day band on top, a block an event, the now line', async () => {
    setCalendarMode('hours');
    const { api, root } = await opened();
    const { start, end } = hoursSpan(new Date(), 1);
    expect(api.getCalendarEvents.mock.calls.at(-1).slice(1)).toEqual([start, end]);
    const grid = root.querySelector('.hd-calhours');
    expect(grid.classList.contains('is-day')).toBe(true);
    expect([...grid.querySelectorAll('.hd-calhours__title')].map((n) => n.textContent)).toEqual(['Soccer practice', 'Dentist', 'Dinner']);
    // On top: the all-day event, as a bar.
    expect([...grid.querySelectorAll('.hd-calmonth__bar')].map((n) => n.textContent)).toEqual(['Field trip']);
    expect(grid.querySelectorAll('.hd-calhours__now')).toHaveLength(1);
    // Soccer and the dentist overlap: half the width each, side by side.
    const [soccer, dentist] = grid.querySelectorAll('.hd-calhours__block');
    expect(soccer.style.inlineSize).toBe('50%');
    expect(dentist.style.insetInlineStart).toBe('50%');
    expect(soccer.style.getPropertyValue('--lane-colour')).toBe('#2f9e6a');
    // The day is the button, said in words.
    const target = grid.querySelector('button.hd-calhours__target');
    expect(target.textContent).toContain('Soccer practice');
  });

  it('Week draws seven columns and reads the week', async () => {
    setCalendarMode('hours');
    const { api, root } = await opened();
    chip(root, 'Week').click();
    await vi.waitFor(() => expect(root.querySelector('.hd-calhours.is-week')).not.toBeNull());
    const { start, end } = hoursSpan(new Date(), 7);
    expect(api.getCalendarEvents.mock.calls.at(-1).slice(1)).toEqual([start, end]);
    expect(root.querySelectorAll('.hd-calhours__target')).toHaveLength(7);
    setCalendarMode('list');
  });

  it('the next day and back to today', async () => {
    setCalendarMode('hours');
    const { root } = await opened();
    root.querySelector('[aria-label="Next day"]').click();
    await vi.waitFor(() => expect(chip(root, 'Today')).toBeDefined());
    expect(root.querySelector('.hd-calhours__now')).toBeNull();
    chip(root, 'Today').click();
    await vi.waitFor(() => expect(chip(root, 'Today')).toBeUndefined());
  });
});

describe('the time grid\'s layout', () => {
  const day = new Date(2026, 6, 15);
  const item = (h1, m1, h2, m2) => ({ lanes: [], raw: {}, span: { start: new Date(2026, 6, 15, h1, m1), end: new Date(2026, 6, 15, h2, m2), allDay: false } });

  it('overlapping events share the width; the next one after them has it all', () => {
    const blocks = dayBlocks([item(9, 0, 10, 0), item(9, 30, 11, 0), item(10, 0, 10, 30), item(12, 0, 13, 0)], day, 7, 21);
    expect(blocks.map((b) => [b.col, b.cols])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]]);
    expect(blocks[0].top).toBe(120);
    expect(blocks[0].size).toBe(60);
  });

  it('a very short event is drawn a quarter hour tall', () => {
    expect(dayBlocks([item(9, 0, 9, 5)], day, 7, 21)[0].size).toBe(15);
  });

  it('the hours: 7 AM to 9 PM, or wider for an early or a late event', () => {
    const days = [day];
    const now = new Date(2026, 6, 20, 12);
    expect(hourSpan([], days, now)).toEqual({ from: 7, to: 21 });
    expect(hourSpan([item(5, 30, 6, 0), item(21, 0, 22, 15)], days, now)).toEqual({ from: 5, to: 23 });
  });

  it('a week starts on the day a week starts on here', () => {
    const days = hoursDays(new Date(2026, 6, 15), 7, 1);
    expect(days[0]).toEqual(new Date(2026, 6, 13));
    expect(days).toHaveLength(7);
    expect(hoursDays(new Date(2026, 6, 15, 18), 1)[0]).toEqual(day);
  });
});
