/**
 * Games (#355), the second part: Draw it, guess it (the lines' code, the
 * canvas that adds to what it drew, the drawer's pad and what it sends, the
 * guess box kept through redraws, nobody's guess on the shared screen) and
 * Photo flashback (the photo on the shared screen only, years as years).
 * A made-up household.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CHUNK_MOST, createBoard, decodePoints, encodePoint, pointCount } from './ink.js';
import { placeChildren } from './parts.js';
import { createPlayPage } from './phone.js';
import { createGameScreen } from './screen.js';
import * as photos from './photos.js';
import * as sketch from './sketch.js';

const SAM = { id: 'p1', name: 'Sam', guest: true, kid: false, here: true, score: 0 };
const ROBIN = { id: 'p2', name: 'Robin', guest: false, kid: true, here: true, score: 0 };
const ctx = (extra = {}) => ({ session: { id: 's1', players: [SAM, ROBIN] }, send: vi.fn(), ...extra });

/** jsdom has no canvas: a 2D context that only keeps what it was asked to draw. */
const drawn = [];
const fake2d = new Proxy({}, {
  get: (target, name) => (name in target ? target[name] : (...args) => { drawn.push([name, ...args]); }),
  set: (target, name, value) => { target[name] = value; return true; },
});
HTMLCanvasElement.prototype.getContext = () => fake2d;

beforeEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  drawn.length = 0;
});

describe('the lines', () => {
  it('travel as four symbols a point and come back where they were', () => {
    const code = encodePoint(0.25, 0.5) + encodePoint(1, 0);
    expect(code).toHaveLength(8);
    const [a, b] = decodePoints(code);
    expect(a[0]).toBeCloseTo(0.25, 3);
    expect(a[1]).toBeCloseTo(0.5, 3);
    expect(b[0]).toBeCloseTo(1, 3);
    // Anything that isn't four symbols a point is skipped, never drawn.
    expect(decodePoints('AA!A' + code.slice(0, 4))).toHaveLength(1);
    expect(pointCount([[1, 0, code], [2, 1, code.slice(0, 4)]])).toBe(3);
  });

  it('a board adds to what it drew, and draws again after an undo', () => {
    const board = createBoard();
    const one = encodePoint(0.1, 0.1) + encodePoint(0.2, 0.2);
    board.show([[1, 0, one]]);
    const strokes = () => drawn.filter(([name]) => name === 'stroke').length;
    expect(strokes()).toBe(1);
    board.show([[1, 0, one + encodePoint(0.3, 0.3)], [2, 1, one]]);
    expect(board._drawn()).toEqual([[1, 0, 12], [2, 1, 8]]);
    // Only what was new: the first line's last piece and the second line.
    expect(strokes()).toBe(3);
    expect(drawn.filter(([name]) => name === 'fillRect')).toHaveLength(1);
    board.show([[1, 0, one + encodePoint(0.3, 0.3)]]);
    expect(board._drawn()).toEqual([[1, 0, 12]]);
    // An undo: the paper again, then the drawing.
    expect(drawn.filter(([name]) => name === 'fillRect')).toHaveLength(2);
    board.show([]);
    expect(board._drawn()).toEqual([]);
  });
});

describe("the drawer's pad", () => {
  function pad(options = {}) {
    const sent = [];
    let clock = 0;
    const ticks = [];
    const p = sketch.createPad({ send: (m) => sent.push(m), now: () => clock, every: (fn) => { ticks.push(fn); return ticks.length; }, stop: vi.fn(), ...options });
    document.body.append(p.node);
    const canvas = p.node.querySelector('canvas');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 });
    const at = (type, x, y) => canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }));
    return { p, sent, at, ticks, setClock: (t) => { clock = t; } };
  }

  it('sends a line in pieces as it is drawn, then undo and clear', () => {
    const { p, sent, at, ticks } = pad();
    at('pointerdown', 40, 30);
    at('pointermove', 41, 30); // too small a move: not a point
    at('pointermove', 80, 60);
    ticks[0]();
    at('pointermove', 120, 90);
    at('pointerup', 120, 90);
    expect(sent).toHaveLength(2);
    expect(sent[0].line).toMatchObject({ c: 1, w: 1, new: true });
    expect(sent[0].line.p).toHaveLength(8);
    expect(sent[1].line).toMatchObject({ c: 1, w: 1, new: false });
    expect(p._lines()[0][2]).toBe(sent[0].line.p + sent[1].line.p);
    p.node.querySelector('[data-key="undo"]').click();
    expect(sent.at(-1)).toEqual({ undo: true });
    expect(p._lines()).toEqual([]);
    // Nothing to clear: nothing sent.
    p.node.querySelector('[data-key="clear"]').click();
    expect(sent.at(-1)).toEqual({ undo: true });
  });

  it('never sends more points at once than the server takes', () => {
    const { sent, at } = pad();
    at('pointerdown', 0, 0);
    for (let i = 1; i <= CHUNK_MOST + 10; i += 1) at('pointermove', i * 3, i * 2);
    at('pointerup', 0, 0);
    expect(sent.length).toBeGreaterThan(1);
    expect(Math.max(...sent.map((m) => m.line.p.length / 4))).toBeLessThanOrEqual(CHUNK_MOST);
  });

  it('the eraser is the paper with the wide pen, and the inks are said by name', () => {
    const { p, sent, at } = pad();
    const eraser = p.node.querySelector('[data-key="ink-0"]');
    expect(eraser.textContent).toBe('Eraser');
    eraser.click();
    expect(p.node.querySelector('[data-key="ink-0"]').getAttribute('aria-pressed')).toBe('true');
    at('pointerdown', 10, 10);
    at('pointerup', 10, 10);
    expect(sent[0].line).toMatchObject({ c: 0, w: 2, new: true });
    expect(p.node.querySelector('[data-key="ink-2"]').getAttribute('aria-label')).toBe('Red');
  });

  it("takes the server's lines once it has been quiet a moment", () => {
    const { p, at, setClock } = pad();
    at('pointerdown', 10, 10);
    at('pointerup', 10, 10);
    const server = [[3, 0, encodePoint(0.5, 0.5)]];
    p.sync(server);
    expect(p._lines()[0][0]).toBe(1);
    setClock(5000);
    p.sync(server);
    expect(p._lines()).toEqual(server);
  });
});

