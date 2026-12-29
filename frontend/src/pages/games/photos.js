/**
 * Photo flashback's two views (backend games/photos.py): Household trivia's
 * clock, answers and scores (./trivia.js), with the question about a photo.
 * The photo is on the shared screen only, from the game's own address
 * (`session.photos`, the index in place of `{n}`); a phone gets the question
 * and the four answers, and is told to look at the screen.
 */

import { el } from '../../core/dom.js';
import { formatNumber, t } from '../../core/i18n.js';
import { keeper } from './parts.js';
import * as hg from './parts.js';
import { answers, phone as triviaPhone, shared as triviaShared } from './trivia.js';

const pictures = keeper(3);

/** The question in the screen's words. */
export function questionText(q) {
  return q?.kind === 'year' || q?.kind === 'place' ? t(`games.photos.q.${q.kind}`) : '';
}

/** A year as a year (no "2,019"), a place as Immich said it. */
export function answerText(q, option) {
  return q.kind === 'year' ? formatNumber(option, { useGrouping: false }) : String(option);
}

/** The photo's address in this game, or null. */
export function photoUrl(session, q) {
  if (!session?.photos || !Number.isInteger(q?.photo)) return null;
  return session.photos.replace('{n}', String(q.photo));
}

function picture(session, q) {
  const url = photoUrl(session, q);
  if (!url) return null;
  // One image per photo, kept through the second-by-second redraws: no flicker, no refetch.
  return pictures(url, () => el('figure', { class: 'hd-games__photo', children: [
    el('img', { attrs: { src: url, alt: t('games.photos.photo'), decoding: 'async' } }),
  ] }));
}

export function shared(view, ctx) {
  const q = view?.q;
  if (!q) return el('div', { class: 'hd-games__trivia' });
  // Trivia's screen, with the photo in place of nothing and the photo's own question and answers.
  const node = triviaShared(view, ctx);
  const ask = hg.ask('h3', { text: questionText(q) });
  node.querySelector('.hd-games__ask')?.replaceWith(ask);
  node.querySelector('.hd-games__options')?.replaceWith(answers(q, { text: answerText }));
  const photo = picture(ctx.session, q);
  if (photo) {
    node.classList.add('hd-games__flashback');
    ask.before(photo);
  }
  return node;
}

export function phone(view, ctx) {
  const q = view?.q;
  if (!q) return hg.mine('div');
  const node = triviaPhone(view, ctx);
  node.querySelector('.hd-games__ask')?.replaceWith(
    hg.ask('p', { text: questionText(q) }),
    hg.sub('p', { text: t('games.photos.onScreen') }),
  );
  node.querySelector('.hd-games__options')?.replaceWith(answers(q, {
    mine: view.mine ?? null, onPick: (i) => ctx.send({ choice: i, n: q.n }), text: answerText,
  }));
  return node;
}
