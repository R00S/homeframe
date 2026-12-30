/**
 * Chores, routines and points: the house menu's job chart (backend chores/).
 *
 * A child walks up to the wall and taps their own face; their day is there in
 * big rows — tap one and it is done, a calm tick and a point total that moves.
 * Routines (getting ready, bedtime) are the same rows in order. Spending points
 * needs a grown-up: on their own phone it is a second tap, on a wall it is
 * their PIN, typed on a keypad in the sheet (the window's way of asking, not a
 * dialog over the picture) and checked by the server, never here.
 *
 * Everything the chart says comes from the server, which also owns the day:
 * what is late, what midnight rolled over. A tap shows at once (`is-pending`)
 * and the server's answer replaces it; a refusal puts the row back and says why.
 * No animation beyond a short fade of the tick, and none on the low tier.
 *
 * What the house adds (#145): a chore a sensor made (the dishwasher finished)
 * is a row like any other; an away person's pressing chores are offered under
 * "Up for grabs" to whoever is at home, as is a chore that is for anyone
 * (#157), and a tap claims one for the face that is chosen; a line says what finishing everything unlocks; and each pet has a
 * "fed" row that says when and by whom, so nobody feeds the dog twice (a
 * second feeding inside two hours is asked for twice).
 *
 * Goals (#136): a person saves for one reward at a time. Their chart draws a
 * bar and says how many points are left; reaching it is one calm line and a
 * green bar, and the reward then waits for a grown-up as any spend does. The
 * goal is picked here ("Choose a goal") in a house that uses goals.
 *
 * Streaks (#136): days in a row with everything done, small under a person's
 * name from the second day. A streak that ends is simply not there the next
 * day: nothing here ever says one was lost.
 *
 * Whose turn (#136): a chore that goes round its people is on the chart of
 * whoever has it, and its row says who is next, when it was swapped for this
 * turn, and when the person whose turn it would be is away (Home Assistant
 * says so, or a parent marked the day). "Swap turn" under the rows lets two
 * people trade: pick who takes this one (whoever had it takes their next),
 * and a grown-up approves it as a spend: a second tap on their own phone,
 * their PIN on a wall.
 *
 * Picture routines (#136): a step can carry a picture (a built-in drawing or a
 * photo from the house's library), small on its row. A routine set to go one
 * step at a time gets a Start button: then the sheet shows one step, its
 * picture large, its words and one big Done, and moves on by itself until the
 * last step is ticked. The rows stay underneath for anyone who wants them.
 *
 * Allowance wallets (#136): where the house keeps them, the chart says what a
 * person's wallet holds, on a screen the server lets see it (a grown-up's
 * phone, the child's own, or a wall the parents allowed). The amounts are
 * asked for apart from the chart, so a wall that may not see them never holds
 * them. A record, not a payment: nothing here moves money.
 *
 * Screen time (#344): a kid with daily TV minutes has them under their face
 * ("TV · 25 min left") and a line on their chart; a reward that grants minutes
 * is spent like any other.
 *
 * Internet time (#345): a kid whose devices are paused at the router has a
 * line that says so ("Internet paused until 7:30 PM"), what is counting now
 * ("Counting now: Tablet"), and for a grown-up "Pause internet" or "Resume
 * internet", a tap on their own phone or their PIN on a wall.
 *
 * Consoles (#341): "Who's playing?" under the chosen person, one line a
 * console ("PS5: Robin is playing") and a chip to make it them. A kid takes
 * it with a tap; a grown-up (whose play counts against nobody) with their PIN.
 *
 * Trading points for money (#136): a person whose wallet gives their points a
 * worth gets "Trade points for money" beside the rewards. The sheet asks how
 * many on a keypad, says what they are worth in the house's currency, then
 * asks a grown-up as a spend does: a second tap on their own phone, their PIN
 * on a wall. The server never lets the points go below zero.
 *
 * Allowance money (#346): where the house turned it on, a chore that pays says
 * so on its row ("+$0.50"), and a person whose wallet this screen may see has
 * their balance under their face, what came in this week and lately, and their
 * savings goal as a bar. "Mark paid out" is a grown-up's: how much on a keypad
 * (all of it by default), cash or a transfer, then their PIN on a wall, a tap
 * on their own phone; never on a child's own phone. Bookkeeping only.
 */

import { el, icon as iconEl, NAME } from '../core/dom.js';
import { routineIcon } from '../core/routine-icons.js';
import { revealWhenDecoded } from '../core/picture-bg.js';
import { replaceKeyed } from '../core/list-motion.js';
import { formatTime, firstChars, isolate } from '../core/format.js';
import { formatMoney } from '../core/money.js';
import { avatarStyle, sizedPicture } from '../core/people.js';
import { chip, chips, faceCircle, label, rowLevel, rowName } from './window-parts.js';
import { loadCatalogs, registerCatalog, registerCatalogLoaders, t } from '../core/i18n.js';
import words from '../i18n/en/chores.json';
import { petMeal } from '../core/pets.js';
import sheetUrl from './window-chores.css?url';
import { lazySheet } from '../core/lazy.js';
import { pinRefusalWords } from '../core/pin-words.js';
import { SCREEN_KINDS, choreLine, choresIo, clock, countingLines, earnedWords, savingWords, screenWords, windowWords } from './window-chores-io.js';

// screenWords and countingLines live in the start-up module: a phone face shows them too.
export { choresIo, choreLine, countingLines, earnedWords, savingWords, screenWords, turnWords, walletWords, windowWords } from './window-chores-io.js';

/* The chart's words (i18n/<tag>/chores.json): with its code, not in the
 * screens.json every screen loads at start (NFR-2, #327). The line a phone or
 * the menu says (window-chores-io.js) keeps its words there. */
registerCatalog('en', words);
registerCatalogLoaders(import.meta.glob(['../i18n/*/chores.json', '!../i18n/en/**'], { import: 'default' }));

/** The chart's stylesheet (window-chores.css), linked once, and its words in
 *  the screen's language: the chart and the inbox's rows wait for both. */
export const styles = () => Promise.all([lazySheet(sheetUrl), loadCatalogs().catch(() => {})]);

const REFRESH_MS = 60_000;

/** What `points` of this person's are worth, in the house's currency: "$1.20", or '' with no rate. */
export function tradeWorth(person, points, currency) {
  if (!person?.point_value || !currency) return '';
  return formatMoney(points * person.point_value, currency);
}

/** What a row under "Up for grabs" says: whose it was (they are away), or
 *  that it is for anyone (#157) with when it is due, then its points. */
