/**
 * Hour by hour (#398): a day or a week as a time grid, the full calendar's
 * view where a board offers it (pages/window-calendar.js, Setup → the board
 * → This room). A column a day, a row an hour, each event a block from its
 * start to its end in its person's color (or its color by word), the all-day
 * events in a band on top, and a line where now is.
 *
 * Part of the family view's chunk (widgets/calendar-people.js), fetched with
 * it the first time a calendar is opened: never at start (NFR-2).
 *
 * As in the month, the touch target is the day, never a block: a block of a
 * half hour is a finger's width at most, and a column is the height of the
 * day. A tap opens the day's sheet, every event of it; what it says aloud is
 * the day and its events in words. Logical properties only, so the columns
 * run right to left on a right-to-left board.
 */

import { el } from '../core/dom.js';
import { formatTime } from '../core/format.js';
import { formatLocale, t } from '../core/i18n.js';
import { weekStartDay } from './calendar-week.js';
import { chip } from '../pages/window-parts.js';
import {
  eventShown, eventWords, laneHidden, monthBar, periodHead, spanOf, spanWords, tintOf, weekBars,
} from './calendar-people.js';

const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The days a view of `count` days from `from` shows: the day itself, or its whole week. */
export function hoursDays(from, count = 1, firstDay = weekStartDay()) {
  let first = midnight(from);
  if (count > 1) first = plusDays(first, -((first.getDay() - firstDay + 7) % 7));
  return Array.from({ length: count }, (_, i) => plusDays(first, i));
}

/** What a view reads: its first day to the day after its last. */
export function hoursRange(from, count = 1, firstDay = weekStartDay()) {
  const days = hoursDays(from, count, firstDay);
  return { start: days[0], end: plusDays(days.at(-1), 1) };
}

/** On top, in the band: an all-day event, or one of a day or more (a trip). */
const banded = (span) => span.allDay || span.end - span.start >= DAY_MS;

/**
 * A day's timed events laid out: each with `top` and `size` in minutes from
 * `fromHour`, and its column of those it overlaps (`col` of `cols`). Events
 * that overlap one another (directly or through a third) share the width.
 */
export function dayBlocks(items, day, fromHour = 0, toHour = 24) {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), fromHour);
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), toHour);
  const blocks = items
    .map((item) => {
      const from = Math.max(item.span.start, start);
      const to = Math.min(Math.max(item.span.end, item.span.start), end);
      return { item, from, to };
    })
    .filter((b) => b.to > start && b.from < end)
    .sort((a, b) => (a.from - b.from) || (b.to - a.to));
  const out = [];
  let group = [];
  let groupEnd = 0;
  const close = () => {
    const cols = Math.max(1, ...group.map((b) => b.col + 1));
    for (const b of group) b.cols = cols;
    group = [];
  };
  for (const b of blocks) {
    // A block shorter than a quarter hour is drawn a quarter hour tall; it overlaps as drawn.
    const drawnTo = Math.max(b.to, b.from + 15 * 60_000);
    if (group.length && b.from >= groupEnd) close();
    const taken = new Set(group.filter((o) => o.drawnTo > b.from).map((o) => o.col));
    let col = 0;
    while (taken.has(col)) col += 1;
    const block = {
      ...b,
      drawnTo,
      col,
      top: (b.from - start) / 60_000,
      size: (drawnTo - b.from) / 60_000,
    };
    group.push(block);
    out.push(block);
    groupEnd = Math.max(groupEnd, drawnTo);
  }
  if (group.length) close();
  return out;
}

/** The hours shown: from 7 AM to 9 PM at least, and every hour an event or now is in. */
export function hourSpan(timed, days, now = new Date()) {
  let from = 7;
  let to = 21;
  for (const { span } of timed) {
    const day = midnight(span.start);
    if (!days.some((d) => d.getTime() === day.getTime())) continue;
    from = Math.min(from, span.start.getHours());
    const ends = midnight(span.end).getTime() === day.getTime()
      ? span.end.getHours() + (span.end.getMinutes() ? 1 : 0)
      : 24;
    to = Math.max(to, ends);
  }
  if (days.some((d) => d.getTime() === midnight(now).getTime())) {
    from = Math.min(from, now.getHours());
    to = Math.max(to, now.getHours() + 1);
  }
  return { from: Math.max(0, from), to: Math.min(24, Math.max(from + 1, to)) };
}

