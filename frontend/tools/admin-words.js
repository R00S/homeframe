/**
 * The admin's words, one file per language (December 2026).
 *
 * The catalogs stay one JSON file per feature (i18n/<tag>/admin/<group>.json,
 * so two branches adding words never edit the same file), but the admin no
 * longer fetches them that way: a page's words a file at a time, and every
 * other file fetched ahead once the admin showed, came to about 150 requests
 * on every cold load, and a page opened before its file came was hidden until
 * it did (the "blank, then everything at once" a person saw on Rooms).
 *
 * This plugin joins them when the admin is built:
 *
 *  - `virtual:homeframe/admin-words/<tag>`: every admin word of one language,
 *    one module (`export default { id: sentence }`). English leaves out the
 *    groups the admin bundles (CORE, lib/adminEnglishWords.ts) and what the
 *    server says itself (SERVER_SAID, i18n/en/admin.ts);
 *  - `virtual:homeframe/admin-words`: `{ <tag>: () => import(<that module>) }`
 *    for every language but English, so an admin fetches its own language's
 *    one file and no other.
 *
 * The admin's build names English's module in its index.html as a
 * modulepreload (`preloadEnglish`), so it downloads beside the main bundle
 * rather than after it.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { I18N } from './i18n-languages.js';

export { I18N as I18N_DIR };

export const WORDS_ID = 'virtual:homeframe/admin-words';
const RESOLVED = `\0${WORDS_ID}`;

/** Bundled with the admin (lib/adminEnglishWords.ts CORE): never in English's file. */
export const CORE_GROUPS = ['help', 'jump', 'language', 'nav', 'signIn', 'table', 'unsaved'];
/** What the server says in English itself (i18n/en/admin.ts SERVER_SAID). */
export const SERVER_SAID_GROUPS = [
  'depWhat', 'depWhy', 'featureAdds', 'featureBeta', 'featureNeed', 'featureSolo', 'featureSummary', 'featureWhere',
];

/** The languages with admin words of their own, English first. */
export function adminLanguages(dir = I18N) {
  return readdirSync(dir)
    .filter((tag) => existsSync(resolve(dir, tag, 'admin')))
    .sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
}

/** The files of `tag`'s admin words that go in its one file. */
export function wordFiles(tag, dir = I18N) {
  const folder = resolve(dir, tag, 'admin');
  const left = tag === 'en' ? new Set([...CORE_GROUPS, ...SERVER_SAID_GROUPS]) : new Set();
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json') && !left.has(name.slice(0, -5)))
    .sort()
    .map((name) => resolve(folder, name));
}

/** `tag`'s admin words, one object. */
export function wordsOf(tag, dir = I18N) {
  const words = {};
  for (const file of wordFiles(tag, dir)) Object.assign(words, JSON.parse(readFileSync(file, 'utf8')));
  return words;
}

/**
 * @param {{ dir?: string }} [options]
 */
export function adminWordsPlugin({ dir = I18N } = {}) {
  return {
    name: 'homeframe-admin-words',
    resolveId(id) {
      if (id === WORDS_ID || id.startsWith(`${WORDS_ID}/`)) return `\0${id}`;
      return null;
    },
    load(id) {
      if (id === RESOLVED) {
        const lines = adminLanguages(dir).filter((tag) => tag !== 'en')
          .map((tag) => `  ${JSON.stringify(tag)}: () => import(${JSON.stringify(`${WORDS_ID}/${tag}`)}),`);
        return `export default {\n${lines.join('\n')}\n};\n`;
      }
      if (!id.startsWith(`${RESOLVED}/`)) return null;
      const tag = id.slice(RESOLVED.length + 1);
      if (!/^[A-Za-z0-9-]+$/.test(tag) || !existsSync(resolve(dir, tag, 'admin'))) {
        this.error(`admin-words: no admin words for ${tag}`);
      }
      for (const file of wordFiles(tag, dir)) this.addWatchFile?.(file);
      // A string JSON.parse reads: faster to start than the same object as code.
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(wordsOf(tag, dir)))});\n`;
    },
  };
}

/** The chunk each language's words go in (the admin build's manualChunks). */
export function wordsChunk(id) {
  if (!id.startsWith(`${RESOLVED}/`)) return undefined;
  return `words-${id.slice(RESOLVED.length + 1)}`;
}

/**
 * English's words, preloaded from the admin's index.html beside the main
 * bundle: every admin reads them before its first page.
 */
export function preloadEnglish() {
  return {
    name: 'homeframe-admin-words-preload',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find((item) => item.type === 'chunk' && item.facadeModuleId === `${RESOLVED}/en`);
        if (!chunk) return html;
        const tag = `<link rel="modulepreload" crossorigin href="./${chunk.fileName}">`;
        return html.replace('</head>', `    ${tag}\n  </head>`);
      },
    },
  };
}