export function grabWords(grab) {
  const points = grab.points ? `+${grab.points}` : '';
  if (!grab.open) return [t('chores.grabs.from', { name: grab.from_name }), points];
  const when = grab.state === 'late' ? t('chores.grabs.late') : windowWords(grab.window);
  return [t('chores.grabs.anyone'), when, points];
}

/** A feeding inside this long of the last one is asked for twice. */
export const FED_RECENTLY_MS = 2 * 3600_000;

/** "Fed at 7:12 AM by Sam", "Fed at 7:12 AM", or "Not fed yet today". With
 *  meal times (#157, core/pets.js) it is about the meal the pet is on now,
 *  and before the first one it says when that is: "Next meal at 6:00 PM". */
export function fedWords(pet, now = new Date()) {
  const { last, waiting, next } = petMeal(pet, now);
  if (!last && waiting && next) {
    const [h, m] = next.split(':').map(Number);
    return t('chores.pets.next', { time: formatTime(new Date(2000, 0, 1, h, m)) });
  }
  if (!last) return t('chores.pets.notFed');
  return last.by_name
    ? t('chores.pets.fedBy', { time: clock(last.at), name: last.by_name })
    : t('chores.pets.fed', { time: clock(last.at) });
}

/** What finishing everything unlocks, as the chart says it. */
export function unlockWords(unlock) {
  if (unlock.state === 'unlocked') {
    if (!unlock.off_at) return t('chores.unlock.on', { name: unlock.name });
    const [h, m] = unlock.off_at.split(':').map(Number);
    return t('chores.unlock.onUntil', { name: unlock.name, time: formatTime(new Date(2000, 0, 1, h, m)) });
  }
  if (unlock.state === 'ended') return t('chores.unlock.ended', { name: unlock.name });
  return t('chores.unlock.locked', { name: unlock.name });
}

/** The chart's longer line: "TV time today: 35 of 60 min used", and with a bedtime (#367)
 *  still to come, "Console time stops at 8:00 PM (bedtime)". */
export function screenLines(allowances = {}) {
  return Object.entries(allowances).flatMap(([kind, a]) => {
    const what = t(`chores.screen.time.${SCREEN_KINDS.has(kind) ? kind : 'other'}`);
    const line = t('chores.screen.line', { what, used: Math.min(a.used, a.allowed), allowed: a.allowed });
    if (!a.bedtime || a.bedtime_up) return [line];
    // When it ends: bedtime, or later when a grown-up added minutes after it.
    const ends = a.ends_at ? new Date(a.ends_at) : null;
    const [h, m] = a.bedtime.split(':').map(Number);
    const at = ends && !Number.isNaN(ends.getTime()) ? ends : new Date(2000, 0, 1, h, m);
    return [line, t('chores.screen.until', { what, time: formatTime(at) })];
  });
}

/** What a grown-up adds from the chart in one go (#364): "TV · +15 min". */
export const MORE_MINUTES = 15;

/** The words for one kind of screen time: short ("TV") or long ("TV time"). */
export function screenKind(kind, long = false) {
  return t(`chores.screen.${long ? 'time' : 'kind'}.${SCREEN_KINDS.has(kind) ? kind : 'other'}`);
}


/** "3 more to go", or that the goal is reached and waits for a grown-up. */
export function goalWords(goal) {
  return goal.reached ? t('chores.goal.reached') : t('chores.goal.toGo', { count: goal.to_go });
}

/** Who reached their goal between two views of the chart: `[{ name, reward }]`. */
export function goalsReached(before, after) {
  if (!before) return [];
  return (after?.people ?? []).filter((person) => {
    const was = before.people?.find((p) => p.id === person.id)?.goal;
    return person.goal?.reached && was && was.reward === person.goal.reward && !was.reached;
  }).map((person) => ({ name: person.name, reward: person.goal.name }));
}

/** "5 days in a row": the small line beside a face. */
export function streakWords(streak) {
  return t('chores.streak.days', { count: streak.days });
}

/** What the chart adds under the points: a day off, the next bonus, or nothing. */
export function streakNote(streak) {
  if (!streak) return '';
  if (streak.day_off) return t('chores.streak.dayOff');
  return streak.next ? t('chores.streak.next', { days: streak.next.days, points: streak.next.points }) : '';
}

const pointsWords = (n) => `${n} ${Math.abs(n) === 1 ? 'point' : 'points'}`;

/** Whose chart opens first: whoever still has the most to do, kids before grown-ups. */
export function firstPerson(people = []) {
  const ranked = [...people].sort((a, b) => (b.kid - a.kid) || (b.due - a.due));
  return ranked[0]?.id ?? null;
}

/** Their color from People (#rrggbb), or null: the ring round their face. */
export function personColour(person) {
  return /^#[0-9a-f]{6}$/i.test(person?.colour ?? '') ? person.colour : null;
}

function face(person) {
  const initial = el('span', { text: firstChars(person.name || '?'), attrs: { ...NAME } });
  const circle = !person.photo_url ? faceCircle([initial])
    // Whole once decoded, never drawn in (UI-STANDARDS MOT-9): the circle holds its place meanwhile.
    : faceCircle([revealWhenDecoded(el('img', {
      // At the size the circle draws (window.css: 2.8em), not as uploaded.
      attrs: { alt: '', decoding: 'async', ...sizedPicture(person.photo_url, 72, person) },
      style: avatarStyle(person),
      on: { error: (event) => event.target.replaceWith(initial) },
    }))]);
  const colour = personColour(person);
  if (colour) circle.style.setProperty('--hd-person-colour', colour);
  return circle;
}

/**
 * The chart's pieces, for a sheet that looks like it (window-inbox.js: the
 * household inbox's rows and its grown-up's PIN). Built here so each class
 * name has one module that makes it (component-names.test.js).
 */
export const chartParts = {
  body: () => el('div', { class: 'hd-chores__body' }),
  empty: (text) => el('p', { class: 'hd-chores__empty', text }),
  list: (children) => el('div', { class: 'hd-chores__list', children }),
  /** A row with the chart's tick: pressed is ticked. */
  row: ({ on = false, name, words = '' }) => el('button', {
    class: ['hd-chores__item', on ? 'is-done' : null],
    attrs: { type: 'button', 'data-control': '', 'aria-pressed': String(on) },
    children: [tick(), rowName(name), Object.assign(rowLevel(), { textContent: words })],
  }),
  /** The PIN pad's frame: what is asked, the dots, the keys, the way out. */
  pin: ({ title, dots, keys, cancel }) => el('div', {
    class: 'hd-chores__pin',
    children: [label(title), dots, el('div', { class: 'hd-chores__keys', children: keys }), chips([cancel])],
  }),
  pinDots: () => el('div', { class: 'hd-chores__pin-dots', attrs: { 'aria-live': 'polite' }, text: ' ' }),
};

