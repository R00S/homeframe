/**
 * The builds' compressed copies (#383, tools/precompress.js): a .gz and a .br
 * beside each script and stylesheet worth it, each the same bytes once
 * decoded; nothing for a small file, a source map or a picture.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';

import { precompress, worthIt } from './precompress.js';

let dir = '';
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('precompress', () => {
  it('writes a .gz and a .br that decode to the file, beside each file worth it', async () => {
    dir = mkdtempSync(join(tmpdir(), 'precompress-'));
    mkdirSync(join(dir, 'admin-assets'));
    const script = 'export const words = { hello: "Hello" };\n'.repeat(100);
    writeFileSync(join(dir, 'admin-assets', 'admin-rooms-AbCd1234.js'), script);
    writeFileSync(join(dir, 'admin-assets', 'admin-AbCd1234.css'), '.hda-row { display: grid; }\n'.repeat(80));
    writeFileSync(join(dir, 'admin-assets', 'tiny-AbCd1234.js'), 'export {};\n');
    writeFileSync(join(dir, 'admin-assets', 'admin-rooms-AbCd1234.js.map'), '{"mappings":""}'.repeat(200));
    writeFileSync(join(dir, 'admin-assets', 'admin-AbCd1234.jpg'), Buffer.alloc(4096, 7));

    const totals = await precompress(dir);
    expect(totals.files).toBe(2);
    const js = join(dir, 'admin-assets', 'admin-rooms-AbCd1234.js');
    expect(gunzipSync(readFileSync(`${js}.gz`)).toString()).toBe(script);
    expect(brotliDecompressSync(readFileSync(`${js}.br`)).toString()).toBe(script);
    expect(readFileSync(`${js}.br`).length).toBeLessThan(readFileSync(`${js}.gz`).length);
    expect(existsSync(join(dir, 'admin-assets', 'admin-AbCd1234.css.br'))).toBe(true);
    for (const left of ['tiny-AbCd1234.js', 'admin-rooms-AbCd1234.js.map', 'admin-AbCd1234.jpg']) {
      expect(existsSync(join(dir, 'admin-assets', `${left}.gz`)), left).toBe(false);
    }
  });

  it('takes text and WebAssembly over the floor only', () => {
    expect(worthIt('a.js', 4096)).toBe(true);
    expect(worthIt('a.wasm', 4096)).toBe(true);
    expect(worthIt('a.js', 100)).toBe(false);
    expect(worthIt('a.js.map', 4096)).toBe(false);
    expect(worthIt('a.woff2', 4096)).toBe(false);
  });
});
