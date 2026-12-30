/**
 * The Kids' quiz's two views (backend games/quiz.py): how far each child has
 * got, on the shared screen; their own question, on their phone.
 *
 * A view module is the screens' half of a game: `shared(view, ctx)` and
 * `phone(view, ctx)`, each answering a node, from the plain data the server's
 * rules sent. `ctx` has `session`, `player(id)`, `send(move)` (phones only) and
 * `speak(text, lang)`. The words are the screens' own (games.json).
 */

import { el } from '../../core/dom.js';
import { formatNumber, t } from '../../core/i18n.js';
import { face } from './parts.js';
import * as hg from './parts.js';

/** "7 + 5" in the screen's numbers. */
export function sumText(q) {
  return `${formatNumber(q.a)} ${q.op} ${formatNumber(q.b)}`;
}

/** An option as it is shown: a number in the screen's digits, a word as it is. */
export function optionText(q, option) {
  return q.kind === 'math' ? formatNumber(option) : String(option);
}

export function shared(view, ctx) {
  const rows = (ctx.session.players ?? []).map((p) => {
    const mine = view?.players?.[p.id];
    if (!mine) return null;
    const count = view.count || 1;
    const bar = el('div', { class: 'hd-games__bar', children: [
      el('span', { class: 'hd-games__fill', style: { width: `${Math.round((100 * mine.asked) / count)}%` } }),
    ] });
    return hg.row('li', {
      class: [mine.done ? 'is-done' : null],
      children: [
        face(p),
        el('span', { class: 'hd-games__who', children: [
          hg.name('span', { text: p.name, attrs: { dir: 'auto' } }),
          hg.sub('span', { text: mine.done ? t('games.quiz.done') : t('games.quiz.progress', { asked: mine.asked, count: view.count }) }),
          bar,
        ] }),
        hg.score('span', { text: t('games.quiz.right', { count: mine.right }) }),
      ],
    });
  }).filter(Boolean);
  return el('div', { class: 'hd-games__quiz', children: [
    view?.subject === 'math' && ctx.session.options?.subject === 'spelling'
      ? hg.note('p', { text: t('games.quiz.mathOnly') }) : null,
    hg.rows('ul', { children: rows }),
  ] });
}

export function phone(view, ctx) {
  const parts = [];
  const last = view?.last;
  if (last) {
    parts.push(hg.said('p', {
      class: [last.right ? 'is-right' : 'is-wrong'],
      attrs: { role: 'status' },
      text: last.right ? t('games.quiz.yes') : t('games.quiz.no', { answer: String(last.answer) }),
    }));
  }
  const q = view?.q;
  if (!q) {
    parts.push(hg.big('p', { text: t('games.quiz.finished', { right: view?.right ?? 0, count: view?.count ?? 0 }) }));
    return hg.mine('div', { children: parts });
  }
  parts.push(hg.sub('p', { text: t('games.quiz.question', { n: q.n, count: view.count }) }));
  if (q.kind === 'math') {
    parts.push(hg.ask('p', { attrs: { dir: 'ltr' }, text: t('games.quiz.mathAsk', { sum: sumText(q) }) }));
  } else {
    parts.push(hg.ask('p', { text: t('games.quiz.spellAsk') }));
    const canSpeak = ctx.speak?.(q.say, q.lang, `${ctx.session.id}:${q.n}`);
    if (canSpeak) {
      parts.push(hg.btn('button', {
         attrs: { type: 'button' }, text: t('games.quiz.sayAgain'),
        on: { click: () => ctx.speak(q.say, q.lang) },
      }));
    } else {
      // No speech on this phone: a hint that does not give the word away.
      parts.push(hg.sub('p', { text: t('games.quiz.spellNoSound', { letter: q.say.slice(0, 1), count: [...q.say].length }) }));
    }
  }
  parts.push(hg.options('div', { attrs: { role: 'group' }, children: q.options.map((option, i) => hg.option('button', {
    attrs: { type: 'button', dir: 'auto' }, text: optionText(q, option),
    dataset: { choice: i },
    on: { click: () => ctx.send({ choice: i, n: q.n }) },
  })) }));
  return hg.mine('div', { children: parts });
}
