/**
 * The admin redraws when a language's words arrive.
 *
 * Every admin word of a language is one file (tools/admin-words.js): English's
 * is in before the first page (lib/adminEnglishWords.ts adminWordsReady), and
 * the house's or the person's language before the admin shows (App.tsx awaits
 * applyHouseLanguage). A language picked while the admin is open fetches its
 * file then, and each arrival redraws the whole admin (App holds this hook;
 * nothing in the admin is memoized against it), so its pages say it.
 *
 * Nothing is hidden while words come (December 2026): the admin used to hold
 * `#hda-main` back (visibility: hidden) while a page's file of words came, a
 * file per feature, which a person saw as the page's boxes painted empty for
 * half a second on every first visit, worst on Rooms.
 */
import { useEffect, useReducer } from 'react';
import { onWords } from '../../src/core/i18n.js';

export function useAdminWords(): void {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stop = onWords(() => redraw());
    return () => { stop(); };
  }, []);
}
