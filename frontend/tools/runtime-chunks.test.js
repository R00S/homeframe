/**
 * The screens' on-demand files (tools/runtime-chunks.js): a part goes in its
 * group with the helpers only it reaches, nothing the start-up bundle imports
 * moves, and a language's part words are one file.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { GROUPS, preloadFirst, runtimeChunks } from './runtime-chunks.js';

const SRC = join('/repo', 'frontend', 'src');
const at = (path) => join(SRC, ...path.split('/'));

/** A module graph Rollup's manualChunks would see: id -> { imports, dynamic, entry }. */
function graph(modules) {
  const info = new Map();
  for (const [id, spec] of Object.entries(modules)) {
    info.set(id, { id, isEntry: Boolean(spec.entry), importedIds: spec.imports ?? [], dynamicallyImportedIds: spec.dynamic ?? [], importers: [] });
  }
  for (const [id, spec] of Object.entries(modules)) {
    for (const dep of spec.imports ?? []) info.get(dep).importers.push(id);
  }
  return { getModuleInfo: (id) => info.get(id) ?? null, getModuleIds: () => info.keys() };
}

describe('runtimeChunks', () => {
  const entry = join('/repo', 'frontend', 'runtime', 'index.html');
  const main = join('/repo', 'frontend', 'runtime', 'main.js');
  const modules = {
    [entry]: { entry: true, imports: [main] },
    [main]: { imports: [at('core/dom.js'), at('pages/window-open.js')] },
    [at('core/dom.js')]: {},
    [at('pages/window-open.js')]: { imports: [at('core/dom.js')], dynamic: [at('pages/window-sheets.js')] },
    [at('pages/window-sheets.js')]: { imports: [at('core/dom.js'), at('pages/window-sheets-words.js'), at('core/shared-later.js')] },
    [at('pages/window-sheets-words.js')]: {},
    [at('pages/music-loaded.js')]: { imports: [at('core/shared-later.js')] },
    [at('core/shared-later.js')]: {},
    [at('pages/wall-watch/player.js')]: {},
    [at('i18n/de/sheets.json')]: {},
    [at('i18n/de/screens.json')]: {},
    [at('i18n/en/sheets.json')]: {},
  };
  const api = graph(modules);
  const chunk = runtimeChunks();

  it('keeps what start-up imports in the start-up file', () => {
    expect(chunk(main, api)).toBe('runtime');
    expect(chunk(at('core/dom.js'), api)).toBe('runtime');
    expect(chunk(at('pages/window-open.js'), api)).toBe('runtime');
    expect(chunk(entry, api)).toBeUndefined();
  });

  it('puts a part and the helpers only it reaches in its group', () => {
    expect(GROUPS.sheets).toContain('pages/window-sheets.js');
    expect(chunk(at('pages/window-sheets.js'), api)).toBe('sheets');
    expect(chunk(at('pages/window-sheets-words.js'), api)).toBe('sheets');
  });

  it('leaves a helper two groups share, and what no group names, to Rollup', () => {
    expect(chunk(at('core/shared-later.js'), api)).toBeUndefined();
    expect(chunk(at('pages/wall-watch/player.js'), api)).toBeUndefined();
  });

  it("makes one file of a language's part words, never its screens.json or English", () => {
    expect(chunk(at('i18n/de/sheets.json'), api)).toBe('words-de');
    expect(chunk(at('i18n/de/screens.json'), api)).toBeUndefined();
    expect(chunk(at('i18n/en/sheets.json'), api)).toBeUndefined();
  });

  it('names every group file once', () => {
    const files = Object.values(GROUPS).flat();
    expect(new Set(files).size).toBe(files.length);
  });
});

describe('preloadFirst', () => {
  const html = '<head><script type="module" crossorigin src="./assets/runtime-main.js"></script>\n</head>';
  const run = (bundle) => preloadFirst().transformIndexHtml.handler(html, { bundle });

  it('names the first group, what it imports and its sheet in the shell', () => {
    const out = run({
      'assets/runtime-main.js': { type: 'chunk', name: 'runtime', fileName: 'assets/runtime-main.js', imports: [], code: '' },
      'assets/runtime-first.js': {
        type: 'chunk', name: 'first', fileName: 'assets/runtime-first.js',
        imports: ['assets/runtime-main.js', 'assets/runtime-shared.js'],
        code: 'const u=""+new URL("runtime-card.css",import.meta.url).href',
      },
    });
    expect(out).toContain('<link rel="modulepreload" crossorigin href="./assets/runtime-first.js">');
    expect(out).toContain('<link rel="modulepreload" crossorigin href="./assets/runtime-shared.js">');
    expect(out).toContain('<link rel="preload" as="style" href="./assets/runtime-card.css">');
    // The start-up bundle is already named: not preloaded again.
    expect(out.match(/runtime-main\.js/g)).toHaveLength(1);
  });

  it('leaves the shell alone without a first group', () => {
    expect(run({})).toBe(html);
  });
});