/** A step's picture, or null: one of the built-in drawings, or a library photo
 *  (whole once decoded; one that does not load leaves its place empty). */
export function stepPicture(picture, extraClass = null) {
  if (!picture) return null;
  if (picture.icon) {
    const glyph = routineIcon(picture.icon);
    return glyph ? el('span', { class: ['hd-chores__pic', extraClass], attrs: { 'aria-hidden': 'true' }, children: [iconEl(glyph)] }) : null;
  }
  if (!picture.url) return null;
  const holder = el('span', { class: ['hd-chores__pic', 'hd-chores__pic--photo', extraClass], attrs: { 'aria-hidden': 'true' } });
  holder.append(revealWhenDecoded(el('img', {
    attrs: { alt: '', decoding: 'async', src: picture.url },
    on: { error: (event) => event.target.remove() },
  })));
  return holder;
}

/** The step a routine is on: the first not ticked yet, or -1 when all are. */
export function nextStep(routine) {
  return (routine?.steps ?? []).findIndex((step) => !step.done);
}

/** The tick a row carries: a ring, filled when done (drawn in CSS). */
const tick = () => el('span', { class: 'hd-chores__tick', attrs: { 'aria-hidden': 'true' } });

/** A tick a finger just made draws itself (chores.css `[data-just]`, #373); a
 *  tick taken off, or one a repaint draws, simply is. */
export function drawTick(row, done) {
  const ring = row.querySelector('.hd-chores__tick');
  if (!ring) return;
  if (done) ring.dataset.just = '';
  else delete ring.dataset.just;
}

/**
 * The sheet. `io` is the server (choresIo, or a test's stand-in); `say` puts
 * a short line on the glass (the window's note).
 */