/** One block: its color's edge, the title, and when (one line when it is short). */
function block(b, hours) {
  const raw = b.item.raw;
  const summary = String(raw.summary ?? '').trim() || t('calendar.busy');
  const when = formatTime(b.item.span.start, { house: true });
  const short = b.size < 50;
  const total = hours * 60;
  return el('span', {
    class: ['hd-calhours__block', short ? 'is-short' : null, b.item.lanes.length > 1 && !tintOf(raw) ? 'is-shared' : null],
    style: {
      insetBlockStart: `${(b.top / total) * 100}%`,
      blockSize: `${(b.size / total) * 100}%`,
      insetInlineStart: `${(b.col / b.cols) * 100}%`,
      inlineSize: `${100 / b.cols}%`,
      '--lane-colour': tintOf(raw) || (b.item.lanes[0]?.colour ?? ''),
    },
    attrs: { 'aria-hidden': 'true' },
    children: [
      el('span', { class: 'hd-calhours__title', text: summary }),
      el('span', { class: 'hd-calhours__time', text: when }),
    ],
  });
}

/** The line where now is, `at` minutes into the hours shown. */
function nowLine(minutes, total) {
  return el('span', {
    class: 'hd-calhours__now',
    style: { insetBlockStart: `${(minutes / total) * 100}%` },
    attrs: { 'aria-hidden': 'true' },
  });
}

/** The now line moved, a minute on (the sheet calls it each minute while open). */
export function moveNow(root, now = new Date()) {
  for (const line of root?.querySelectorAll?.('.hd-calhours__now') ?? []) {
    const lane = line.parentElement;
    const from = Number(lane?.dataset.from ?? 0);
    const total = Number(lane?.dataset.minutes ?? 0);
    const day = Number(lane?.dataset.day ?? 0);
    const minutes = (now - day) / 60_000 - from * 60;
    if (!total || minutes < 0 || minutes > total) {
      line.hidden = true;
      continue;
    }
    line.hidden = false;
    line.style.insetBlockStart = `${(minutes / total) * 100}%`;
  }
}

/**
 * The time grid: a head of day names, the all-day band (`rows` bars at most;
 * a day with more says "+2" by its name), then the hours, a column a day.
 * `onDay(day, items)` makes each column a button that opens the day.
 */
