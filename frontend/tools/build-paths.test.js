/**
 * The build's own tools find their files by their own place, never by a path
 * with "frontend" in it: the release image copies frontend/ to /build
 * (deploy/Dockerfile), so a regex or a join that names the folder matches
 * nothing there and the image builds something else than CI did (the
 * screens' grouped files, December 2026). Every tool the admin and the image
 * build run is read here, comments left out.
 *
 * It reports what it read (the exemptions-eat-the-check rule): a census that
 * matched no file would pass for the wrong reason.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const FRONTEND = resolve(import.meta.dirname, '..');

const files = [
  ...readdirSync(join(FRONTEND, 'tools')).filter((name) => /\.(m?js)$/.test(name) && !/\.test\./.test(name)).map((name) => `tools/${name}`),
  ...readdirSync(join(FRONTEND, 'scripts')).filter((name) => /\.(m?js)$/.test(name)).map((name) => `scripts/${name}`),
  'vite.admin.config.js',
];

/** The code, without its comments (block, line) or the words it says to a person. */
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1')
    // A message for a person may name the folder: "Translate them in frontend/src/i18n/…".
    .replace(/`[^`]*\b(Translate|run|Run)\b[^`]*`/g, '``');
}

describe('build tools find their files wherever the tree sits', () => {
  it('reads every tool', () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
  });

  it.each(files)('%s names no "frontend" folder in a path', (file) => {
    const hits = code(readFileSync(join(FRONTEND, file), 'utf8'))
      .split('\n')
      .map((line, index) => [index + 1, line])
      .filter(([, line]) => /frontend/.test(line));
    expect(hits).toEqual([]);
  });
});
