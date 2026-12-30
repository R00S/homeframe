/**
 * No source map for a chunk with no sources (December 2026).
 *
 * A chunk made only of words or data (a language's admin words, a virtual
 * module) has a map that declares no sources. Shipped, each one cost a request
 * whenever developer tools were open, and Firefox logged "No sources are
 * declared in this source map" for every one. Such a chunk goes without a map
 * and without the comment that names one; every other chunk keeps its map.
 */

/** Whether a source is a file of ours rather than a virtual module. */
function real(source) {
  return Boolean(source) && !source.includes('\0') && !/(^|\/)virtual:/.test(source);
}

export function noEmptyMaps() {
  return {
    name: 'homeframe-no-empty-maps',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.map) continue;
        if ((chunk.map.sources ?? []).some(real)) continue;
        chunk.map = null;
        chunk.code = chunk.code.replace(/\n?\/\/# sourceMappingURL=\S+\s*$/, '\n');
        delete bundle[`${chunk.fileName}.map`];
      }
    },
  };
}
