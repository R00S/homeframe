/**
 * The admin's English catalog is one file per feature (admin.ts beside this,
 * docs/TRANSLATING.md): `admin/<group>.json` holds the ids that start
 * `admin.<group>.` and no others, no id is written twice, and what the admin
 * registers is exactly the files merged (less the groups the server says in
 * English, admin.ts SERVER_SAID). Every other language keeps the same
 * layout (`i18n/<tag>/admin/<group>.json`, joined into one file per
 * language when the admin is built: tools/admin-words.js), each part a file English has, holding
 * only its group's ids; the languages manifest counts it against the same
 * merged catalog, and it translates only ids English holds.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import adminWords, { SERVER_SAID } from './admin';
import { build, catalogFiles, I18N } from '../../../tools/i18n-languages.js';

const here = dirname(fileURLToPath(import.meta.url));
const folder = join(here, 'admin');
const names = readdirSync(folder).sort();
const text = Object.fromEntries(names.map((name) => [name, readFileSync(join(folder, name), 'utf8')]));

/** Every admin catalog in another language, by its folder's locale: `{ tag: { file: messages } }`. */
const TRANSLATED_PARTS = {};
for (const [path, messages] of Object.entries(import.meta.glob(['../*/admin/*.json', '!../en/**'], { eager: true, import: 'default' }))) {
  const tag = path.split('/').at(-3);
  (TRANSLATED_PARTS[tag] ??= {})[path.split('/').at(-1)] = /** @type {Record<string, string>} */ (messages);
}
/** The same, merged: `{ tag: messages }`. */
const TRANSLATED = Object.fromEntries(
  Object.entries(TRANSLATED_PARTS).map(([tag, files]) => [tag, Object.assign({}, ...Object.values(files))]),
);
/** Every English part merged, the ones the admin does not bundle too (admin.ts SERVER_SAID). */
const ENGLISH = Object.assign({}, ...names.map((name) => JSON.parse(text[name])));
/** The languages with an admin catalog in one file, as before the split. */
const SINGLE = readdirSync(join(here, '..')).filter((tag) => existsSync(join(here, '..', tag, 'admin.json')));

/** The ids a part file writes, one per line, duplicates kept (JSON.parse would drop them). */
function written(source) {
  return [...source.matchAll(/^\s*("(?:[^"\\]|\\.)*")\s*:/gm)].map((match) => JSON.parse(match[1]));
}

describe('the admin catalog, one file per feature', () => {
  it('is a folder of JSON files and nothing else, with no single admin.json beside it', () => {
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^[A-Za-z][A-Za-z0-9]*\.json$/);
    // Two names that differ only by case are one file on a Mac or Windows checkout.
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
    // A branch cut before the split still adds its words to en/admin.json: move
    // them to the file for their feature (docs/TRANSLATING.md).
    expect(existsSync(join(here, 'admin.json')), 'i18n/en/admin.json is back: move its ids into i18n/en/admin/<group>.json').toBe(false);
  });

  for (const name of names) {
    const group = basename(name, '.json');
    it(`${name} holds admin.${group}.* messages and nothing else`, () => {
      const messages = JSON.parse(text[name]);
      const ids = Object.keys(messages);
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        expect(id.startsWith(`admin.${group}.`), `${id} belongs in admin/${id.split('.')[1]}.json`).toBe(true);
        expect(typeof messages[id], id).toBe('string');
      }
      // Written once in its own file (a second copy would silently win).
      expect(written(text[name]).sort()).toEqual([...ids].sort());
    });
  }

  it('leaves out of the bundle only files it has, each a group the server says in English', () => {
    expect(SERVER_SAID.every((name) => names.includes(name))).toBe(true);
    for (const name of SERVER_SAID) expect(Object.keys(adminWords).some((id) => id.startsWith(`admin.${basename(name, '.json')}.`)), name).toBe(false);
  });

  it('defines no id in two files', () => {
    const owner = new Map();
    for (const name of names) {
      for (const id of written(text[name])) {
        expect(owner.get(id) ?? name, id).toBe(name);
        owner.set(id, name);
      }
    }
  });

  it('is, merged, exactly what the admin registers and what the languages manifest counts', () => {
    const merged = Object.assign({}, ...names.map((name) => JSON.parse(text[name])));
    // What the server says in English is not bundled a second time (admin.ts SERVER_SAID).
    const bundled = Object.assign({}, ...names.filter((name) => !SERVER_SAID.includes(name)).map((name) => JSON.parse(text[name])));
    expect(adminWords).toEqual(bundled);
    expect(catalogFiles(I18N, 'en', 'admin')).toEqual(names.map((name) => join(folder, name)));
    expect(build(I18N).messages.admin).toBe(Object.keys(merged).length);
  });

  it('has no language kept in one admin.json', () => {
    // A branch cut before the split still adds its words to <tag>/admin.json:
    // move them to <tag>/admin/<group>.json, the file English has.
    expect(SINGLE, 'move <tag>/admin.json into <tag>/admin/<group>.json').toEqual([]);
    expect(Object.keys(TRANSLATED).length).toBeGreaterThan(0);
  });

  for (const [tag, files] of Object.entries(TRANSLATED_PARTS)) {
    it(`${tag}: each part is a file English has, holding only its group's ids`, () => {
      for (const [name, messages] of Object.entries(files)) {
        expect(names, `${tag}/admin/${name} has no English file`).toContain(name);
        const group = basename(name, '.json');
        for (const id of Object.keys(messages)) {
          expect(id.startsWith(`admin.${group}.`), `${tag}: ${id} belongs in admin/${id.split('.')[1]}.json`).toBe(true);
        }
      }
      const listed = catalogFiles(I18N, tag, 'admin').map((file) => basename(file));
      expect(listed).toEqual(Object.keys(files).sort());
    });
  }

  for (const [name, messages] of Object.entries(TRANSLATED)) {
    it(`${name}: translates only ids the merged English catalog holds, and is counted against it`, () => {
      const ids = Object.keys(messages);
      for (const id of ids) expect(id in ENGLISH, `${name}: ${id}`).toBe(true);
      expect(build(I18N).languages[name].admin).toBe(ids.filter((id) => typeof messages[id] === 'string').length);
    });
  }
});
