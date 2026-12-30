/**
 * A catalog in parts (core/i18n.js registerCatalogParts): the admin's words in
 * another language, one file per feature, each fetched the first time one of
 * its sentences is asked for (#332). Until then the sentence is English, never
 * its id; a part fetched ahead arrives quietly; one that fails leaves English
 * and is not asked for again on every redraw.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  hasMessage, onWords, onWordsWanted, prefetchCatalogParts, registerCatalog, registerCatalogParts, registerEnglishParts, setLocale, t,
  wordsPending,
} from './i18n.js';

registerCatalog('en', {
  'admin.alpha.title': 'Alpha',
  'admin.alpha.untranslated': 'Only English',
  'admin.beta.title': 'Beta',
  'admin.gamma.title': 'Gamma',
  'admin.delta.title': 'Delta',
  'admin.broken.title': 'Broken',
});

afterEach(() => setLocale('en'));

/** A part loader that counts its calls. */
function part(words, { fail = false } = {}) {
  const load = () => {
    load.calls += 1;
    return fail ? Promise.reject(new Error('offline')) : Promise.resolve(words);
  };
  load.calls = 0;
  return load;
}

describe('a catalog in parts', () => {
  it('fetches a part the first time one of its sentences is asked for, and that part only', async () => {
    const alpha = part({ 'admin.alpha.title': 'Alfa' });
    const beta = part({ 'admin.beta.title': 'Bêta' });
    registerCatalogParts({ '../i18n/sv/admin/alpha.json': alpha, '../i18n/sv/admin/beta.json': beta });
    await setLocale('sv');
    expect(alpha.calls + beta.calls).toBe(0);

    const wanted = [];
    const arrived = [];
    const stopWanted = onWordsWanted(() => wanted.push(1));
    const stopWords = onWords((name) => arrived.push(name));
    expect(t('admin.alpha.title')).toBe('Alpha'); // English while it is on its way
    expect(wanted).toHaveLength(1);
    expect(t('admin.alpha.title')).toBe('Alpha');
    await wordsPending();
    expect(alpha.calls).toBe(1);
    expect(wordsPending()).toBeNull();
    expect(arrived).toEqual(['sv']);
    expect(t('admin.alpha.title')).toBe('Alfa');
    // A sentence the part does not translate stays English, asked for no further.
    expect(t('admin.alpha.untranslated')).toBe('Only English');
    expect(alpha.calls).toBe(1);
    expect(wanted).toHaveLength(1);
    expect(beta.calls).toBe(0);
    stopWanted();
    stopWords();
  });

  it('fetches the rest ahead quietly, announcing only a part a sentence waited for', async () => {
    const gamma = part({ 'admin.gamma.title': 'Gamma (fi)' });
    const delta = part({ 'admin.delta.title': 'Delta (fi)' });
    registerCatalogParts({ '../i18n/fi/admin/gamma.json': gamma, '../i18n/fi/admin/delta.json': delta });
    await setLocale('fi');
    const arrived = [];
    const stop = onWords((name) => arrived.push(name));
    await prefetchCatalogParts('fi', (next) => next());
    stop();
    expect(gamma.calls).toBe(1);
    expect(delta.calls).toBe(1);
    expect(arrived).toEqual([]);
    expect(t('admin.gamma.title')).toBe('Gamma (fi)');
    expect(wordsPending()).toBeNull();
  });

  it('fetches ahead a few at a time when asked to, each part once', async () => {
    let out = 0;
    let most = 0;
    const slow = (words) => {
      const load = () => {
        load.calls += 1;
        out += 1;
        most = Math.max(most, out);
        return new Promise((resolve) => setTimeout(() => { out -= 1; resolve(words); }, 5));
      };
      load.calls = 0;
      return load;
    };
    const loads = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'].map((group) => [`../i18n/et/admin/${group}.json`, slow({ [`admin.${group}.title`]: group })]);
    registerCatalogParts(Object.fromEntries(loads));
    await prefetchCatalogParts('et', (next) => next(), 3);
    expect(most).toBe(3);
    for (const [, load] of loads) expect(load.calls).toBe(1);
  });

  it('leaves English when a part fails, without asking again on every redraw', async () => {
    const broken = part({}, { fail: true });
    registerCatalogParts({ '../i18n/nl/admin/broken.json': broken });
    await setLocale('nl');
    expect(t('admin.broken.title')).toBe('Broken');
    await wordsPending();
    expect(wordsPending()).toBeNull();
    expect(t('admin.broken.title')).toBe('Broken');
    expect(broken.calls).toBe(1);
  });

  it('takes no folder that is not a language, and never English', async () => {
    const english = part({ 'admin.alpha.title': 'Not this' });
    const odd = part({ 'admin.alpha.title': 'Nor this' });
    registerCatalogParts({ '../i18n/en/admin/alpha.json': english, '../i18n/not_a_tag!/admin/alpha.json': odd });
    await setLocale('en');
    expect(t('admin.alpha.title')).toBe('Alpha');
    expect(english.calls + odd.calls).toBe(0);
  });

  it('takes English parts only through registerEnglishParts: nothing said while one is on its way, never the id', async () => {
    const english = part({ 'admin.epsilon.title': 'Epsilon', 'admin.epsilon.color': 'Pick a color' });
    const other = part({ 'admin.epsilon.title': 'Not this' });
    registerEnglishParts({ '../i18n/en/admin/epsilon.json': english, '../i18n/sv/admin/epsilon.json': other });
    await setLocale('en');
    expect(english.calls).toBe(0);
    expect(hasMessage('admin.epsilon.title')).toBe(false);
    expect(t('admin.epsilon.title')).toBe('');
    expect(wordsPending()).not.toBeNull();
    await wordsPending();
    expect(t('admin.epsilon.title')).toBe('Epsilon');
    expect(english.calls).toBe(1);
    expect(other.calls).toBe(0);
  });

  it('spells an English part the British way once it is in', async () => {
    registerEnglishParts({ '../i18n/en/admin/zeta.json': part({ 'admin.zeta.color': 'Pick a color' }) });
    await setLocale('en-GB');
    expect(t('admin.zeta.color')).toBe('');
    await wordsPending();
    expect(t('admin.zeta.color')).toBe('Pick a colour');
  });

  it('fetches English parts ahead with the rest, and says the id of one that failed', async () => {
    const eta = part({ 'admin.eta.title': 'Eta' });
    const broken = part({}, { fail: true });
    registerEnglishParts({ '../i18n/en/admin/eta.json': eta, '../i18n/en/admin/theta.json': broken });
    await setLocale('en');
    await prefetchCatalogParts('en', (next) => next());
    expect(eta.calls).toBe(1);
    expect(t('admin.eta.title')).toBe('Eta');
    expect(wordsPending()).toBeNull();
    expect(t('admin.theta.title')).toBe('admin.theta.title');
  });
});
