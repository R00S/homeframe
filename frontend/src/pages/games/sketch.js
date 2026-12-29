/**
 * Draw it, guess it's two views (backend games/sketch.py).
 *
 * The shared screen: whose turn it is, the drawing as it is drawn (./ink.js),
 * the word as blanks (a letter comes halfway), who got it, and the word at the
 * end of the turn. Never anybody's guess.
 *
 * A phone: the drawer picks one of three words, then draws it on a pad with a
 * few inks, an eraser, two pens, undo and clear; a line goes to the server in
 * pieces as it is drawn. Everyone else types their guess (or picks it from
 * six), and only their own phone says whether it was close.
 *
 * The pad and the guess box are made once a turn and kept through every redraw
 * (`keeper`, `placeChildren` in ./parts.js): a state arrives every second, and
 * a finger halfway through a line, or a half-typed guess, must not notice.
 */

import { el } from '../../core/dom.js';
import { formatNumber, t } from '../../core/i18n.js';
import { CHUNK_MOST, DRAWING_MOST, INKS, INK_NAMES, createBoard, encodePoint, pointCount } from './ink.js';
import { face, keeper, placeChildren } from './parts.js';
import * as hg from './parts.js';

const parts = keeper();
/** How often a line being drawn is sent on, and how far a finger moves before a point counts. */
const SEND_MS = 120;
const STEP = 0.004;
/** After this long without sending, the drawer's pad takes the server's lines as the truth. */
const SETTLE_MS = 1500;

const nameOf = (ctx, id) => (ctx.session.players ?? []).find((p) => p.id === id)?.name ?? '';

/** The word as its blanks: "_ _ _" with a space between words, read in the word's own direction. */
export function patternText(pattern = []) {
  return pattern.map((ch) => (ch === ' ' ? '\u2003' : ch)).join(' ');
}

function clock(view) {
  return view.phase === 'reveal' ? null
    : el('span', { class: 'hd-games__clock', attrs: { role: 'timer' }, text: t('games.trivia.left', { seconds: view.left ?? 0 }) });
}

function head(view) {
  return el('div', { class: 'hd-games__head', children: [
    hg.sub('span', { text: t('games.sketch.turn', { n: view.n, of: view.of }) }),
    clock(view),
  ] });
}

// --- the shared screen ------------------------------------------------------------

export function shared(view, ctx) {
  if (!view) return el('div', { class: 'hd-games__sketch' });
  const drawer = nameOf(ctx, view.drawer);
  const part = parts(`screen:${ctx.session.id}:${view.n}`, () => {
    const board = createBoard({ label: t('games.sketch.drawing', { name: drawer }) });
    return { board, node: el('div', { class: 'hd-games__sketch' }), paper: el('div', { class: 'hd-games__paper', children: [board.node] }) };
  });
  part.board.show(view.lines ?? []);
  const players = ctx.session.players ?? [];
  const guessers = players.filter((p) => p.id !== view.drawer);
  const right = view.right ?? {};
  const children = [head(view)];
  if (view.phase === 'choose') {
    children.push(hg.big('p', { attrs: { role: 'status' }, text: t('games.sketch.choosing', { name: drawer }) }));
  } else {
    children.push(
      hg.sub('p', { text: t('games.sketch.drawer', { name: drawer }) }),
      part.paper,
      view.phase === 'reveal'
        ? hg.ask('p', { attrs: { role: 'status' }, text: t('games.sketch.itWas', { word: view.word ?? '' }) })
        : hg.ask('p', { class: 'hd-games__blanks', attrs: { dir: 'auto', 'aria-label': t('games.sketch.letters', { count: (view.pattern ?? []).filter((c) => c !== ' ').length }) }, text: patternText(view.pattern) }),
      hg.sub('p', { attrs: { role: 'status' }, text: t('games.sketch.guessed', { count: Object.keys(right).length, total: guessers.length }) }),
      hg.chips('ul', { children: guessers.filter((p) => right[p.id]).map((p) => hg.chip('li', {
        class: 'is-right',
        children: [face(p), el('span', { attrs: { dir: 'auto' }, text: p.name }),
          view.phase === 'reveal' ? el('b', { text: `+${formatNumber(right[p.id])}` }) : null],
      })) }),
    );
    if (view.phase === 'reveal') {
      children.push(hg.note('p', { text: Object.keys(right).length
        ? t('games.sketch.drawerGained', { name: drawer, gained: formatNumber(view.drawer_gained ?? 0) })
        : t('games.sketch.nobody') }));
    }
  }
  part.node.replaceChildren(...children);
  return part.node;
}