describe('Draw it, guess it on the screens', () => {
  const draw = (extra = {}) => ({ phase: 'draw', drawer: 'p2', n: 1, of: 2, left: 30, answers: 'type', word: null,
    lines: [[1, 1, encodePoint(0.2, 0.2) + encodePoint(0.4, 0.4)]], pattern: ['_', '_', '_'], right: {}, drawer_gained: 0, ...extra });

  it('the shared screen shows the drawing and the blanks, then the word', () => {
    const c = ctx();
    const node = sketch.shared(draw(), c);
    expect(node.textContent).toContain('Robin is drawing');
    expect(node.textContent).toContain('_ _ _');
    expect(node.querySelector('canvas').getAttribute('aria-label')).toBe("Robin's drawing");
    const again = sketch.shared(draw({ right: { p1: 420 } }), c);
    // The same canvas all turn long.
    expect(again.querySelector('canvas')).toBe(node.querySelector('canvas'));
    expect(again.textContent).toContain('1 of 1 got it');
    const shown = sketch.shared(draw({ phase: 'reveal', word: 'cat', right: { p1: 420 }, drawer_gained: 100 }), c);
    expect(shown.textContent).toContain('It was: cat');
    expect(shown.textContent).toContain('Robin gets +100 for drawing');
  });

  it("a guesser's box is kept through redraws, and only their phone says close", () => {
    const c = ctx({ session: { id: 's2', players: [SAM, ROBIN] } });
    const view = { ...draw(), role: 'guess', mine: null, tried: null, score: 0 };
    const node = sketch.phone(view, c);
    document.body.append(node);
    const input = node.querySelector('input');
    input.value = 'cta';
    const next = sketch.phone({ ...view, left: 29, tried: 'close' }, c);
    expect(next).toBe(node);
    expect(node.querySelector('input')).toBe(input);
    expect(input.value).toBe('cta');
    expect(node.textContent).toContain('So close!');
    node.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(c.send).toHaveBeenCalledWith({ guess: 'cta' });
    expect(input.value).toBe('');
    sketch.phone({ ...view, mine: 380 }, c);
    expect(node.textContent).toContain('You got it! +380');
    expect(node.querySelector('input')).toBeNull();
  });

  it('a young guesser picks from six, once', () => {
    const c = ctx({ session: { id: 's3', players: [SAM, ROBIN] } });
    const view = { ...draw({ answers: 'pick' }), role: 'guess', picks: ['cat', 'dog', 'sun', 'car', 'egg', 'hat'], mine: null, tried: null };
    const node = sketch.phone(view, c);
    node.querySelector('[data-pick="2"]').click();
    expect(c.send).toHaveBeenCalledWith({ pick: 2 });
    sketch.phone({ ...view, tried: 'out' }, c);
    expect([...node.querySelectorAll('[data-pick]')].every((b) => b.disabled)).toBe(true);
    expect(node.textContent).toContain('Not this time.');
  });

  it('the drawer picks a word, then draws it', () => {
    const c = ctx({ session: { id: 's4', players: [SAM, ROBIN] } });
    const choose = sketch.phone({ phase: 'choose', role: 'draw', n: 1, of: 2, left: 10, offer: ['cat', 'kite', 'owl'] }, c);
    expect(choose.textContent).toContain('Your turn to draw!');
    choose.querySelector('[data-word="1"]').click();
    expect(c.send).toHaveBeenCalledWith({ word: 1 });
    const drawing = sketch.phone({ phase: 'draw', role: 'draw', n: 1, of: 2, left: 70, word: 'kite', lines: [], guessed: 0, guessers: 1 }, c);
    expect(drawing.textContent).toContain('Draw: kite');
    const canvas = drawing.querySelector('canvas');
    sketch.phone({ phase: 'draw', role: 'draw', n: 1, of: 2, left: 69, word: 'kite', lines: [], guessed: 1, guessers: 1 }, c);
    expect(drawing.querySelector('canvas')).toBe(canvas);
    expect(drawing.textContent).toContain('1 of 1 got it');
  });

  it("a phone's page keeps the pad where it is when a state comes in", () => {
    const made = [];
    const socket = (options) => { const conn = { options, sent: [], send: (m) => conn.sent.push(m), close: vi.fn() }; made.push(conn); return conn; };
    localStorage.setItem('hd.games.player', JSON.stringify({ token: 'kept', session: 's5' }));
    const page = createPlayPage({ post: vi.fn(), socket, speak: vi.fn() });
    document.body.append(page.node);
    page.start();
    const state = (left) => ({ type: 'state', you: { id: 'p2', name: 'Robin' },
      session: { id: 's5', game: 'sketch', phase: 'playing', players: [SAM, ROBIN], may_start: true },
      view: { phase: 'draw', role: 'draw', n: 1, of: 2, left, word: 'kite', lines: [], guessed: 0, guessers: 1 } });
    made[0].options.onMessage(state(60));
    const canvas = page.node.querySelector('canvas');
    const removed = vi.fn();
    const watch = new MutationObserver((records) => { if (records.some((r) => [...r.removedNodes].some((n) => n.contains?.(canvas)))) removed(); });
    watch.observe(page.node, { childList: true, subtree: true });
    made[0].options.onMessage(state(59));
    return Promise.resolve().then(() => {
      watch.disconnect();
      expect(page.node.querySelector('canvas')).toBe(canvas);
      expect(removed).not.toHaveBeenCalled();
    });
  });

  it('puts nodes in order, moving none that is already in place', () => {
    const root = document.createElement('div');
    const keep = document.createElement('i');
    root.append(document.createElement('b'), keep);
    const head = document.createElement('h1');
    placeChildren(root, [head, keep, null]);
    expect([...root.children]).toEqual([head, keep]);
  });
});

