/**
 * Help's search in the demo (#396): the server's search (backend
 * features/help.py `search`) over the articles the capture holds, so typing
 * in Help finds them with no server. The same words dropped, the same
 * endings taken off, the same weights: a word in the title counts most, then
 * in the headings, then in the text. The capture has no article's keywords
 * (they are the file's front matter, not in what the server answers), so a
 * word only an article's keywords hold is not found here.
 */

const STOP_WORDS = new Set(`
  a about after all also am an and any are as at be because been before but by can
  cant could did didnt do does doesnt dont for from get gets got had has have how i
  if in into is isnt it its just me my no not of on once onto or our out over please
  should so some that the their them then there these they this those to too up us
  want was wasnt we were what when where which while who whom why will with wont
  would you your
`.split(/\s+/).filter(Boolean));

const wordsIn = (text) => String(text).toLowerCase().replace(/\u2019/g, "'").match(/[\p{L}\p{N}_']+/gu) ?? [];

/** A word without its plural or possessive ending ("lights", "light's": "light"). */
/** A preview ending on a whole word, as the server's (features/help.py `clip`, #391). */
export function clip(text, limit = 200) {
  if (text.length <= limit) return text;
  let cut = text.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  if (space > limit / 2) cut = cut.slice(0, space);
  return `${cut.replace(/[ ,;:.\-–—]+$/, '')}…`;
}

export function stem(raw) {
  const word = raw.replace(/'/g, '');
  for (const [end, keep] of [['ies', 'y'], ['sses', 'ss'], ['s', '']]) {
    if (word.endsWith(end) && word.length - end.length >= 3 && !word.endsWith('ss')) return word.slice(0, -end.length) + keep;
  }
  return word;
}

/** What a search is for: its words, stemmed, without the ones that say nothing, each once. */
export function queryWords(query) {
  const out = [];
  for (const one of wordsIn(query)) {
    const raw = one.replace(/^'+|'+$/g, '');
    if (raw.length < 2 || STOP_WORDS.has(raw.replace(/'/g, ''))) continue;
    const word = stem(raw);
    if (!out.includes(word)) out.push(word);
  }
  return out.slice(0, 8);
}

const setOf = (text) => new Set(wordsIn(text).map((w) => stem(w.replace(/^'+|'+$/g, ''))));
/** `word` is one of `words`, or the start of one ("door" in "doorbell") when it is four letters or more. */
const has = (words, word) => words.has(word) || (word.length >= 4 && [...words].some((w) => w.startsWith(word)));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A markdown line as plain words: links, emphasis and code marks gone. */
const plain = (line) => line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>#]/g, '').replace(/^\s*[-+]\s+/, '').replace(/\s+/g, ' ').trim();

/** The articles the capture holds: `/api/help/<name>`, each {name, title, markdown}. */
function articlesOf(http) {
  const listed = http['/api/help']?.body?.articles ?? [];
  return listed.map((row) => {
    const article = http[`/api/help/${row.name}`]?.body ?? {};
    return { row, body: article.markdown ?? '', keywords: Array.isArray(article.keywords) ? article.keywords.map(String) : [] };
  });
}

/** The answer of `/api/help/search?q=`: the best first, each with the line that matched. */
export function searchHelp(http, query) {
  const words = queryWords(String(query ?? '').slice(0, 200));
  if (!words.length) return { results: [] };
  const starts = words.map((w) => new RegExp(`\\b${escape(w)}`, 'g'));
  const scored = [];
  const said = wordsIn(query).join(' ');
  for (const { row, body, keywords } of articlesOf(http)) {
    if (row.name === 'index') continue;
    const lines = body.split('\n');
    const title = setOf(row.title);
    const keys = setOf(keywords.join(' '));
    const headings = setOf(lines.slice(1).filter((ln) => ln.startsWith('#')).join(' '));
    const text = body.toLowerCase();
    let score = 0;
    let found = 0;
    words.forEach((word, i) => {
      let here = 0;
      if (has(title, word)) here += 10;
      if (has(keys, word)) here += 8;
      if (has(headings, word)) here += 3;
      const count = (text.match(starts[i]) ?? []).length;
      if (count) here += 1 + Math.min(count, 10) * 0.2;
      if (here) { found += 1; score += here; }
    });
    if (!found) continue;
    // A keyword phrase said whole ("at the door") counts extra.
    score += keywords.filter((k) => k.includes(' ') && said.includes(k.toLowerCase())).length * 15;
    let best = '';
    let bestCount = 0;
    for (const ln of lines.slice(1)) {
      if (!ln.trim() || ln.startsWith('#')) continue;
      const low = ln.toLowerCase();
      const count = words.filter((w) => low.includes(w)).length;
      if (count > bestCount) { best = ln; bestCount = count; if (count === words.length) break; }
    }
    scored.push({ found, score, row, line: best ? clip(plain(best)) : (row.summary ?? '') });
  }
  if (!scored.length) return { results: [] };
  const most = Math.max(...scored.map((s) => s.found));
  // Every word, or (when nothing has them all) most of them: never a match on one word of five.
  const floor = most === words.length ? most : Math.max(most, Math.floor((words.length + 1) / 2));
  return {
    results: scored.filter((s) => s.found >= floor)
      .sort((a, b) => b.found - a.found || b.score - a.score || a.row.title.localeCompare(b.row.title))
      .slice(0, 20)
      .map((s) => ({ name: s.row.name, title: s.row.title, line: s.line })),
  };
}