// --- the drawer's pad ----------------------------------------------------------------

/**
 * The pad a drawer draws on: a canvas that takes a finger or a pen, and the
 * tools. `send(move)` takes a line's pieces, an undo and a clear.
 */
export function createPad({ send, lines = [], now = () => Date.now(), every = (fn, ms) => setInterval(fn, ms), stop = (id) => clearInterval(id) } = {}) {
  const board = createBoard({ label: t('games.sketch.pad') });
  const canvas = board.node;
  canvas.classList.add('is-pad');
  let mine = lines.map((line) => [...line]);
  let ink = 1;
  let pen = 1;
  let current = null; // { line, fresh, last: [x, y] }
  let pending = '';
  let timer = null;
  let lastSent = 0;
  board.show(mine);

  function flush() {
    if (!current || !pending) return;
    send({ line: { c: current.line[0], w: current.line[1], p: pending, new: current.fresh } });
    current.fresh = false;
    pending = '';
    lastSent = now();
  }

  function at(event) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    return [Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      Math.min(1, Math.max(0, (event.clientY - box.top) / box.height))];
  }

  function add(point, force = false) {
    if (!current || !point || pointCount(mine) >= DRAWING_MOST) return;
    const last = current.last;
    if (!force && last && Math.hypot(point[0] - last[0], point[1] - last[1]) < STEP) return;
    const code = encodePoint(point[0], point[1]);
    current.line[2] += code;
    current.last = point;
    pending += code;
    board.show(mine);
    if (pending.length >= CHUNK_MOST * 4) flush();
  }

  function end() {
    if (!current) return;
    flush();
    current = null;
    if (timer !== null) stop(timer);
    timer = null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (current) end();
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    current = { line: [ink, ink === 0 ? 2 : pen, ''], fresh: true, last: null };
    mine.push(current.line);
    add(at(event), true);
    timer = every(flush, SEND_MS);
  });
  canvas.addEventListener('pointermove', (event) => { if (current) add(at(event)); });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, end);

  const tool = (key, text, onClick, { on = false, swatch = null } = {}) => hg.chip('button', {
    class: [on ? 'is-on' : null, swatch ? 'hd-games__ink' : null],
    style: swatch ? { '--hd-games-ink': swatch } : null,
    attrs: { type: 'button', 'aria-pressed': /^(ink|pen)-/.test(key) ? String(on) : null, 'aria-label': swatch ? text : null, title: swatch ? text : null },
    dataset: { key }, text: swatch ? null : text,
    on: { click: onClick },
  });
  const tools = el('div', { class: 'hd-games__tools', attrs: { role: 'group', 'aria-label': t('games.sketch.tools') } });

  function drawTools() {
    tools.replaceChildren(
      ...INKS.map((colour, i) => (i === 0 ? null : tool(`ink-${i}`, t(`games.sketch.ink.${INK_NAMES[i]}`), () => { ink = i; drawTools(); }, { on: ink === i, swatch: colour }))),
      tool('ink-0', t('games.sketch.ink.eraser'), () => { ink = 0; drawTools(); }, { on: ink === 0 }),
      tool('pen-0', t('games.sketch.thin'), () => { pen = 0; if (ink === 0) ink = 1; drawTools(); }, { on: ink !== 0 && pen === 0 }),
      tool('pen-1', t('games.sketch.thick'), () => { pen = 1; if (ink === 0) ink = 1; drawTools(); }, { on: ink !== 0 && pen === 1 }),
      tool('undo', t('games.sketch.undo'), () => {
        end();
        if (!mine.length) return;
        mine = mine.slice(0, -1);
        board.show(mine);
        send({ undo: true });
        lastSent = now();
      }),
      tool('clear', t('games.sketch.clear'), () => {
        end();
        if (!mine.length) return;
        mine = [];
        board.show(mine);
        send({ clear: true });
        lastSent = now();
      }),
    );
  }
  drawTools();

  return {
    node: el('div', { class: 'hd-games__pad', children: [el('div', { class: 'hd-games__paper', children: [canvas] }), tools] }),
    /** The server's lines: taken as they are once this pad has been quiet a moment (a piece it refused, a reload). */
    sync(lines = []) {
      if (current || pending || now() - lastSent < SETTLE_MS) return;
      if (JSON.stringify(lines) === JSON.stringify(mine)) return;
      mine = lines.map((line) => [...line]);
      board.show(mine);
    },
    end,
    _lines: () => mine.map((line) => [...line]),
  };
}