describe('Photo flashback on the screens', () => {
  const q = { n: 1, of: 5, kind: 'year', params: {}, options: [2018, 2019, 2020, 2021], months: false, left: 12, photo: 3 };

  it('the shared screen shows the photo from the game, the year as a year', () => {
    const c = ctx({ session: { id: 's1', players: [SAM, ROBIN], photos: '/api/games/photos/s1/{n}?k=key' } });
    const node = photos.shared({ phase: 'question', q, answered: [], gained: {} }, c);
    const img = node.querySelector('img');
    expect(img.getAttribute('src')).toBe('/api/games/photos/s1/3?k=key');
    expect(img.getAttribute('alt')).toBe('The photo');
    expect(node.textContent).toContain('What year was this photo taken?');
    expect(node.textContent).toContain('2019');
    expect(node.textContent).not.toContain('2,019');
    // The same picture through the clock's redraws.
    const again = photos.shared({ phase: 'question', q: { ...q, left: 11 }, answered: [], gained: {} }, c);
    expect(again.querySelector('img')).toBe(img);
  });

  it('a phone gets the question and the answers, never the photo', () => {
    const c = ctx({ session: { id: 's1', players: [SAM], photos: '/api/games/photos/s1/{n}?k=key' } });
    const node = photos.phone({ phase: 'question', q: { ...q, kind: 'place', options: ['Lisbon', 'Kyoto', 'Cairo', 'Portland'] }, mine: null }, c);
    expect(node.querySelector('img')).toBeNull();
    expect(node.textContent).toContain('Where was this photo taken?');
    expect(node.textContent).toContain('Look at the photo on the screen.');
    node.querySelector('[data-choice="1"]').click();
    expect(c.send).toHaveBeenCalledWith({ choice: 1, n: 1 });
  });

  it("the picker says why it isn't offered on a screen without dated photos", async () => {
    const made = [];
    const socket = (options) => { const conn = { options, send: vi.fn(), close: vi.fn() }; made.push(conn); return conn; };
    const s = createGameScreen({ pass: () => Promise.resolve('pass'), socket, origin: 'http://homeframe.local' });
    document.body.append(s.node);
    await s.start();
    made[0].options.onStatus('open');
    made[0].options.onMessage({ type: 'idle', games: [
      { id: 'sketch', offered: true, options: {} },
      { id: 'photos', offered: false, why: 'no_photos', options: {} },
    ] });
    const card = s.node.querySelector('[data-key="game-photos"]');
    expect(card.disabled).toBe(true);
    expect(card.textContent).toContain("Needs at least 3 of this screen's photos");
    expect(s.node.querySelector('[data-key="game-sketch"]').textContent).toContain('Draw it, guess it');
  });
});
