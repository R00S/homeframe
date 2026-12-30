/**
 * The admin's English words, as the admin loads them.
 *
 * Bundled: the groups every page says from its first paint, whatever page it
 * opens on (CORE): the rail and tabs (nav), Jump to's words, the language
 * picker, signing in, the help sheet, a table's caption and the unsaved-changes
 * dialog (it opens over whatever page somebody leaves).
 *
 * Every other English word is one file (`virtual:homeframe/admin-words/en`,
 * tools/admin-words.js), named in the admin's index.html as a modulepreload so
 * it downloads beside the main bundle, and in before the admin's first page
 * (`adminWordsReady`, awaited in App.tsx). Another language is one file too,
 * fetched when the admin first speaks it (core/i18n.js loadCatalogs). No page
 * ever waits for its words, and none is hidden for them: a file per feature,
 * fetched a page at a time and the rest ahead, came to about 150 requests a
 * visit and hid a page opened before its file (December 2026).
 *
 * What the server says in English (i18n/en/admin.ts SERVER_SAID) is neither
 * bundled nor fetched.
 *
 * Tests get every English word at once: a page's test is not about when its
 * words arrive (`import.meta.env.MODE` is 'test' only under vitest, and a build
 * drops that branch with the words it imports). A test of the loading path
 * sets `globalThis.homeframeLazyAdminWords` first.
 */
import { registerCatalog, registerCatalogLoaders } from '../../src/core/i18n.js';
import others from 'virtual:homeframe/admin-words';

/** The groups bundled with the admin (i18n/en/admin/<group>.json). */
export const CORE = ['help', 'jump', 'language', 'nav', 'signIn', 'table', 'unsaved'];

const core = import.meta.glob<Record<string, string>>(
  [
    '../../src/i18n/en/admin/help.json', '../../src/i18n/en/admin/jump.json', '../../src/i18n/en/admin/language.json',
    '../../src/i18n/en/admin/nav.json', '../../src/i18n/en/admin/signIn.json', '../../src/i18n/en/admin/table.json', '../../src/i18n/en/admin/unsaved.json',
  ],
  { eager: true, import: 'default' },
);

/** The bundled words, by path. */
export const coreFiles = Object.keys(core);

const words: Record<string, string> = {};
for (const path of Object.keys(core).sort()) Object.assign(words, core[path]);
registerCatalog('en', words);

declare global {
  // eslint-disable-next-line no-var
  var homeframeLazyAdminWords: boolean | undefined;
}

/** Every other language's one file, fetched when the admin first speaks it. */
registerCatalogLoaders(Object.fromEntries(Object.entries(others).map(([tag, load]) => [
  `admin-words/${tag}/all`, () => load().then((module) => module.default),
])));

let ready: Promise<void>;
if (import.meta.env.MODE === 'test' && !globalThis.homeframeLazyAdminWords) {
  const everything = import.meta.glob<Record<string, string>>(
    [
      '../../src/i18n/en/admin/*.json',
      '!../../src/i18n/en/admin/depWhat.json', '!../../src/i18n/en/admin/depWhy.json', '!../../src/i18n/en/admin/featureAdds.json',
      '!../../src/i18n/en/admin/featureBeta.json', '!../../src/i18n/en/admin/featureNeed.json', '!../../src/i18n/en/admin/featureSolo.json',
      '!../../src/i18n/en/admin/featureSummary.json', '!../../src/i18n/en/admin/featureWhere.json',
    ],
    { eager: true, import: 'default' },
  );
  const all: Record<string, string> = {};
  for (const path of Object.keys(everything).sort()) Object.assign(all, everything[path]);
  registerCatalog('en', all);
  ready = Promise.resolve();
} else {
  ready = import('virtual:homeframe/admin-words/en').then(
    (module) => registerCatalog('en', module.default),
    // Offline mid-load: the bundled words stand, and what is missing says nothing.
    () => undefined,
  );
}

/** Settles once every English admin word is here (App.tsx waits for it before the first page). */
export const adminWordsReady: Promise<void> = ready;
