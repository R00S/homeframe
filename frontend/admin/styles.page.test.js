/**
 * The one page design's stylesheet rules (#356) that no jsdom layout can see:
 * the admin crawl looks at them in a browser at several widths; these pin
 * the rules themselves, so a cleanup cannot drop one unnoticed.
 *
 * Plain JavaScript, as styles.defined.test.js: it reads the files off disk.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const css = (name) => readFileSync(join(here, 'styles', name), 'utf8');

describe('More… on a scrolled page (#356)', () => {
  it('locks scrolling on the root, which scrolls, not on the body, which would turn into a clipped box', () => {
    const base = css('base.css');
    // The root scrolls: its overflow-x keeps the body's overflow from reaching the window.
    expect(base).toMatch(/html \{\s*overflow-x: clip;/);
    // So a Radix lock (`body[data-scroll-locked] { overflow: hidden !important }`) is moved to the root.
    expect(base).toMatch(/html:has\(> body\[data-scroll-locked\]\) \{ overflow: hidden; \}/);
    expect(base).toMatch(/html > body\[data-scroll-locked\] \{ overflow: visible !important; \}/);
  });
});

describe('a page of typed fields keeps its Save in reach (#356)', () => {
  it('sticks the save bar to the top, and under the phone’s top bar on a phone', () => {
    const screen = css('screen.css');
    const shell = css('shell.css');
    expect(screen).toMatch(/\.hda-savebar \{\s*position: sticky;\s*top: 0;/);
    // The phone's top bar is 56px tall below the notch, and sticky at the top itself.
    expect(shell).toMatch(/\.hda-topbar \{\s*position: sticky;\s*top: 0;[^}]*min-height: calc\(56px \+ env\(safe-area-inset-top\)\);/);
    expect(screen).toMatch(/@media \(max-width: 767px\) \{ \.hda-savebar \{ top: calc\(56px \+ env\(safe-area-inset-top\)\); \} \}/);
  });
});
