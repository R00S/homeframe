/**
 * Household trivia's two views (backend games/trivia.py): the question, the
 * four answers and the clock on the shared screen; four buttons and the same
 * clock on each phone. The clock is the seconds left and a bar that empties.
 * A household question is said here from its kind (`games.trivia.q.<kind>`);
 * its answers are the house's own names, or month numbers said as months. A
 * general question (`kind` "general") comes with its own text, in its own
 * language (`lang`), and the question set's credit, shown under it: the set is
 * CC BY-SA 4.0, which asks for the source and the license wherever it shows.
 */

import { el } from '../../core/dom.js';
import { formatDate, formatNumber, t } from '../../core/i18n.js';
import { MARKS, face } from './parts.js';
import * as hg from './parts.js';

const KINDS = new Set(['mostLights', 'lightsIn', 'mostChores', 'choresBy', 'mostPoints', 'birthdayMonth',
  'nextBirthday', 'roomCount']);

/** The question in the screen's words; '' for a kind this screen does not know. */
export function questionText(q) {
  if (q?.kind === 'general') return typeof q.text === 'string' ? q.text : '';
  if (!q || !KINDS.has(q.kind)) return '';
  return t(`games.trivia.q.${q.kind}`, q.params ?? {});
}

/** A general question's language, for its text and answers ('' for the screen's own). */
const langOf = (q) => (q?.kind === 'general' && typeof q.lang === 'string' ? q.lang : null);

/** Where a general question came from, in the screen's words; null for a household one. */
export function credit(q) {
  const c = q?.kind === 'general' ? q.credit : null;
  if (!c) return null;
  return hg.note('p', { class: 'hd-games__credit', attrs: { dir: 'auto' }, text: t('games.trivia.credit', {
    source: c.source ?? '', site: String(c.url ?? '').replace(/^https?:\/\//, ''), license: c.license ?? '',
  }) });
}

/** An answer as it is shown: a month by its name, a number in the screen's digits. */
export function answerText(q, option) {
  if (q.months) return formatDate(new Date(2024, Number(option) - 1, 15), { month: 'long' });
  return typeof option === 'number' ? formatNumber(option) : String(option);
}

/** The four answers: a list on the shared screen, buttons on a phone
 *  (`onPick`); `text` says an answer (photos.js says years its own way). */
export function answers(q, { mine = null, onPick = null, text = answerText } = {}) {
  return hg.options(onPick ? 'div' : 'ol', {
    attrs: { role: onPick ? 'group' : null },
    children: q.options.map((option, i) => {
      const cls = ['hd-games__option', `is-mark${i}`,
        q.answer === i ? 'is-right' : null,
        q.answer !== undefined && q.answer !== i ? 'is-faded' : null,
        mine === i ? 'is-mine' : null];
      const children = [
        el('span', { class: 'hd-games__mark', attrs: { 'aria-hidden': 'true' }, text: MARKS[i] }),
        el('span', { class: 'hd-games__answer', attrs: { dir: 'auto', lang: langOf(q) }, text: text(q, option) }),
      ];
      if (!onPick) return el('li', { class: cls, children });
      return el('button', {
        class: cls, attrs: { type: 'button', disabled: mine !== null || q.answer !== undefined },
        dataset: { choice: i }, children, on: { click: () => onPick(i) },
      });
    }),
  });
}

/** The time to answer: the seconds left, and a bar that empties over the
 *  question's `total` (photos.js uses it too). Low in its last five seconds. */
export function timer(q) {
  const total = Number(q.total) > 0 ? Number(q.total) : 20;
  const left = Math.max(0, Math.min(total, Number(q.left) || 0));
  return hg.clock('div', { class: left <= 5 ? 'is-low' : null, attrs: { role: 'timer' }, children: [
    el('span', { class: 'hd-games__seconds', text: t('games.trivia.left', { seconds: left }) }),
    el('span', { class: 'hd-games__bar', attrs: { 'aria-hidden': 'true' }, children: [
      el('span', { class: 'hd-games__fill', style: { width: `${Math.round((100 * left) / total)}%` } }),
    ] }),
  ] });
}

export function shared(view, ctx) {
  const q = view?.q;
  if (!q) return hg.trivia('div');
  const total = (ctx.session.players ?? []).length;
  const head = hg.head('div', { children: [
    hg.sub('span', { text: t('games.trivia.question', { n: q.n, of: q.of }) }),
  ] });
  const who = view.phase === 'reveal'
    ? hg.chips('ul', { children: (ctx.session.players ?? []).map((p) => hg.chip('li', {
      class: view.gained?.[p.id] ? 'is-right' : null,
      children: [face(p), el('span', { attrs: { dir: 'auto' }, text: p.name }),
        view.gained?.[p.id] ? el('b', { text: `+${formatNumber(view.gained[p.id])}` }) : null],
    })) })
    : hg.sub('p', { text: t('games.trivia.answered', { count: view.answered?.length ?? 0, total }) });
  return hg.trivia('div', { children: [
    head,
    view.phase === 'question' ? timer(q) : null,
    hg.ask('h3', { attrs: { dir: 'auto', lang: langOf(q) }, text: questionText(q) }),
    answers(q),
    who,
    credit(q),
  ] });
}

export function phone(view, ctx) {
  const q = view?.q;
  if (!q) return hg.mine('div');
  const parts = [
    hg.sub('p', { text: t('games.trivia.question', { n: q.n, of: q.of }) }),
    view.phase === 'question' ? timer(q) : null,
    hg.ask('p', { attrs: { dir: 'auto', lang: langOf(q) }, text: questionText(q) }),
    answers(q, { mine: view.mine ?? null, onPick: (i) => ctx.send({ choice: i, n: q.n }) }),
  ];
  let said = null;
  if (view.phase === 'reveal') {
    if (view.gained) said = t('games.trivia.right', { gained: formatNumber(view.gained) });
    else said = view.mine === null || view.mine === undefined ? t('games.trivia.tooLate') : t('games.trivia.wrong');
  } else if (view.mine !== null && view.mine !== undefined) {
    said = t('games.trivia.waiting');
  }
  if (said) parts.push(hg.said('p', { attrs: { role: 'status' }, text: said }));
  return hg.mine('div', { children: parts });
}
