/** Help's search in the demo (#396): the captured articles, searched in the browser. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { queryWords, searchHelp } from './help.js';
import { createServer } from './server.js';

const capture = JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/capture.json'), 'utf8'));

describe('Help search in the demo', () => {
  it('drops the words that say nothing and takes the plural off, as the server does', () => {
    expect(queryWords("Why isn't my camera showing the lights?")).toEqual(['camera', 'showing', 'light']);
    expect(queryWords('the a')).toEqual([]);
  });

  it('finds the camera articles for "camera", the title first', async () => {
    const server = createServer({ capture });
    const answer = await server.request('GET', new URL('http://demo/api/help/search?q=camera'), '');
    expect(answer.status).toBe(200);
    const names = answer.body.results.map((r) => r.name);
    // The two with "camera" in their title first.
    expect(names.slice(0, 2).sort()).toEqual(['cameras-from-home-assistant', 'go2rtc']);
    for (const r of answer.body.results) expect(r.line).not.toMatch(/[#*`]|\]\(/);
  });

  it('needs every word when an article has them all, and finds nothing for nonsense', () => {
    const http = {
      '/api/help': { body: { articles: [{ name: 'a', title: 'Door locks' }, { name: 'b', title: 'Doorbell' }] } },
      '/api/help/a': { body: { markdown: '# Door locks\n\nLock the front door from a screen.' } },
      '/api/help/b': { body: { markdown: '# Doorbell\n\nThe door rings.' } },
    };
    expect(searchHelp(http, 'front door lock').results.map((r) => r.name)).toEqual(['a']);
    expect(searchHelp(http, 'doorbell').results.map((r) => r.name)).toEqual(['b']);
    expect(searchHelp(http, 'zzzz').results).toEqual([]);
  });

  it('counts an article\'s keywords, and a keyword phrase said whole', () => {
    const http = {
      '/api/help': { body: { articles: [{ name: 'blank', title: 'A blank screen' }, { name: 'tv', title: 'TV' }] } },
      '/api/help/blank': { body: { markdown: '# A blank screen\n\nWake it.', keywords: ['black', 'won\'t wake'] } },
      '/api/help/tv': { body: { markdown: '# TV\n\nThe screen is black when it sleeps.' } },
    };
    expect(searchHelp(http, 'my tablet is black').results.map((r) => r.name)).toEqual(['blank', 'tv']);
    expect(searchHelp(http, "it won't wake").results[0].name).toBe('blank');
  });
});