// --- a phone ---------------------------------------------------------------------

function drawerPhone(view, ctx, part) {
  if (view.phase === 'choose') {
    return [
      hg.big('p', { text: t('games.sketch.yourTurn') }),
      hg.options('div', { attrs: { role: 'group' }, children: (view.offer ?? []).map((word, i) => el('button', {
        class: 'hd-games__option', attrs: { type: 'button', dir: 'auto' }, dataset: { word: i }, text: word,
        on: { click: () => ctx.send({ word: i }) },
      })) }),
    ];
  }
  if (view.phase === 'draw') {
    part.pad ??= createPad({ send: ctx.send, lines: view.lines ?? [] });
    part.pad.sync(view.lines ?? []);
    return [
      hg.ask('p', { attrs: { dir: 'auto' }, text: t('games.sketch.draw', { word: view.word ?? '' }) }),
      hg.sub('p', { attrs: { role: 'status' }, text: t('games.sketch.guessed', { count: view.guessed ?? 0, total: view.guessers ?? 0 }) }),
      part.pad.node,
    ];
  }
  part.pad?.end();
  return [hg.ask('p', { attrs: { role: 'status' }, text: t('games.sketch.itWas', { word: view.word ?? '' }) })];
}

function guessBox(ctx) {
  const input = el('input', {
    class: ['hd-input', 'hd-games__input'],
    attrs: { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: '40', enterkeyhint: 'send', 'aria-label': t('games.sketch.guess'), placeholder: t('games.sketch.guess'), dir: 'auto' },
  });
  const form = el('form', { class: 'hd-games__form', children: [
    input,
    hg.btn('button', { class: ['is-primary'], attrs: { type: 'submit' }, text: t('games.sketch.send') }),
  ] });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const guess = input.value.trim();
    if (!guess) return;
    ctx.send({ guess });
    input.value = '';
    input.focus({ preventScroll: true });
  });
  return form;
}

function guesserPhone(view, ctx, part) {
  const drawer = nameOf(ctx, view.drawer);
  if (view.phase === 'choose') return [hg.big('p', { attrs: { role: 'status' }, text: t('games.sketch.choosing', { name: drawer }) })];
  const out = [hg.sub('p', { text: t('games.sketch.drawer', { name: drawer }) })];
  if (view.phase === 'reveal') {
    out.push(hg.ask('p', { attrs: { role: 'status' }, text: t('games.sketch.itWas', { word: view.word ?? '' }) }));
  } else {
    out.push(hg.ask('p', { class: 'hd-games__blanks', attrs: { dir: 'auto' }, text: patternText(view.pattern) }));
  }
  const done = view.mine !== null && view.mine !== undefined;
  if (done) {
    out.push(hg.said('p', { class: 'is-right', attrs: { role: 'status' }, text: t('games.sketch.right', { gained: formatNumber(view.mine) }) }));
    return out;
  }
  if (view.phase !== 'draw') {
    out.push(hg.said('p', { attrs: { role: 'status' }, text: t('games.trivia.wrong') }));
    return out;
  }
  if (view.answers === 'pick') {
    const out_ = view.tried === 'out';
    out.push(hg.sub('p', { text: t('games.sketch.pickOne') }), hg.options('div', { attrs: { role: 'group' }, children: (view.picks ?? []).map((word, i) => el('button', {
      class: 'hd-games__option', attrs: { type: 'button', dir: 'auto', disabled: out_ }, dataset: { pick: i }, text: word,
      on: { click: () => ctx.send({ pick: i }) },
    })) }));
    if (out_) out.push(hg.said('p', { attrs: { role: 'status' }, text: t('games.sketch.out') }));
    return out;
  }
  part.guess ??= guessBox(ctx);
  out.push(hg.sub('p', { text: t('games.sketch.watch') }), part.guess);
  if (view.tried) out.push(hg.said('p', { attrs: { role: 'status' }, text: t(`games.sketch.tried.${view.tried}`) }));
  return out;
}

export function phone(view, ctx) {
  if (!view?.role) return hg.mine('div');
  const part = parts(`phone:${ctx.session.id}:${view.n}:${view.role}`, () => ({ node: hg.mine('div', { class: 'hd-games__sketch' }), pad: null, guess: null }));
  const children = [head(view), ...(view.role === 'draw' ? drawerPhone(view, ctx, part) : guesserPhone(view, ctx, part))];
  placeChildren(part.node, children);
  return part.node;
}
