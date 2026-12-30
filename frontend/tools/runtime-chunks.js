/**
 * How the screens' on-demand code is cut into files (vite.config.js).
 *
 * Every part a screen loads on demand (src/core/lazy.js `lazyPart`) is fetched
 * ahead in idle time a few seconds after the first paint, one after another.
 * Left to Rollup, that was a chunk per part plus a chunk per shared helper:
 * about 50 scripts fetched in a chain behind every board's first paint, each
 * a round trip, and through a reverse proxy with a sign-in check each one a
 * second request as well (measured on the kitchen board, December 2026: 52
 * scripts and 18 sheets on a cold load, the last of them 4 s after the first
 * paint on the house Wi-Fi, 7 s on a remote link).
 *
 * So the parts are grouped: a handful of files, each a set of parts that are
 * reached together, each still under the on-demand cap
 * (scripts/check-bundle-budget.mjs, 40 KB gzipped). A part keeps its own
 * `lazyPart` and its own stylesheet; only the file it arrives in changes.
 *
 * Grouped are the part's own module and the modules only it reaches. Nothing
 * the start-up bundle imports is ever moved (it stays in the start-up file),
 * and what no group names (the wall player's subtitle renderer, the QR code,
 * the gestures' recognizer, the clock faces) keeps a file of its own, loaded
 * only when it is used, as before.
 *
 * A language's words for the parts (src/i18n/<tag>/*.json, all but
 * screens.json, which the first paint needs) are one file per language too:
 * about 25 small files, fetched one by one as a screen first said a part's
 * sentence, are one fetch of 25-30 KB gzipped.
 *
 * `first` is the one group the window face waits for before it is shown (the
 * Now Playing card, src/pages/window-reveal.js): the shell names it as a module
 * preload (vite.config.js `preloadFirst`), so it arrives with the start-up
 * bundle instead of after the board has drawn.
 */

import { sep } from 'node:path';

/** Group name -> the part modules in it (paths under frontend/src/). */
export const GROUPS = {
  // The card imports music mode's verbs itself (pages/window-nowplaying.js).
  first: ['pages/window-nowplaying.js', 'pages/music-mode/controller.js'],
  sheets: [
    'pages/window-sheets.js', 'pages/window-device-sheets.js', 'pages/window-house-sheets.js',
    'pages/window-photo.js', 'core/player.js', 'core/keyboard-keys.js', 'core/list-motion.js',
    'widgets/tier2/todo-details.js', 'widgets/tier2/timer-sheet.js', 'core/appliance-left.js',
    'pages/window-page-nav.js', 'core/ondemand-words.js', 'pages/window-media-group.js',
  ],
  calendar: [
    'pages/window-calendar.js', 'pages/window-event.js', 'widgets/calendar-people.js', 'detail/entity.js',
  ],
  media: [
    'pages/music-loaded.js', 'widgets/media-center.js', 'widgets/media-youtube.js',
    'pages/music-mode/screen.js', 'pages/music-mode/intent.js',
  ],
  musicmode: ['pages/music-mode/view.js'],
  menu: [
    'pages/window-menu-sheets.js', 'pages/window-chores.js', 'pages/window-intercom.js',
    'pages/window-sound.js', 'pages/window-volume.js', 'pages/window-speaker-talk.js',
    'pages/window-car.js', 'pages/window-link.js',
  ],
  games: ['pages/games/sheet.js'],
  rest: [
    'runtime/rest-faces.js', 'runtime/alarm-sunrise.js', 'runtime/okwake.js', 'runtime/intercom.js',
    'pages/window-bedside-sheets.js',
  ],
  pages: ['pages/kitchen-pages.js', 'pages/window-phone.js', 'pages/window-extras.js'],
};

const SRC = `${sep}frontend${sep}src${sep}`;
const WORDS = /[\\/]frontend[\\/]src[\\/]i18n[\\/]([A-Za-z-]+)[\\/]([\w-]+)\.json$/;

/** `manualChunks` for the runtime build: the groups above, and each language's part words. */
export function runtimeChunks() {
  const named = new Map();
  for (const [group, files] of Object.entries(GROUPS)) {
    for (const file of files) named.set(file.split('/').join(sep), group);
  }
  let startup = null;
  const memo = new Map();

  /** Every module the entry reaches by static imports: never moved. */
  function staticSet(getModuleInfo, getModuleIds) {
    if (startup) return startup;
    startup = new Set();
    const queue = [...getModuleIds()].filter((id) => getModuleInfo(id)?.isEntry);
    while (queue.length) {
      const id = queue.pop();
      if (startup.has(id)) continue;
      startup.add(id);
      for (const next of getModuleInfo(id)?.importedIds ?? []) queue.push(next);
    }
    return startup;
  }

  function groupOf(id, api) {
    if (memo.has(id)) return memo.get(id);
    memo.set(id, undefined); // a cycle resolves to "no group"
    let group;
    const at = id.indexOf(SRC);
    const own = at >= 0 ? named.get(id.slice(at + SRC.length).split('?')[0]) : undefined;
    if (own) {
      group = own;
    } else {
      // A helper only grouped modules import (statically), all in one group.
      const importers = api.getModuleInfo(id)?.importers ?? [];
      const groups = new Set(importers.map((importer) => groupOf(importer, api)));
      if (importers.length && groups.size === 1) [group] = groups;
    }
    memo.set(id, group);
    return group;
  }

  return function manualChunks(id, api) {
    const { getModuleInfo, getModuleIds } = api;
    // Named, so Rollup never pulls a start-up module into a group as a group's
    // dependency: it is the entry's chunk all the same.
    if (staticSet(getModuleInfo, getModuleIds).has(id)) return id.endsWith('.html') ? undefined : 'runtime';
    const words = WORDS.exec(id);
    if (words) {
      const [, tag, file] = words;
      if (tag === 'en' || file === 'screens' || file === 'admin' || file === 'demo') return undefined;
      return `words-${tag}`;
    }
    return groupOf(id, api);
  };
}

/**
 * Names the `first` group in the shell as a module preload, with the files it
 * imports (the start-up bundle aside): fetched beside the start-up bundle, not
 * after the board has drawn. Counted in the start-up budget, as everything the
 * shell names is (scripts/check-bundle-budget.mjs).
 */
export function preloadFirst() {
  return {
    name: 'homeframe-preload-first',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle ?? {};
        const first = Object.values(bundle).find((chunk) => chunk.type === 'chunk' && chunk.name === 'first');
        if (!first) return html;
        const files = [first.fileName, ...first.imports].filter((name) => !html.includes(`/${name}"`));
        // Its stylesheets (`?url` imports, linked by core/lazy.js lazySheet
        // before the card mounts): fetched beside it too. No `crossorigin`, as
        // the link lazySheet makes, so the preload is the one it uses.
        const sheets = [...new Set(first.code.match(/runtime-[\w-]+\.css/g) ?? [])].map((name) => `assets/${name}`);
        const links = [
          ...files.map((file) => `<link rel="modulepreload" crossorigin href="./${file}">`),
          ...sheets.map((file) => `<link rel="preload" as="style" href="./${file}">`),
        ].join('\n    ');
        return html.replace('</head>', `  ${links}\n  </head>`);
      },
    },
  };
}
