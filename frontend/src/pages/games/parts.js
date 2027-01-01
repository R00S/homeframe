/**
 * Small pieces the games' views share: a player's face (their picture on a
 * shared screen, else their initial in their color) and the answers' marks.
 */

import { el } from '../../core/dom.js';
import { firstChars } from '../../core/format.js';

/** A player's face: their picture where the screen was given one, else their initial. */
export function face(player, { big = false } = {}) {
  const ring = player?.colour && /^#[0-9a-f]{6}$/i.test(player.colour) ? player.colour : null;
  const style = ring ? { '--hd-games-ring': ring } : null;
  const cls = ['hd-games__face', big ? 'is-big' : null];
  if (player?.photo) {
    return el('span', { class: cls, style, attrs: { 'aria-hidden': 'true' }, children: [
      el('img', { attrs: { src: player.photo, alt: '', loading: 'lazy', decoding: 'async' } }),
    ] });
  }
  return el('span', { class: [...cls, 'is-initial'], style, attrs: { 'aria-hidden': 'true' }, text: firstChars(player?.name ?? '', 1) || '?' });
}

/** The four answers' marks: a shape each, so they read without color too. */
export const MARKS = ['▲', '◆', '●', '■'];

/*
 * The pieces every view builds, in one place: the games' screens are one
 * component spread over a few files, and these are its shared parts.
 * `tag` is the element; `options` are el()'s, an extra `class` added.
 */
/** The games' root: the shared screen's or a phone's. */
export const frame = (tag, o = {}) => el(tag, { ...o, class: ['hd-games', o.class] });
export const ask = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__ask', o.class] });
/** A bar that fills (`fill`'s width): the quiz's progress, trivia's clock. */
export const bar = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__bar', o.class] });
export const fill = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__fill', o.class] });
export const big = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__big', o.class] });
export const btn = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__btn', o.class] });
export const chip = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__chip', o.class] });
export const chips = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__chips', o.class] });
export const head = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__head', o.class] });
export const clock = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__clock', o.class] });
export const form = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__form', o.class] });
export const option = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__option', o.class] });
/** A question-at-a-time game's shared view: Household trivia's, Photo flashback's. */
export const trivia = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__trivia', o.class] });
export const heading = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__heading', o.class] });
export const label = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__label', o.class] });
export const mine = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__mine', o.class] });
export const name = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__name', o.class] });
export const note = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__note', o.class] });
export const options = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__options', o.class] });
export const row = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__row', o.class] });
export const rows = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__rows', o.class] });
export const said = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__said', o.class] });
export const score = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__score', o.class] });
export const status = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__status', o.class] });
export const sub = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__sub', o.class] });

/**
 * `root`'s children become `nodes`, leaving any that are already there where
 * they are: a drawing pad or a guess being typed (./sketch.js) is kept as it
 * is through a redraw, never taken out and put back (that would end a finger's
 * line on the pad and close the phone's keyboard).
 */
export function placeChildren(root, nodes) {
  const wanted = nodes.filter(Boolean);
  const keep = new Set(wanted);
  for (const child of [...root.childNodes]) if (!keep.has(child)) child.remove();
  let at = root.firstChild;
  for (const node of wanted) {
    if (node === at) {
      at = at.nextSibling;
      continue;
    }
    root.insertBefore(node, at);
  }
}

/**
 * A view's parts that live as long as one thing on screen (a turn, a
 * photo), made once by `make` and handed back for the same `key`. A few at
 * most are kept: the newest.
 */
export function keeper(most = 4) {
  const kept = new Map();
  return (key, make) => {
    if (kept.has(key)) return kept.get(key);
    const made = make();
    kept.set(key, made);
    while (kept.size > most) kept.delete(kept.keys().next().value);
    return made;
  };
}