export function choresSheet(io = choresIo, { say = () => {} } = {}) {
  let view = null;
  let chosen = null;
  let asking = null; // { reward | trade | swap | check | player | more, person, digits } while the PIN pad is open
  let swapping = null; // { chore } while who takes the turn is being picked
  let trading = null; // { person, digits } while the points to trade are being chosen
  let armedPet = null; // the pet whose second "fed" tap is being waited for
  let picking = false; // while the chosen person's goal is being picked
  let stepping = null; // the routine walked one step at a time, by id
  let money = null; // { currency, wallets: { person: { balance } } }, where this screen may see it
  let paying = null; // { person, digits, method } while a grown-up says what was paid out (#346)
  let gone = false;
  let timer = null;

  const strip = el('div', { class: 'hd-chores__people', attrs: { role: 'tablist', 'aria-label': t('chores.whose') } });
  const body = el('div', { class: 'hd-chores__body' });
  const root = el('div', { class: 'hd-chores', children: [strip, body] });

  const take = (next) => {
    if (gone || !next) return;
    // A goal reached by this tick: one calm line, once.
    for (const reached of goalsReached(view, next)) say(t('chores.goal.cheer', reached));
    if (swapping && !next.people.some((p) => p.chores.some((c) => c.id === swapping.chore.id && c.swap_with?.length))) swapping = null;
    // A write's answer is the chart without who is looking: keep what /today said.
    if (view && next.adult_here === undefined) next.adult_here = view.adult_here;
    view = next;
    if (!view.people.some((p) => p.id === chosen)) chosen = firstPerson(view.people);
    draw();
  };

  const load = async () => {
    try {
      take(await io.today());
    } catch {
      if (!view && !gone) body.replaceChildren(el('p', { class: 'hd-chores__empty', text: t('chores.noAnswer') }));
      return;
    }
    // Asked for only in a house with wallets; a failure keeps what was last shown.
    if (!view?.wallets || !io.wallets) {
      money = null;
      return;
    }
    try {
      money = await io.wallets();
      if (!gone && !asking && !picking && !trading && !swapping && !paying) draw();
    } catch { /* the chart is whole without it */ }
  };

  /** Their wallet, where this screen may see it. */
  const walletOf = (person) => money?.wallets?.[person.id] ?? null;

  /** What their wallet holds; with Allowance money (#346) also what came in
   *  this week and lately, their savings goal, and a grown-up's "Mark paid out". */
  const walletBlock = (person) => {
    const wallet = walletOf(person);
    if (!wallet) return [];
    const cur = money.currency;
    const balance = el('p', { class: 'hd-chores__wallet', text: t('chores.wallet.balance', { amount: formatMoney(wallet.balance, cur) }) });
    if (!view.money) return [balance];
    const recent = (wallet.recent ?? []).map((item) => el('p', { class: 'hd-chores__earned', text: earnedWords(item, cur) }));
    return [
      balance,
      wallet.week ? el('p', { class: 'hd-chores__earned', text: t('chores.money.week', { amount: formatMoney(wallet.week, cur) }) }) : null,
      ...recent,
      wallet.goal ? savingBlock(wallet.goal, cur) : null,
      payChip(person, wallet),
    ].filter(Boolean);
  };

  /** A savings goal (#346): its line and a bar, as a points goal's is drawn. */
  function savingBlock(goal, cur) {
    const name = goal.name ? t('chores.money.goal', { name: isolate(goal.name) }) : t('chores.money.goalUnnamed');
    const fill = el('span', { class: 'hd-chores__bar-fill' });
    fill.style.setProperty('--hd-chores-progress', `${Math.min(100, Math.round((goal.have / goal.amount) * 100))}%`);
    const words = savingWords(goal, cur);
    return el('div', {
      class: ['hd-chores__goal', 'hd-chores__saving', goal.reached ? 'is-reached' : null],
      children: [
        el('div', { class: 'hd-chores__goal-line', children: [
          el('span', { text: name }),
          el('span', { class: 'hd-chores__goal-quiet', text: t('chores.money.goalCount', { have: formatMoney(goal.have, cur), amount: formatMoney(goal.amount, cur) }) }),
        ] }),
        el('div', {
          class: 'hd-chores__bar',
          attrs: { role: 'progressbar', 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': String(goal.amount), 'aria-valuenow': String(goal.have), 'aria-valuetext': words },
          children: [fill],
        }),
        goal.reached ? el('p', { class: 'hd-chores__goal-words', text: words }) : null,
      ].filter(Boolean),
    });
  }

  /** "Mark paid out", for a grown-up: never on a child's own phone, nor with nothing owed. */
  function payChip(person, wallet) {
    if (view.kid_here || wallet.balance <= 0) return null;
    const node = chip(t('chores.pay.button'), () => { paying = { person, digits: '', method: 'cash' }; draw(); });
    return chips([node]);
  }

  /* One tap, one tick. The redraw after the first tap of a double tap puts a
   * new row under the finger, and its second tap took the tick back off (the
   * kitchen's dishes, 2026-11-27; UI-STANDARDS RESP-6). A row pressed again
   * within this long of its last press is the same press. */
  const REPEAT_MS = 600;
  const lastPress = new Map();
  const fresh = (key, now = Date.now()) => {
    const before = lastPress.get(key) ?? 0;
    lastPress.set(key, now);
    return now - before >= REPEAT_MS;
  };

  /** Show the change at once; the server's view replaces it, or a refusal puts it back. */
  async function act(node, call, failText) {
    node.classList.add('is-pending');
    try {
      take(await call());
      return true;
    } catch (error) {
      node.classList.remove('is-pending');
      say(error?.message && error.status < 500 ? error.message : failText);
      draw();
      return false;
    }
  }

  function choreRow(chore) {
    const done = chore.state === 'done';
    const doneWords = chore.for_name ? t('chores.done.for', { name: chore.for_name }) : 'Done';
    const level = Object.assign(rowLevel(), { textContent: done ? doneWords : choreLine(chore, view.money ? view.currency : null) });
    const node = el('button', {
      class: ['hd-chores__item', done ? 'is-done' : null, chore.state === 'late' ? 'is-late' : null,
        chore.state === 'later' ? 'is-later' : null],
      attrs: { type: 'button', 'data-control': '', 'aria-pressed': String(done) },
      children: [tick(), rowName(chore.name), level],
    });
    node.addEventListener('click', () => {
      if (!fresh(`chore:${chore.id}`)) return;
      node.classList.toggle('is-done', !done);
      drawTick(node, !done);
      void act(node, () => io.done(chore.id, !done), t('chores.notSaved'));
    });
    return node;
  }

  function routineBlock(routine) {
    const steps = routine.steps.map((step, index) => {
      const node = el('button', {
        class: ['hd-chores__item', 'hd-chores__item--step', step.done ? 'is-done' : null],
        attrs: { type: 'button', 'data-control': '', 'aria-pressed': String(step.done) },
        children: [tick(), el('span', { class: 'hd-chores__num', text: String(index + 1) }), stepPicture(step.picture), rowName(step.text)].filter(Boolean),
      });
      node.addEventListener('click', () => {
        if (!fresh(`step:${routine.id}:${index}`)) return;
        node.classList.toggle('is-done', !step.done);
        drawTick(node, !step.done);
        void act(node, () => io.step(routine.id, index, !step.done), t('chores.notSaved'));
      });
      return node;
    });
    const said = routine.done ? t('chores.allDone') : routine.waiting ? t('chores.homework.waiting')
      : [windowWords(routine.window), routine.points ? `+${routine.points}` : ''].filter(Boolean).join(' · ');
    // Homework a grown-up checks (#136): every subject ticked, then their OK.
    const check = routine.waiting
      ? chips([chip(t('chores.homework.check'), (event) => {
        if (view.adult_here) return void act(event.currentTarget, () => io.check(routine.id), t('chores.notSaved'));
        asking = { check: routine, person: view.people.find((p) => p.id === chosen), digits: '' };
        draw();
      }, { solid: true })])
      : null;
    // One step at a time (#136): a way in, above the rows, until it is done.
    const at = nextStep(routine);
    const start = routine.one_at_a_time && !routine.done && at >= 0
      ? chips([chip(t(at === 0 ? 'chores.routine.start' : 'chores.routine.resume', { name: isolate(routine.name), step: at + 1 }),
        () => { stepping = routine.id; draw(); }, { solid: true })])
      : null;
    return el('div', {
      class: ['hd-chores__routine', routine.done ? 'is-done' : null],
      children: [label(said ? `${isolate(routine.name)} · ${said}` : routine.name), start, check, el('div', { class: 'hd-chores__list', children: steps })].filter(Boolean),
    });
  }

  /** One step of a routine, large: its picture, its words, one Done. */
  function stepper(routine) {
    const index = nextStep(routine);
    const step = routine.steps[index];
    const done = chip(t('chores.routine.done'), () => {
      if (!fresh(`stepper:${routine.id}:${index}`)) return;
      const last = routine.steps.filter((s) => !s.done).length === 1;
      void act(node, () => io.step(routine.id, index, true), t('chores.notSaved')).then((ok) => {
        if (ok && last && !gone) say(t('chores.routine.finished', { name: isolate(routine.name) }));
      });
    }, { solid: true });
    done.classList.add('hd-chores__step-done');
    const node = el('div', {
      class: 'hd-chores__stepper',
      children: [
        label(t('chores.routine.count', { name: isolate(routine.name), step: index + 1, total: routine.steps.length })),
        stepPicture(step.picture, 'hd-chores__pic--big'),
        el('p', { class: 'hd-chores__step-text', text: step.text, attrs: { ...NAME, 'aria-live': 'polite' } }),
        done,
        chips([chip(t('chores.routine.all'), () => { stepping = null; draw(); })]),
      ].filter(Boolean),
    });
    return node;
  }

  /** A chore up for grabs (an away person's, or one for anyone), offered to
   *  the face that is chosen: a tap claims it. */
  function grabRow(grab, person) {
    const said = grabWords(grab);
    const level = Object.assign(rowLevel(), { textContent: said.filter(Boolean).join(' · ') });
    const node = el('button', {
      class: ['hd-chores__item', 'hd-chores__item--grab'],
      attrs: { type: 'button', 'data-control': '', 'aria-pressed': 'false' },
      children: [tick(), rowName(grab.name), level],
    });
    node.addEventListener('click', () => {
      if (!fresh(`grab:${grab.id}`)) return;
      node.classList.add('is-done');
      void act(node, () => io.claim(grab.id, person.id), t('chores.notSaved')).then((ok) => {
        if (ok && !gone) say(t('chores.grabs.claimed', { name: person.name, chore: grab.name }));
      });
    });
    return node;
  }

  /** A pet's "fed" row: when and by whom; a tap records a feeding by the chosen face. */
  function petRow(pet, person) {
    // The last feeding of all (a second one soon after it is asked for twice),
    // and whether the meal it is on now is fed (the tick).
    const last = pet.fed?.[pet.fed.length - 1];
    const level = Object.assign(rowLevel(), { textContent: fedWords(pet) });
    const node = el('button', {
      class: ['hd-chores__item', 'hd-chores__pet', petMeal(pet).fed ? 'is-done' : null],
      attrs: { type: 'button', 'data-control': '', 'aria-label': `${t('chores.pets.feed', { name: pet.name })}. ${fedWords(pet)}` },
      children: [tick(), rowName(pet.name), level],
    });
    const feed = (again) => act(node, () => io.fed(pet.id, person?.id ?? null, again), t('chores.notSaved'));
    node.addEventListener('click', () => {
      if (!fresh(`pet:${pet.id}`)) return;
      const recent = last && Date.now() - new Date(last.at).getTime() < FED_RECENTLY_MS;
      if (!recent) return void feed(false);
      // Fed a moment ago: say so, and feed again only on a second tap.
      if (armedPet === pet.id) {
        armedPet = null;
        return void feed(true);
      }
      armedPet = pet.id;
      level.textContent = t('chores.pets.again', { words: fedWords(pet) });
      node.classList.add('is-armed');
      setTimeout(() => {
        if (armedPet !== pet.id) return;
        armedPet = null;
        if (!gone) draw();
      }, 4000);
    });
    return node;
  }

  function petsBlock(person) {
    if (!view.pets?.length) return [];
    return [label(t('chores.pets.title')), el('div', { class: 'hd-chores__list', children: view.pets.map((pet) => petRow(pet, person)) })];
  }

  const rewardsFor = (person) => (view.rewards ?? []).filter((r) => !r.people?.length || r.people.includes(person.id));

  /** Their goal: its name, a bar, and how far there is to go. Or the way to pick one. */
  function goalBlock(person) {
    const goal = person.goal;
    if (!goal) {
      if (!view.pick_goals || !rewardsFor(person).length) return null;
      return chips([chip(t('chores.goal.choose'), () => { picking = true; draw(); })]);
    }
    const name = t('chores.goal.label', { name: isolate(goal.name) });
    const fill = el('span', { class: 'hd-chores__bar-fill' });
    fill.style.setProperty('--hd-chores-progress', `${Math.round((goal.have / goal.cost) * 100)}%`);
    return el('div', {
      class: ['hd-chores__goal', goal.reached ? 'is-reached' : null],
      children: [
        el('div', { class: 'hd-chores__goal-line', children: [
          el('span', { text: name }),
          el('span', { class: 'hd-chores__goal-quiet', text: t('chores.goal.count', { have: goal.have, cost: goal.cost }) }),
        ] }),
        el('div', {
          class: 'hd-chores__bar',
          attrs: { role: 'progressbar', 'aria-label': name, 'aria-valuemin': '0', 'aria-valuemax': String(goal.cost), 'aria-valuenow': String(goal.have), 'aria-valuetext': goalWords(goal) },
          children: [fill],
        }),
        el('div', { class: 'hd-chores__goal-line', children: [
          el('span', { class: 'hd-chores__goal-words', text: goalWords(goal) }),
          chip(t('chores.goal.change'), () => { picking = true; draw(); }),
        ] }),
      ],
    });
  }

  /** Picking the goal: their rewards, one tap each; nothing is spent by it. */
  function goalPicker(person) {
    const set = (rewardId) => {
      picking = false;
      void act(el('span'), () => io.goal(person.id, rewardId), t('chores.notSaved'));
    };
    return [
      label(t('chores.goal.pickTitle', { name: isolate(person.name) })),
      chips(rewardsFor(person).map((reward) => {
        const node = chip(`${isolate(reward.name)} · ${reward.cost}`, () => set(reward.id));
        node.classList.add('hd-chores__reward');
        node.classList.toggle('is-goal', person.goal?.reward === reward.id);
        return node;
      })),
      chips([
        person.goal ? chip(t('chores.goal.none'), () => set(null)) : null,
        chip(t('chores.goal.cancel'), () => { picking = false; draw(); }),
      ]),
    ];
  }

  function rewardChips(person) {
    const theirs = rewardsFor(person);
    if (!theirs.length) return null;
    return chips(theirs.map((reward) => {
      const node = chip(`${isolate(reward.name)} · ${reward.cost}`, () => {
        if (person.points < reward.cost) return say(`${pointsWords(reward.cost - person.points)} to go`);
        if (view.adult_here) return confirmSpend(node, reward, person);
        asking = { reward, person, digits: '' };
        draw();
      });
      node.classList.add('hd-chores__reward');
      node.classList.toggle('is-short', person.points < reward.cost);
      // The one they saved for, once it is reached: where the grown-up taps.
      node.classList.toggle('is-goal', Boolean(person.goal?.reached) && person.goal.reward === reward.id);
      return node;
    }));
  }

  /** On a grown-up's own phone: a second tap is the approval. */
  function confirmSpend(node, reward, person) {
    if (node.classList.contains('is-armed')) {
      node.classList.remove('is-armed');
      void act(node, () => io.redeem(reward.id, person.id), t('chores.failed')).then((ok) => {
        if (ok && !gone) say(`${isolate(reward.name)} for ${isolate(person.name)}`);
      });
      return;
    }
    node.classList.add('is-armed');
    node.querySelector('span').textContent = t('chores.tapSpend', { cost: String(reward.cost) });
    setTimeout(() => {
      if (!node.classList.contains('is-armed')) return;
      node.classList.remove('is-armed');
      node.querySelector('span').textContent = `${isolate(reward.name)} · ${reward.cost}`;
    }, 4000);
  }

  const swapWords = ({ chore, to }, person) => ({ chore: isolate(chore.name), name: isolate(to.name), other: isolate(person.name) });

  /** A turn swapped: the chart again, and a line that says who does what. */
  function swapped(next, swap, person) {
    asking = null;
    swapping = null;
    take(next);
    if (!gone) say(t('chores.swap.done', swapWords(swap, person)));
  }

  /** "Swap turn" for each of their chores that goes round and is not done yet. */
  function swapChips(person) {
    const theirs = person.chores.filter((chore) => chore.state !== 'done' && chore.swap_with?.length);
    if (!theirs.length) return null;
    return chips(theirs.map((chore) => chip(t('chores.swap.button', { name: isolate(chore.name) }), () => {
      swapping = { chore };
      draw();
    })));
  }

  /** Who takes this turn: the others it goes round, one tap each, then a grown-up. */
  function swapPicker(person) {
    const { chore } = swapping;
    const pick = (to, node) => {
      const swap = { chore, to };
      if (!view.adult_here) {
        asking = { swap, person, digits: '' };
        swapping = null;
        return draw();
      }
      // A grown-up's own phone: this tap is the approval.
      node.classList.add('is-pending');
      io.swap(chore.id, to.id).then((next) => swapped(next, swap, person), (error) => {
        if (gone) return;
        node.classList.remove('is-pending');
        say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
      });
    };
    return [
      label(t('chores.swap.title', { chore: isolate(chore.name) })),
      chips(chore.swap_with.map((to) => {
        const node = chip(isolate(to.name), () => pick(to, node));
        return node;
      })),
      chips([chip(t('chores.swap.cancel'), () => { swapping = null; draw(); })]),
    ];
  }

  /** Paid out (#346): the chart again, a line that says so, and the wallet read again. */
  function paidOut(next, person, amount, method) {
    asking = null;
    paying = null;
    take(next);
    if (gone) return;
    say(t('chores.pay.done', { name: isolate(person.name), amount: formatMoney(amount, money?.currency ?? view.currency), method }));
    void load();
  }

  /** How much was handed over, cash or a transfer, then a grown-up: their PIN on a wall. */
  function payPad() {
    const { person } = paying;
    const cur = money?.currency ?? view.currency;
    const owed = walletOf(person)?.balance ?? 0;
    // Nothing typed: all that is owed.
    const amount = () => (paying.digits ? Number(paying.digits) : owed);
    const shown = el('p', { class: 'hd-chores__trade-worth', attrs: { 'aria-live': 'polite' } });
    const show = () => { shown.textContent = formatMoney(amount(), cur); };
    show();
    const press = (key) => {
      if (key === 'back') paying.digits = paying.digits.slice(0, -1);
      else if (paying.digits.length < 9) paying.digits = String(Number(paying.digits + key));
      if (paying.digits === '0') paying.digits = '';
      show();
    };
    const methods = ['cash', 'transfer'].map((method) => {
      const node = chip(t(method === 'transfer' ? 'chores.pay.transfer' : 'chores.pay.cash'), () => {
        paying.method = method;
        for (const other of methods) other.setAttribute('aria-pressed', String(other === node));
      });
      node.classList.add('hd-chores__method');
      node.setAttribute('aria-pressed', String(paying.method === method));
      return node;
    });
    const next = () => {
      const paid = amount();
      if (paid <= 0) return say(t('chores.pay.none'));
      if (paid > owed) return say(t('chores.pay.tooMuch', { amount: formatMoney(owed, cur) }));
      const whole = paid === owed ? null : paid;
      if (!view.adult_here) {
        asking = { pay: { amount: whole, shown: paid, method: paying.method }, person, digits: '' };
        paying = null;
        return draw();
      }
      // A grown-up's own phone: this tap is the approval.
      pad.classList.add('is-pending');
      io.paid(person.id, whole, paying.method).then((answer) => paidOut(answer, person, paid, paying.method), (error) => {
        if (gone) return;
        pad.classList.remove('is-pending');
        say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
      });
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].map((key) => {
      if (key === 'back') return chip(null, () => press('back'), { iconName: 'backspace', label: t('chores.pay.delete') });
      if (key === 'ok') return chip(t(view.adult_here ? 'chores.pay.do' : 'chores.pay.next'), next, { solid: true });
      return chip(key, () => press(key));
    });
    const pad = el('div', {
      class: 'hd-chores__pin',
      children: [
        label(t('chores.pay.title', { name: isolate(person.name), amount: formatMoney(owed, cur) })),
        shown,
        // Third, as on every pad: a short wide glass puts the keys beside the rest.
        el('div', { class: 'hd-chores__keys', children: keys }),
        chips(methods),
        el('p', { class: 'hd-chores__earned', text: t('chores.pay.record') }),
        chips([
          chip(t('chores.pay.all', { amount: formatMoney(owed, cur) }), () => { paying.digits = ''; show(); }),
          chip(t('chores.pay.cancel'), () => { paying = null; draw(); }),
        ]),
      ],
    });
    return pad;
  }

  const tradeWords = (person, points) => ({ name: isolate(person.name), points, amount: tradeWorth(person, points, view.currency) });

  /** Points traded: the chart again, a line that says so, and the wallet read again. */
  function traded(next, person, points) {
    asking = null;
    trading = null;
    take(next);
    if (gone) return;
    say(t('chores.trade.done', tradeWords(person, points)));
    void load();
  }

  /** How many points to trade: a keypad, what they are worth, then a grown-up. */
  function tradePad() {
    const { person } = trading;
    const count = () => Number(trading.digits || '0');
    const worth = el('p', { class: 'hd-chores__trade-worth', attrs: { 'aria-live': 'polite' } });
    const show = () => {
      worth.textContent = count() ? t('chores.trade.worth', { points: count(), amount: tradeWorth(person, count(), view.currency) }) : t('chores.trade.none');
    };
    show();
    const press = (key) => {
      if (key === 'back') trading.digits = trading.digits.slice(0, -1);
      else if (trading.digits.length < 6) trading.digits = String(Number(trading.digits + key));
      if (trading.digits === '0') trading.digits = '';
      show();
    };
    const next = () => {
      const points = count();
      if (!points) return say(t('chores.trade.none'));
      if (points > person.points) return say(t('chores.trade.tooMany', { name: isolate(person.name), count: person.points }));
      if (!view.adult_here) {
        asking = { trade: points, person, digits: '' };
        trading = null;
        return draw();
      }
      // A grown-up's own phone: this tap is the approval.
      pad.classList.add('is-pending');
      io.trade(person.id, points).then((answer) => traded(answer, person, points), (error) => {
        if (gone) return;
        pad.classList.remove('is-pending');
        say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
      });
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].map((key) => {
      if (key === 'back') return chip(null, () => press('back'), { iconName: 'backspace', label: t('chores.trade.delete') });
      if (key === 'ok') return chip(t(view.adult_here ? 'chores.trade.do' : 'chores.trade.next'), next, { solid: true });
      return chip(key, () => press(key));
    });
    const pad = el('div', {
      class: 'hd-chores__pin',
      children: [
        label(t('chores.trade.title', { name: isolate(person.name), count: person.points })),
        worth,
        el('div', { class: 'hd-chores__keys', children: keys }),
        chips([
          chip(t('chores.trade.all', { count: person.points }), () => { trading.digits = String(person.points); show(); }),
          chip(t('chores.trade.cancel'), () => { trading = null; draw(); }),
        ]),
      ],
    });
    return pad;
  }

  /** On a wall: a grown-up's PIN, typed here, checked by the server. For a
   *  reward, or for points traded for money. */
  function pinPad() {
    const { reward, trade, swap, check, player, more, pay, net, person } = asking;
    const shown = el('div', { class: 'hd-chores__pin-dots', attrs: { 'aria-live': 'polite' }, text: '•'.repeat(asking.digits.length) || ' ' });
    const press = (key) => {
      if (key === 'back') asking.digits = asking.digits.slice(0, -1);
      else if (asking.digits.length < 12) asking.digits += key;
      shown.textContent = '•'.repeat(asking.digits.length) || ' ';
    };
    const send = () => {
      const pin = asking.digits;
      if (pin.length < 4) return say('A PIN is at least four digits');
      const pad = root.querySelector('.hd-chores__pin');
      pad?.classList.add('is-pending');
      const call = net ? io.internet(person.id, net, pin) : pay ? io.paid(person.id, pay.amount, pay.method, pin) : more ? io.more(person.id, more, pin, MORE_MINUTES) : player ? io.player(player.id, person.id, pin) : check ? io.check(check.id, pin) : swap ? io.swap(swap.chore.id, swap.to.id, pin)
        : trade ? io.trade(person.id, trade, pin) : io.redeem(reward.id, person.id, pin);
      call.then((next) => {
        if (net) return netDone(next, net, person);
        if (pay) return paidOut(next, person, pay.shown, pay.method);
        if (more) return added(next, more, person);
        if (player) return playing(next, player, person);
        if (check) {
          asking = null;
          take(next);
          if (!gone) say(t('chores.homework.checked', { name: isolate(check.name), person: isolate(person?.name ?? '') }));
          return undefined;
        }
        if (swap) return swapped(next, swap, person);
        if (trade) return traded(next, person, trade);
        asking = null;
        take(next);
        if (!gone) say(`${isolate(reward.name)} for ${isolate(person.name)}`);
      }, (error) => {
        if (gone) return;
        // A wrong PIN keeps the pad, emptied; anything else closes it.
        asking = error?.code === 'pin_wrong' ? { reward, trade, swap, check, player, more, pay, net, person, digits: '' } : null;
        say(pinRefusalWords(error, error?.message && error.status < 500 ? error.message : t('chores.failed')));
        draw();
      });
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].map((key) => {
      if (key === 'back') return chip(null, () => press('back'), { iconName: 'backspace', label: 'Delete' });
      if (key === 'ok') return chip(net ? t(net === 'pause' ? 'chores.internet.pauseDo' : 'chores.internet.resumeDo') : pay ? t('chores.pay.do') : more ? t('chores.screen.moreDo') : player ? t('chores.console.do') : check ? t('chores.homework.do') : swap ? t('chores.swap.do') : trade ? t('chores.trade.do') : 'Spend', send, { solid: true });
      return chip(key, () => press(key));
    });
    return el('div', {
      class: 'hd-chores__pin',
      children: [
        label(net ? t(net === 'pause' ? 'chores.internet.pausePin' : 'chores.internet.resumePin', { name: isolate(person.name) })
          : pay ? t('chores.pay.pin', { name: isolate(person.name), amount: formatMoney(pay.shown, money?.currency ?? view.currency), method: pay.method })
          : more ? t('chores.screen.morePin', { count: MORE_MINUTES, what: screenKind(more, true), name: isolate(person.name) })
          : player ? t('chores.console.pin', { name: isolate(person.name), console: isolate(player.name) })
          : check ? t('chores.homework.pin', { name: isolate(check.name), person: isolate(person?.name ?? '') })
          : swap ? t('chores.swap.pin', swapWords(swap, person))
          : trade ? t('chores.trade.pin', tradeWords(person, trade)) : `${isolate(reward.name)} for ${isolate(person.name)} — a grown-up's PIN`),
        shown,
        el('div', { class: 'hd-chores__keys', children: keys }),
        chips([chip('Cancel', () => { asking = null; draw(); })]),
      ],
    });
  }

  /** Minutes of `kind` added for `person`: the chart again and a line that says so. */
  function added(next, kind, person) {
    asking = null;
    take(next);
    if (!gone) say(t('chores.screen.added', { count: MORE_MINUTES, what: screenKind(kind, true), name: isolate(person.name) }));
  }

  /** "TV · +15 min", a kind each, for a grown-up (#364): a tap on their own phone, their PIN on a
   *  wall. Never on a kid's own phone. */
  function moreChips(person) {
    const kinds = Object.keys(person.allowances ?? {});
    if (view.kid_here || !kinds.length) return null;
    return chips(kinds.map((kind) => {
      const node = chip(t('chores.screen.more', { what: screenKind(kind), count: MORE_MINUTES }), () => {
        if (!view.adult_here) {
          asking = { more: kind, person, digits: '' };
          return draw();
        }
        node.classList.add('is-pending');
        io.more(person.id, kind, null, MORE_MINUTES).then((next) => added(next, kind, person), (error) => {
          if (gone) return;
          node.classList.remove('is-pending');
          say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
        });
        return undefined;
      });
      return node;
    }));
  }

  /** `person`'s internet paused or resumed (#345): the chart again and a line that says so. */
  function netDone(next, action, person) {
    asking = null;
    take(next);
    if (gone) return;
    const now = next?.people?.find((p) => p.id === person.id)?.internet;
    const name = isolate(person.name);
    if (action === 'pause') say(t('chores.internet.pausedDone', { name }));
    else say(t(now?.blocked ? 'chores.internet.resumedOver' : 'chores.internet.resumedDone', { name }));
  }

  /** A kid's internet (#345): paused (until when) or off now, and for a grown-up "Pause
   *  internet" or "Resume internet": a tap on their own phone, their PIN on a wall. Never on a
   *  kid's own phone. */
  function internetBlock(person) {
    const net = person.internet;
    if (!net) return [];
    const line = net.paused
      ? (net.until ? t('chores.internet.pausedUntil', { time: clock(net.until) }) : t('chores.internet.paused'))
      : net.blocked ? t('chores.internet.off') : null;
    const lines = line ? [el('p', { class: 'hd-chores__screen-line', text: line })] : [];
    if (view.kid_here || !net.blocks) return lines;
    const action = net.paused ? 'resume' : 'pause';
    const node = chip(t(action === 'pause' ? 'chores.internet.pause' : 'chores.internet.resume'), () => {
      if (!view.adult_here) {
        asking = { net: action, person, digits: '' };
        return draw();
      }
      node.classList.add('is-pending');
      io.internet(person.id, action).then((next) => netDone(next, action, person), (error) => {
        if (gone) return;
        node.classList.remove('is-pending');
        say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
      });
      return undefined;
    });
    return [...lines, chips([node])];
  }

  /** A console (`box`) now played by `person`: the chart again and a line that says so. */
  function playing(next, box, person) {
    asking = null;
    take(next);
    if (!gone) say(t('chores.console.done', { name: isolate(person.name), console: isolate(box.name) }));
  }

  /** "Who's playing?": each console, who has it, and a chip to make it this person. */
  function consoleBlock(person) {
    const consoles = view.consoles ?? [];
    if (!consoles.length) return [];
    const pick = (box, node) => {
      if (!person.kid && !view.adult_here) {
        asking = { player: box, person, digits: '' };
        return draw();
      }
      node.classList.add('is-pending');
      io.player(box.id, person.id).then((next) => playing(next, box, person), (error) => {
        if (gone) return;
        node.classList.remove('is-pending');
        say(error?.message && error.status < 500 ? error.message : t('chores.notSaved'));
      });
      return undefined;
    };
    const lines = consoles.map((box) => el('p', {
      class: 'hd-chores__screen-line',
      text: box.player_name
        ? t('chores.console.playing', { console: isolate(box.name), name: isolate(box.player_name) })
        : t('chores.console.nobody', { console: isolate(box.name) }),
    }));
    const theirs = consoles.filter((box) => box.player !== person.id);
    const picks = theirs.length ? chips(theirs.map((box) => {
      const node = chip(t('chores.console.me', { name: isolate(person.name), console: isolate(box.name) }), () => pick(box, node));
      return node;
    })) : null;
    return [label(t('chores.console.title')), ...lines, picks].filter(Boolean);
  }

  /** "Trade points for money", for a person whose points have a worth and who has some. */
  function tradeChip(person) {
    if (!person.point_value || !view.currency || person.points < 1) return null;
    const node = chip(t('chores.trade.button'), () => { trading = { person, digits: '' }; draw(); });
    node.classList.add('hd-chores__trade');
    return node;
  }

  function draw() {
    if (!view) return;
    // Whose chart, as faces: one who joins the chart fans out from beside
    // the face before it, rather than the row redrawing round them (#373).
    replaceKeyed(strip, view.people.map((person) => el('button', {
      class: ['hd-chores__person', person.id === chosen ? 'is-chosen' : null],
      attrs: { type: 'button', role: 'tab', 'data-control': '', 'aria-selected': String(person.id === chosen), 'data-key': String(person.id) },
      children: [face(person), el('span', { class: 'hd-chores__who', children: [
        el('b', { text: person.name, attrs: { ...NAME } }),
        el('span', { text: person.due ? t('chores.due', { count: person.due }) : t('chores.allDone') }),
        person.streak ? el('span', { class: 'hd-chores__streak', text: streakWords(person.streak) }) : null,
        ...screenWords(person.allowances).map((text) => el('span', { class: 'hd-chores__screen', text })),
        // Their balance under their face (#346), where this screen may see it.
        view.money && walletOf(person) ? el('span', { class: 'hd-chores__purse', text: formatMoney(walletOf(person).balance, money.currency) }) : null,
      ].filter(Boolean) })],
      on: { click: () => { chosen = person.id; asking = null; trading = null; picking = false; stepping = null; swapping = null; paying = null; draw(); } },
    })), { enter: 'fan' });
    const person = view.people.find((p) => p.id === chosen);
    if (!person) {
      body.replaceChildren(el('p', { class: 'hd-chores__empty', text: t('chores.none') }), ...petsBlock(null));
      return;
    }
    if (asking) {
      body.replaceChildren(pinPad());
      return;
    }
    if (paying) {
      paying.person = person;
      body.replaceChildren(payPad());
      return;
    }
    if (trading) {
      // The chart's own copy of this person: their points as they are now.
      trading.person = person;
      body.replaceChildren(tradePad());
      return;
    }
    if (picking) {
      body.replaceChildren(...goalPicker(person));
      return;
    }
    if (swapping) {
      // The chart's own copy of the chore: who it can go to as things are now.
      swapping.chore = person.chores.find((c) => c.id === swapping.chore.id) ?? swapping.chore;
      body.replaceChildren(...swapPicker(person));
      return;
    }
    // Walking a routine: this person's, still due today and not finished; else the chart.
    const walked = stepping ? person.routines.find((r) => r.id === stepping && !r.done && nextStep(r) >= 0) : null;
    if (walked) {
      body.replaceChildren(stepper(walked));
      return;
    }
    stepping = null;
    const chores = person.chores.length
      ? el('div', { class: 'hd-chores__list', children: person.chores.map(choreRow) })
      : null;
    const allDone = person.chores.length > 0 && person.due === 0;
    const trade = tradeChip(person);
    const rewards = rewardChips(person);
    if (rewards && trade) rewards.append(trade);
    const spend = rewards ?? (trade ? chips([trade]) : null);
    const grabs = person.grabs?.length
      ? el('div', { class: 'hd-chores__list', children: person.grabs.map((grab) => grabRow(grab, person)) })
      : null;
    const unlocks = (person.unlocks ?? []).map((unlock) => el('p', {
      class: ['hd-chores__unlock', `is-${unlock.state}`], text: unlockWords(unlock),
    }));
    body.replaceChildren(...[
      el('div', { class: 'hd-chores__total', children: [
        el('span', { class: 'hd-chores__points', text: String(person.points) }),
        el('span', { text: person.points === 1 ? 'point' : 'points' }),
        allDone ? el('span', { class: 'hd-chores__cheer', text: t('chores.everythingDone') }) : null,
      ].filter(Boolean) }),
      streakNote(person.streak) ? el('p', { class: 'hd-chores__streak-note', text: streakNote(person.streak) }) : null,
      ...walletBlock(person),
      ...screenLines(person.allowances).map((text) => el('p', { class: 'hd-chores__screen-line', text })),
      ...countingLines(view, person.id).map((text) => el('p', { class: 'hd-chores__screen-line', text })),
      moreChips(person),
      ...internetBlock(person),
      goalBlock(person),
      chores ? label('Today') : null,
      chores,
      swapChips(person),
      ...person.routines.map(routineBlock),
      !chores && !person.routines.length ? el('p', { class: 'hd-chores__empty', text: t('chores.nothingToday') }) : null,
      ...unlocks,
      grabs ? label(t('chores.grabs.title')) : null,
      grabs,
      ...petsBlock(person),
      ...consoleBlock(person),
      spend ? label(t('chores.spendPoints')) : null,
      spend,
    ].filter(Boolean));
  }

  return {
    title: 'Chores',
    icon: 'checkboxMarked',
    wide: true,
    sections: [root],
    start: () => {
      void load();
      timer = setInterval(() => { if (!asking && !picking && !trading && !swapping && !paying) void load(); }, REFRESH_MS);
    },
    paint: () => {},
    destroy: () => {
      gone = true;
      clearInterval(timer);
    },
  };
}
