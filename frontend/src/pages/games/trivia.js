/**
 * Household trivia's two views (backend games/trivia.py): the question, the
 * four answers and the clock on the shared screen; four buttons on each phone.
 * The question is said here from its kind (`games.trivia.q.<kind>`); the
 * answers are the house's own names, or month numbers said as months.
 */

import { el } from '../../core/dom.js';
import { formatDate, formatNumber, t } from '../../core/i18n.js';
import { MARKS, face } from './parts.js';
import * as hg from './parts.js';

const KINDS = new Set(['mostLights', 'lightsIn', 'mostChores', 'mostPoints', 'birthdayMonth', 'roomCount']);

/** The question in the screen's words; '' for a kind this screen does not know. */
export function questionText(q) {
  if (!q || !KINDS.has(q.kind)) return '';
  return t(`games.trivia.q.${q.kind}`, q.params ?? {});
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
        el('span', { class: 'hd-games__answer', attrs: { dir: 'auto' }, text: text(q, option) }),
      ];
      if (!onPick) return el('li', { class: cls, children });
      return el('button', {
        class: cls, attrs: { type: 'button', disabled: mine !== null || q.answer !== undefined },
        dataset: { choice: i }, children, on: { click: () => onPick(i) },
      });
    }),
  });
}

export function shared(view, ctx) {
  const q = view?.q;
  if (!q) return el('div', { class: 'hd-games__trivia' });
  const total = (ctx.session.players ?? []).length;
  const head = el('div', { class: 'hd-games__head', children: [
    hg.sub('span', { text: t('games.trivia.question', { n: q.n, of: q.of }) }),
    view.phase === 'question'
      ? el('span', { class: 'hd-games__clock', attrs: { role: 'timer' }, text: t('games.trivia.left', { seconds: q.left }) })
      : null,
  ] });
  const who = view.phase === 'reveal'
    ? hg.chips('ul', { children: (ctx.session.players ?? []).map((p) => hg.chip('li', {
      class: view.gained?.[p.id] ? 'is-right' : null,
      children: [face(p), el('span', { attrs: { dir: 'auto' }, text: p.name }),
        view.gained?.[p.id] ? el('b', { text: `+${formatNumber(view.gained[p.id])}` }) : null],
    })) })
    : hg.sub('p', { text: t('games.trivia.answered', { count: view.answered?.length ?? 0, total }) });
  return el('div', { class: 'hd-games__trivia', children: [
    head,
    hg.ask('h3', { text: questionText(q) }),
    answers(q),
    who,
  ] });
}

export function phone(view, ctx) {
  const q = view?.q;
  if (!q) return hg.mine('div');
  const parts = [
    hg.sub('p', { text: t('games.trivia.question', { n: q.n, of: q.of }) }),
    hg.ask('p', { text: questionText(q) }),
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
