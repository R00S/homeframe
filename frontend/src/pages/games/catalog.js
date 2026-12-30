/**
 * The games the screens can draw, by the id the server's rules use
 * (backend games/sessions.py CATALOG). A game is its two views here and its
 * rules there; a game the server offers that this build cannot draw is not
 * offered on this screen.
 */

import { formatNumber, t } from '../../core/i18n.js';
import * as photos from './photos.js';
import * as quiz from './quiz.js';
import * as sketch from './sketch.js';
import * as trivia from './trivia.js';

export const VIEWS = { quiz, trivia, sketch, photos };

/** The options whose values are said in words (`games.setup.<key>.<value>`); the rest are numbers. */
const WORDED = new Set(['subject', 'words', 'answers', 'ask', 'mix', 'ages']);

/** The words of each option's choices (the server says the values). */
export function optionWords(key, value) {
  if (WORDED.has(key)) return t(`games.setup.${key}.${value}`);
  if (key === 'level') return t('games.level', { level: value });
  return formatNumber(value);
}

/** The heading over an option's choices. */
export function optionLabel(key) {
  return t(`games.setup.${key}`);
}