export function hoursGrid(entries, lanes, hidden, { days, now = new Date(), rows = 3, onDay: open = null } = {}) {
  const many = lanes.length > 1;
  const today = midnight(now).getTime();
  const shown = entries
    .filter((entry) => eventShown(entry, hidden))
    .map((entry) => ({ ...entry, lanes: entry.lanes.filter((lane) => !laneHidden(lane, hidden)), span: spanOf(entry.raw) }))
    .filter((entry) => !Number.isNaN(entry.span.start.getTime()));
  const timed = shown.filter((entry) => !banded(entry.span));
  const bars = weekBars(entries, days, hidden, banded);
  const slots = Math.min(rows, Math.max(0, ...bars.map((bar) => bar.slot + 1)));
  const { from, to } = hourSpan(timed, days, now);
  const hours = to - from;
  const total = hours * 60;
  // The rows: the head, the band's slots, the hours.
  const timeRow = 2 + slots;
  const cols = days.map((day, i) => {
    const next = plusDays(day, 1);
    const mine = timed.filter((entry) => entry.span.start >= day && entry.span.start < next);
    const top = bars.filter((bar) => bar.from <= i && bar.to >= i);
    const items = [...top, ...mine].sort((a, b) => (Number(banded(b.span)) - Number(banded(a.span))) || (a.span.start - b.span.start));
    return { day, i, mine, top, items, more: top.filter((bar) => bar.slot >= slots).length };
  });
  const head = cols.map(({ day, i, more }) => el('span', {
    class: ['hd-calhours__day', day.getTime() === today ? 'is-today' : null, day.getTime() < today ? 'is-past' : null],
    style: { gridColumn: String(i + 2), gridRow: '1' },
    attrs: { 'aria-hidden': 'true' },
    children: [
      el('span', { class: 'hd-calhours__weekday', text: day.toLocaleDateString(formatLocale(), { weekday: 'short' }) }),
      el('span', { class: 'hd-calhours__num', text: day.toLocaleDateString(formatLocale(), { day: 'numeric' }) }),
      more ? el('span', { class: 'hd-calhours__more', text: t('calendar.month.more', { count: more }) }) : null,
    ].filter(Boolean),
  }));
  // A day's column: the touch target, under its blocks and its band.
  const targets = cols.map(({ day, i, items }) => {
    const name = day.toLocaleDateString(formatLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
    const said = [t('calendar.month.day', { day: name, count: items.length }), ...items.map((item) => eventWords(item, many))].join('; ');
    return el(open ? 'button' : 'div', {
      class: ['hd-calhours__target', day.getTime() === today ? 'is-today' : null],
      style: { gridColumn: String(i + 2), gridRow: `2 / ${timeRow + 1}` },
      attrs: open
        ? { type: 'button', 'data-control': '', ...(day.getTime() === today ? { 'aria-current': 'date' } : {}) }
        : { role: 'group', 'aria-label': said },
      children: open ? [el('span', { class: 'hd-calmonth__said', text: said })] : [],
      on: open ? { click: (native) => { native.stopPropagation(); open(day, items); } } : {},
    });
  });
  const lanesOf = cols.map(({ day, i, mine }) => {
    const blocks = dayBlocks(mine, day, from, to);
    const isToday = day.getTime() === today;
    const minutes = (now - day) / 60_000 - from * 60;
    return el('div', {
      class: 'hd-calhours__lane',
      style: { gridColumn: String(i + 2), gridRow: String(timeRow) },
      attrs: { 'aria-hidden': 'true', 'data-from': String(from), 'data-minutes': String(total), 'data-day': String(day.getTime()) },
      children: [
        ...blocks.map((b) => block(b, hours)),
        isToday && minutes >= 0 && minutes <= total ? nowLine(minutes, total) : null,
      ].filter(Boolean),
    });
  });
  const marks = Array.from({ length: hours }, (_, h) => el('span', {
    class: 'hd-calhours__hour',
    style: { insetBlockStart: `${(h / hours) * 100}%` },
    text: formatTime(new Date(2000, 0, 1, from + h)),
  }));
  return el('div', {
    class: ['hd-calhours', days.length > 1 ? 'is-week' : 'is-day'],
    // The head, a row a band slot, then the hours (no `repeat(0, …)`: that drops the rule).
    style: { '--days': String(days.length), '--hours': String(hours), gridTemplateRows: ['auto', ...Array(slots).fill('var(--slot-h)'), 'calc(var(--hours) * var(--hour-h))'].join(' ') },
    attrs: { role: 'group', 'aria-label': `${t('calendar.view.hours')}, ${spanWords(days[0], days.at(-1), now)}` },
    children: [
      ...head,
      slots ? el('span', { class: 'hd-calhours__allday', style: { gridRow: `2 / span ${slots}` }, text: t('calendar.allDay'), attrs: { 'aria-hidden': 'true' } }) : null,
      ...targets,
      ...bars.filter((bar) => bar.slot < slots).map((bar) => {
        const node = monthBar(bar, 2);
        node.style.gridColumn = `${bar.from + 2} / span ${bar.to - bar.from + 1}`;
        return node;
      }),
      el('div', { class: 'hd-calhours__hours', style: { gridRow: String(timeRow) }, attrs: { 'aria-hidden': 'true' }, children: marks }),
      ...lanesOf,
    ].filter(Boolean),
  });
}

/**
 * Hour by hour with its head: "‹ Wednesday, Dec 31 ›" or the week's span,
 * Day and Week, and Today when elsewhere. `go(day)` draws from that day;
 * `pick(count)` switches between a day (1) and a week (7).
 */
export function hoursView(entries, lanes, hidden, { from, count = 1, go, pick, ...options }) {
  const now = options.now ?? new Date();
  const days = hoursDays(from, count, options.firstDay);
  const step = (by) => plusDays(days[0], by * days.length);
  const current = days.some((day) => day.getTime() === midnight(now).getTime());
  const title = count > 1
    ? spanWords(days[0], days.at(-1), now)
    : days[0].toLocaleDateString(formatLocale(), { weekday: 'long', month: 'short', day: 'numeric' });
  const choice = (n, text) => {
    const button = chip(text, () => pick(n), { solid: count === n });
    button.setAttribute('aria-pressed', count === n ? 'true' : 'false');
    return button;
  };
  return el('div', {
    class: ['hd-calmonth__view', 'is-hours'],
    children: [
      periodHead(title, {
        now: current ? null : t('calendar.today'),
        back: () => go(midnight(now)),
        previous: { go: () => go(step(-1)), label: t(count > 1 ? 'calendar.hours.previousWeek' : 'calendar.hours.previousDay') },
        next: { go: () => go(step(1)), label: t(count > 1 ? 'calendar.hours.nextWeek' : 'calendar.hours.nextDay') },
        extra: [el('div', {
          class: 'hd-win__agenda-modes',
          attrs: { role: 'group', 'aria-label': t('calendar.hours.span') },
          children: [choice(1, t('calendar.hours.day')), choice(7, t('calendar.hours.week'))],
        })],
      }),
      hoursGrid(entries, lanes, hidden, { ...options, days, now }),
    ],
  });
}
