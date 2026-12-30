/**
 * The admin's words, one file per language (tools/admin-words.js): each file
 * holds every word of its language's feature files, English's all but the
 * bundled groups and what the server says, and the list of the others names
 * every language with admin words.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adminLanguages, adminWordsPlugin, CORE_GROUPS, I18N_DIR, SERVER_SAID_GROUPS, wordFiles, wordsChunk, wordsOf } from './admin-words.js';

const dir = I18N_DIR;
const plugin = adminWordsPlugin();
const load = (id) => plugin.load.call({ addWatchFile() {}, error(message) { throw new Error(message); } }, plugin.resolveId(id));

describe('admin words, one file per language', () => {
  it('puts every feature file of a language in its one file', () => {
    for (const tag of adminLanguages(dir)) {
      const files = readdirSync(resolve(dir, tag, 'admin')).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
      const left = tag === 'en' ? [...CORE_GROUPS, ...SERVER_SAID_GROUPS] : [];
      expect(wordFiles(tag, dir).map((file) => file.split('/').at(-1).slice(0, -5)).sort()).toEqual(files.filter((g) => !left.includes(g)).sort());
      const words = wordsOf(tag, dir);
      for (const file of wordFiles(tag, dir)) {
        for (const id of Object.keys(JSON.parse(readFileSync(file, 'utf8')))) expect(words[id], `${tag} ${id}`).toBeDefined();
      }
    }
  });

  it('serves a language as one module, and the others as a list of loaders without English', () => {
    const code = load('virtual:homeframe/admin-words/de');
    expect(code).toMatch(/^export default JSON\.parse\(/);
    const words = JSON.parse(JSON.parse(code.slice('export default JSON.parse('.length, code.lastIndexOf(')'))));
    expect(words).toEqual(wordsOf('de', dir));
    const list = load('virtual:homeframe/admin-words');
    for (const tag of adminLanguages(dir).filter((t) => t !== 'en')) expect(list).toContain(`"virtual:homeframe/admin-words/${tag}"`);
    expect(list).not.toContain('admin-words/en"');
    expect(() => load('virtual:homeframe/admin-words/xx')).toThrow(/no admin words/);
  });

  it('gives each language a chunk of its own', () => {
    expect(wordsChunk('\0virtual:homeframe/admin-words/en')).toBe('words-en');
    expect(wordsChunk('/repo/frontend/admin/App.tsx')).toBeUndefined();
  });
});
