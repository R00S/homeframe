/**
 * Playing now (#342, core/games.js): the cache the glance and the People
 * sheet read, its words in each case, and the People sheet's section.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGames, onGames, gameLine, gameLines, setGames } from './games.js';
import { setLocale } from './i18n.js';
import { playingSection } from '../pages/window-house-sheets.js';

const ROBIN = { console: 'ps5', name: 'PS5', room: 'den', game: 'Astro Bot', person: 'local_robin', person_name: 'Robin', since: '2026-12-29T16:00:00Z' };
const PC = { console: 'pc', name: 'Gaming PC', room: 'office', game: '', person: '', person_name: '', since: '2026-12-29T16:05:00Z' };
const plain = (text) => text.replace(/[\u2066-\u2069]/g, '');

afterEach(() => {
  setGames(null);
  return setLocale('en');
});

describe('playing now', () => {
  it('is null with the feature off, and a list while on', () => {
    setGames({ on: false });
    expect(getGames()).toBe(null);
    setGames({ on: true, playing: [] });
    expect(getGames()).toEqual([]);
    const seen = vi.fn();
    const stop = onGames(seen);
    setGames({ on: true, playing: [ROBIN] });
    expect(seen).toHaveBeenCalledWith([ROBIN]);
    stop();
    setGames({ on: true, playing: [] });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('says who plays what, and what it can when the names are not known', () => {
    expect(plain(gameLine(ROBIN))).toBe('Robin is playing Astro Bot on the PS5');
    expect(plain(gameLine({ ...ROBIN, game: '' }))).toBe('Robin is on the PS5');
    expect(plain(gameLine({ ...ROBIN, person_name: '' }))).toBe('Astro Bot on the PS5');
    expect(plain(gameLine(PC))).toBe('The Gaming PC is on');
    expect(gameLines([ROBIN, PC], 1)).toHaveLength(1);
    expect(gameLines(null)).toEqual([]);
  });

  it('says it in German and Arabic', async () => {
    await setLocale('de');
    expect(plain(gameLine(ROBIN))).toBe('Robin spielt Astro Bot (PS5)');
    await setLocale('ar');
    expect(plain(gameLine(ROBIN))).toBe('Robin: Astro Bot على PS5');
  });

  it('gives the People sheet a row a console, and hides it while nothing plays', () => {
    setGames({ on: true, playing: [] });
    const part = playingSection(getGames, onGames);
    expect(part.node.hidden).toBe(true);
    setGames({ on: true, playing: [ROBIN, PC] });
    expect(part.node.hidden).toBe(false);
    const names = [...part.node.querySelectorAll('.hd-win__row-name')].map((n) => plain(n.textContent));
    expect(names).toEqual(['Robin is playing Astro Bot on the PS5', 'The Gaming PC is on']);
    expect(part.node.querySelector('.hd-win__row-level').textContent).toMatch(/^since /);
    part.destroy();
    setGames({ on: true, playing: [] });
    expect(part.node.hidden).toBe(false);  // let go: no longer repainted
  });
});
