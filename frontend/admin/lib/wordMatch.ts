/**
 * A plain sentence as a search (release review, Dec 29): "someone at the
 * door" is a search for "someone" and "door". Jump to (⌘K) and the Features
 * page both read what was typed this way, so a sentence finds what its words
 * find. The help articles do the same on the server (features/help.py).
 *
 * The words that say nothing ("the", "at", "why", "isn't") are the
 * language's own (`admin.jump.stopWords`, comma-separated), so a German
 * sentence drops "der" and "am". A word loses a plural or possessive ending
 * ("lights", "light's" → "light"), so either form finds the other.
 */

import { t } from '../../src/core/i18n.js';

const SPLIT = /[\p{L}\p{N}'’]+/gu;

let stopFor = '';
let stopSet = new Set<string>();

/** The words of the admin's language that say nothing, read once per language. */
function stopWords(): Set<string> {
  const listed = t('admin.jump.stopWords');
  if (listed !== stopFor) {
    stopFor = listed;
    stopSet = new Set(listed.split(',').map((word) => word.trim().toLocaleLowerCase().replace(/['’]/g, '')).filter(Boolean));
  }
  return stopSet;
}

/** A word without its plural or possessive ending; a short word as it is. */
export function stem(word: string): string {
  const plain = word.toLocaleLowerCase().replace(/['’]s$/, '').replace(/['’]/g, '');
  if (plain.length > 4 && plain.endsWith('ies')) return `${plain.slice(0, -3)}y`;
  if (plain.length > 3 && plain.endsWith('s') && !plain.endsWith('ss')) return plain.slice(0, -1);
  return plain;
}

/** What was typed, as the words it is a search for: lowercased, stemmed, each once. */
export function searchWords(typed: string): string[] {
  const stop = stopWords();
  const out: string[] = [];
  for (const raw of typed.toLocaleLowerCase().match(SPLIT) ?? []) {
    const bare = raw.replace(/['’]/g, '');
    if (bare.length < 2 || stop.has(bare)) continue;
    const word = stem(raw);
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** The words of a text, stemmed. */
export function wordsOf(text: string): string[] {
  return (text.toLocaleLowerCase().match(SPLIT) ?? []).map(stem);
}

/**
 * Whether a text (with its extra words) answers what was typed: every word
 * of the search is a word of it or the start of one ("door" in "doorbell").
 * With nothing but words that say nothing, nothing answers.
 */
export function answers(typed: string, text: string, keywords: string[] = []): boolean {
  const wanted = searchWords(typed);
  if (!wanted.length) return false;
  const have = [...wordsOf(text), ...keywords.flatMap(wordsOf)];
  return wanted.every((word) => have.some((one) => one === word || one.startsWith(word)));
}
