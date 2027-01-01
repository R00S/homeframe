/**
 * A made-up game for the UI crawl's page (crawl-harness.js), in place of the
 * game socket (pages/games/io.js): the games to pick, a lobby with two
 * players who joined, each game under way (the Kids' quiz, Household
 * trivia's general question with its credit, a drawing being guessed, a photo's year), and the scores. Nothing
 * leaves the page. What it answers has the shapes the server's views have
 * (backend games/sessions.py shared_view).
 */

import { encodePoint } from '../pages/games/ink.js';

const GAMES = [
  { id: 'quiz', offered: true, options: { subject: ['both', 'math', 'spelling'], count: [10, 5, 15], level: [2, 1, 3, 4] } },
  { id: 'trivia', offered: true, options: { mix: ['both', 'house', 'general'], ages: ['family', 'kids'], count: [8, 5, 12] } },
  { id: 'sketch', offered: true, options: { words: ['family', 'kids'], answers: ['type', 'pick'], seconds: [80, 60, 100], rounds: [1, 2, 3] } },
  { id: 'photos', offered: true, options: { count: [8, 5, 12], ask: ['both', 'year', 'place'] } },
];

/** A made-up drawing: a house with a sun, as the drawer's phone would send it. */
const line = (...xy) => xy.map(([x, y]) => encodePoint(x, y)).join('');
const HOUSE = [
  [1, 1, line([0.3, 0.75], [0.3, 0.45], [0.5, 0.25], [0.7, 0.45], [0.7, 0.75], [0.3, 0.75])],
  [3, 0, line([0.45, 0.75], [0.45, 0.6], [0.55, 0.6], [0.55, 0.75])],
  [5, 2, line([0.85, 0.15], [0.86, 0.16])],
];
/** A made-up photo: hills under a sky, drawn here (the crawl has no picture library). */
const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#9cc9e8"/><circle cx="320" cy="70" r="34" fill="#f6d36b"/><path d="M0 220 Q100 150 200 210 T400 190 V300 H0Z" fill="#5f9e55"/></svg>')}`;

function session(game, phase, names) {
  const players = names.map((name, i) => ({ id: `p${i + 1}`, name, guest: i > 0, kid: i === 0, colour: i ? '#2f7d6d' : '#b5562f', here: i !== 1, score: phase === 'results' ? 7 - i * 2 : 0 }));
  return {
    id: 'crawl', game, phase, options: {}, code: 'ACDEF', join: 'crawl-join', manifest: GAMES.find((g) => g.id === game),
    players, paid: phase === 'results' && game === 'quiz' ? { p1: { points: 6, minutes: 15 } } : {}, error: null,
    ...(game === 'photos' ? { photos: PHOTO } : {}),
  };
}

function view(game, players) {
  if (game === 'quiz') {
    return { subject: 'both', count: 10, players: Object.fromEntries(players.map((p, i) => [p.id, { done: i === 2, asked: 3 + i * 3, right: 2 + i, level: 2 }])) };
  }
  if (game === 'sketch') {
    return { phase: 'draw', drawer: players[1].id, n: 2, of: 6, left: 42, answers: 'type', word: null,
      lines: HOUSE, pattern: ['_', '_', '_', '_', '_'], right: { [players[0].id]: 420 }, drawer_gained: 100 };
  }
  if (game === 'photos') {
    return { phase: 'question', answered: ['p1'], gained: {}, empty: false,
      q: { n: 3, of: 8, kind: 'year', params: {}, options: [2016, 2017, 2018, 2019], months: false, left: 11, total: 20, photo: 0 } };
  }
  // A general question (the longer text, and the set's credit under it), as a mixed game asks one.
  return { phase: 'question', answered: ['p1'], gained: {}, empty: false,
    q: { n: 1, of: 8, kind: 'general', params: {}, text: 'Which car tire manufacturer is famous for its "Eagle" brand of tires, and is the official tire supplier of NASCAR?',
      lang: 'en', options: ['Goodyear', 'Pirelli', 'Bridgestone', 'Michelin'], months: false, left: 14, total: 20,
      credit: { source: 'Open Trivia Database', url: 'https://opentdb.com', license: 'CC BY-SA 4.0' } } };
}

/** A stand-in for gameSocket: answers the screen's messages as the server would. */
export function crawlGameSocket(names = ['Robin', 'Sam', 'Alex']) {
  return ({ onMessage, onStatus = () => {} }) => {
    let game = null;
    let gone = false;
    const say = (msg) => setTimeout(() => { if (!gone) onMessage(msg); }, 0);
    const state = (phase) => {
      const s = session(game, phase, names);
      say({ type: 'state', role: 'screen', session: s, view: phase === 'playing' ? view(game, s.players) : null });
    };
    setTimeout(() => {
      if (gone) return;
      onStatus('open');
      say({ type: 'idle', games: GAMES });
    }, 0);
    return {
      send(msg) {
        if (msg.type === 'open') { game = msg.game; state('lobby'); }
        else if (msg.type === 'start' && game) state('playing');
        else if (msg.type === 'next' && game) state('results');
        else if (msg.type === 'end') { game = null; say({ type: 'idle', games: GAMES }); }
      },
      close() { gone = true; },
      get open() { return !gone; },
    };
  };
}
