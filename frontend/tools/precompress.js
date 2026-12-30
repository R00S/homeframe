/**
 * Each file a build writes for the server, compressed once beside it (#383):
 * `x.js.gz` and `x.js.br`. The server sends the one a browser takes
 * (backend core/compress.py PrecompressedFiles) instead of compressing the
 * same script again on every request, on a server that is often busy with
 * cameras and voice. A file without them is still compressed on the way out.
 *
 * Only what is worth it: text and WebAssembly over MIN_BYTES, and only a
 * compressed copy that is smaller than the file. Source maps are left alone
 * (a browser asks for one only with its developer tools open).
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

/** Under this a file goes as it is (the server's on-the-fly floor is 1 KB too). */
export const MIN_BYTES = 1024;
/** What is compressed. */
export const COMPRESSIBLE = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.wasm', '.txt']);
/** Brotli's quality: 11 is smallest but several times slower for a few per cent. */
const BROTLI_QUALITY = 9;
/** Files compressed at once (zlib runs them on Node's worker threads). */
const AT_ONCE = 4;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

/** Whether `path` gets compressed copies. */
export function worthIt(path, size) {
  return COMPRESSIBLE.has(extname(path)) && size >= MIN_BYTES;
}

/**
 * Write `.gz` and `.br` beside every file under `dir` worth it.
 *
 * @param {string} dir
 * @returns {Promise<{ files: number, bytes: number, gzipped: number, brotli: number }>}
 */
export async function precompress(dir) {
  const queue = walk(dir).filter((path) => worthIt(path, statSync(path).size));
  const totals = { files: 0, bytes: 0, gzipped: 0, brotli: 0 };
  const lane = async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      const body = readFileSync(path);
      const [zipped, squeezed] = await Promise.all([
        gz(body, { level: 9 }),
        brotli(body, {
          params: {
            [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
            [constants.BROTLI_PARAM_SIZE_HINT]: body.length,
            [constants.BROTLI_PARAM_MODE]: extname(path) === '.wasm' ? constants.BROTLI_MODE_GENERIC : constants.BROTLI_MODE_TEXT,
          },
        }),
      ]);
      totals.files += 1;
      totals.bytes += body.length;
      if (zipped.length < body.length) {
        writeFileSync(`${path}.gz`, zipped);
        totals.gzipped += zipped.length;
      }
      if (squeezed.length < body.length) {
        writeFileSync(`${path}.br`, squeezed);
        totals.brotli += squeezed.length;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
  return totals;
}

/**
 * The Vite plugin: after a build has written its files, compress its output
 * folder (`build.outDir`).
 */
export function precompressPlugin() {
  let outDir = '';
  return {
    name: 'homeframe-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    async closeBundle() {
      if (!outDir) return;
      const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
      const started = Date.now();
      const totals = await precompress(outDir);
      console.log(`precompress: ${totals.files} files, ${kb(totals.bytes)} -> gzip ${kb(totals.gzipped)}, brotli ${kb(totals.brotli)} (${Date.now() - started} ms)`);
    },
  };
}
