/**
 * The help sheet (ADMIN-UX-PLAN §16.2, P2-6): the articles in docs/help, read
 * beside the page that needed them, with search over all of them.
 *
 * One `<HelpHost />` at the app root; anything opens it with
 * `openHelp('music-assistant')` (or `openHelp()` for the index). A
 * `HelpLink` is the one way a page links to an article, so every badge and
 * "What you need" line opens the same sheet. On a phone it covers the
 * screen; on a desk it is a side sheet over the page's end edge (the left one,
 * right to left).
 */

import { useEffect, useRef, useState } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { X } from 'lucide-react';

import { api, ApiError } from '../../api';
import type { HelpArticle, HelpListing } from '../../api/features';
import { Input } from '../ui/ad';
import { Markdown } from './markdown';
import { t } from '../../../src/core/i18n.js';

let host: ((name: string | null) => void) | null = null;

/** Open the sheet on an article, or on the index with no name. */
export function openHelp(name: string | null = null): void {
  host?.(name);
}

export function HelpLink({ article, children, className }: { article: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={`#help/${article}`}
      className={['hda-help-link', className ?? ''].filter(Boolean).join(' ')}
      onClick={(event) => { event.preventDefault(); openHelp(article); }}
    >
      {children}
    </a>
  );
}

type Row = { name: string; title: string; line: string; group?: string; part?: string };

export function HelpHost() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [article, setArticle] = useState<HelpArticle | null>(null);
  const [index, setIndex] = useState<HelpListing[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    host = (next) => { setName(next); setQuery(''); setResults(null); setOpen(true); };
    return () => { host = null; };
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (name === null) {
      setArticle(null);
      if (!index.length) api.helpArticles().then((body) => setIndex(body.articles), (cause: ApiError) => setError(cause.message));
      return;
    }
    let live = true;
    api.helpArticle(name).then(
      (body) => { if (live) { setArticle(body); titleRef.current?.focus(); } },
      () => { if (live) { setArticle(null); setError(t('admin.help.missing')); } },
    );
    return () => { live = false; };
  }, [open, name, index.length]);

  useEffect(() => {
    const words = query.trim();
    if (words.length < 2) { setResults(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      api.searchHelp(words).then((body) => { if (live) setResults(body.results); }, () => undefined);
    }, 200);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query]);

  const rows: Row[] = results ?? index.map((entry) => ({ name: entry.name, title: entry.title, line: entry.summary, group: entry.group ?? '', part: entry.part ?? '' }));
  // The index by task (#358): each heading of docs/help/index.md over its articles,
  // in the index's order; search results are one list, best first.
  // In three parts, Start, Do and Look up (the index's ## headings), when the server says them.
  const grouped: Array<{ title: string; part: string; rows: Row[] }> = [];
  if (!results) {
    for (const row of rows) {
      const title = row.group || t('admin.help.group.more');
      const last = grouped[grouped.length - 1];
      if (last && last.title === title) last.rows.push(row);
      else grouped.push({ title, part: row.part ?? '', rows: [row] });
    }
  }
  const parted = grouped.some((group) => group.part);
  const list = (items: Row[], label: string) => (
    <ul className="hda-help__list" aria-label={label}>
      {results && results.length === 0 ? (
        <li className="hda-help__none">{t('admin.help.noMatch', { query: query.trim() })}</li>
      ) : null}
      {items.map((row) => (
        <li key={row.name}>
          <button type="button" onClick={() => { setQuery(''); setName(row.name); }}>
            <strong>{row.title}</strong>
            {row.line ? <span>{row.line}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
  const showing = article && !query.trim();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="hda-sheet__scrim" />
        <DialogPrimitive.Content className="hda-sheet" aria-describedby={undefined}>
          <div className="hda-sheet__head">
            <DialogPrimitive.Title className="hda-sheet__title" ref={titleRef} tabIndex={-1}>
              {showing ? article.title : t('admin.help.title')}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="hda-btn hda-btn--quiet hda-btn--icon" aria-label={t('admin.help.close')}>
              <X aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>
          <Input
            type="search"
            value={query}
            aria-label={t('admin.help.search')}
            placeholder={t('admin.help.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
          {error ? <p className="hda-help__error" role="alert">{error}</p> : null}
          {showing ? (
            <>
              <Markdown markdown={article.markdown} onArticle={(next) => setName(next)} />
              <button type="button" className="hda-btn hda-btn--quiet hda-btn--sm justify-self-start" onClick={() => setName(null)}>
                {t('admin.help.all')}
              </button>
            </>
          ) : (
            results ? list(rows, t('admin.help.results')) : (
              <div className="hda-help__groups">
                {grouped.map((group, index) => {
                  const Head = parted ? 'h4' : 'h3';
                  const newPart = parted && group.part && group.part !== grouped[index - 1]?.part;
                  return (
                    <section key={group.title} className="hda-help__group">
                      {newPart ? <h3 className="hda-help__parthead">{group.part}</h3> : null}
                      <Head className="hda-help__grouphead">{group.title}</Head>
                      {list(group.rows, group.title)}
                    </section>
                  );
                })}
              </div>
            )
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
