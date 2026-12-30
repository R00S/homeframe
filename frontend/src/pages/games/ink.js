/**
 * Draw it, guess it's lines (backend games/sketch.py): how a drawing travels
 * and how it is put on a canvas. A line is `[ink, width, points]`: the points
 * on a 4096 by 3072 grid, two symbols of `ALPHABET` a coordinate. The phone
 * that draws encodes them; the shared screen and the phone decode them.
 */

export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const GRID_X = 4096;
export const GRID_Y = 3072;
/** The server's limits (sketch.py): points a move, points in a drawing. */
export const CHUNK_MOST = 64;
export const DRAWING_MOST = 6000;
/** Ink 0 is the paper (the eraser); 1..7 the inks, by the names the screens say. */
export const INKS = ['#ffffff', '#1d1d1f', '#d93a2b', '#2f6fd6', '#2e9e4f', '#f2b705', '#8a5a2b', '#8e44ad'];
export const INK_NAMES = ['eraser', 'black', 'red', 'blue', 'green', 'yellow', 'brown', 'purple'];
/** The three pen widths, as a share of the drawing's width. */
export const WIDTHS = [0.008, 0.018, 0.045];

const INDEX = Object.fromEntries([...ALPHABET].map((ch, i) => [ch, i]));

const clamp = (v, most) => Math.max(0, Math.min(most - 1, Math.round(v)));

/** One point (0..1 across and down) as its four symbols. */
export function encodePoint(x, y) {
  const gx = clamp(x * GRID_X, GRID_X);
  const gy = clamp(y * GRID_Y, GRID_Y);
  return [gx >> 6, gx & 63, gy >> 6, gy & 63].map((n) => ALPHABET[n]).join('');
}

/** A line's points, 0..1 across and down; anything not made of four symbols a point is skipped. */
export function decodePoints(p = '') {
  const out = [];
  for (let i = 0; i + 3 < p.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => INDEX[p[i + k]]);
    if (v.some((n) => n === undefined)) continue;
    out.push([((v[0] << 6) | v[1]) / GRID_X, ((v[2] << 6) | v[3]) / GRID_Y]);
  }
  return out;
}

export function pointCount(lines = []) {
  return lines.reduce((n, line) => n + Math.floor((line[2]?.length ?? 0) / 4), 0);
}

/** A piece of a line: its points from `from` on (the earlier ones are drawn already). */
function stroke(g, line, w, h, from = 0) {
  const points = decodePoints(line[2]);
  if (!points.length) return;
  g.strokeStyle = INKS[line[0]] ?? INKS[1];
  g.fillStyle = g.strokeStyle;
  g.lineWidth = Math.max(1, (WIDTHS[line[1]] ?? WIDTHS[1]) * w);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const start = Math.max(0, from - 1);
  if (points.length === 1 && from === 0) {
    g.beginPath();
    g.arc(points[0][0] * w, points[0][1] * h, g.lineWidth / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  g.moveTo(points[start][0] * w, points[start][1] * h);
  for (let i = start + 1; i < points.length; i += 1) g.lineTo(points[i][0] * w, points[i][1] * h);
  g.stroke();
}

/**
 * A canvas that shows a drawing, keeping what it already drew: new lines and
 * new points are added, anything else (an undo, a clear) draws it again.
 * Without a canvas to draw on (a test's page), it keeps count and draws nothing.
 */
export function createBoard({ label = '' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'hd-games__canvas';
  canvas.width = 1200;
  canvas.height = 900;
  canvas.setAttribute('role', 'img');
  if (label) canvas.setAttribute('aria-label', label);
  let g = null;
  try { g = canvas.getContext('2d'); } catch { g = null; }
  let drawn = []; // [ink, width, points-length] of each line on the canvas

  function paper() {
    if (!g) return;
    g.fillStyle = INKS[0];
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  paper();

  function show(lines = []) {
    const grows = drawn.length <= lines.length && drawn.every((d, i) => {
      const line = lines[i];
      return line[0] === d[0] && line[1] === d[1] && (line[2]?.length ?? 0) >= d[2]
        && (i === drawn.length - 1 || line[2].length === d[2]);
    });
    if (!grows) {
      paper();
      drawn = [];
    }
    lines.forEach((line, i) => {
      const had = drawn[i]?.[2] ?? 0;
      if (had === (line[2]?.length ?? 0)) return;
      if (g) stroke(g, line, canvas.width, canvas.height, had / 4);
      drawn[i] = [line[0], line[1], line[2]?.length ?? 0];
    });
  }

  return { node: canvas, show, _drawn: () => drawn.map((d) => [...d]) };
}
