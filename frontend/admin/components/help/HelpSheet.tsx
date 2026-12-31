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
 *
 * Each article has its own address (#391): `?help=<name>` beside the page's
 * own `#/…`, so a link sent to someone opens the admin with that article, on
 * any device. Help keeps the address as it goes: opening it adds an entry for
 * the index and one for the article, so the browser's Back closes the article,
 * then Help, rather than leaving the page; closing it takes its entries back.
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

/** The query parameter an article's address carries. */
const PARAM = 'help';

/** What the address says Help shows: null for none, '' for the index, else an article. */
function helpInAddress(): string | null {
  return new URLSearchParams(window.location.search).get(PARAM);
}

/** This page's address with Help showing `name` (null: not showing), the page itself kept. */
function addressWith(name: string | null): string {
  const params = new URLSearchParams(window.location.search);
  if (name === null) params.delete(PARAM);
  else params.set(PARAM, name);
  const search = params.toString();
  return `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
}

/** An article's address to send someone: the admin, opened on that article. */
export function helpAddress(name: string): string {
  return `${window.location.origin}${window.location.pathname}?${PARAM}=${encodeURIComponent(name)}`;
}

/** How many entries Help has added to the history under the one showing. */
const depth = (): number => {
  const state = window.history.state as { hdHelp?: number } | null;
  return typeof state?.hdHelp === 'number' ? state.hdHelp : 0;
};
const push = (name: string | null) =>
  window.history.pushState({ ...(window.history.state ?? {}), hdHelp: depth() + 1 }, '', addressWith(name));

export function HelpLink({ article, children, className }: { article: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={`?${PARAM}=${encodeURIComponent(article)}`}
      className={['hda-help-link', className ?? ''].filter(Boolean).join(' ')}
      onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); openHelp(article); }}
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

  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);

  // The address is what Help shows: read it on Back and Forward, and once at load
  // for an article's address someone sent.
  useEffect(() => {
    const follow = () => {
      const at = helpInAddress();
      setQuery(''); setResults(null); setCopied(null);
      if (at === null) { setOpen(false); return; }
      setName(at || null);
      setOpen(true);
    };
    const sent = helpInAddress();
    if (sent !== null) {
      // Opened from a sent address: the page under it, then the index, then the
      // article, so Back steps out of Help as it does for one opened here.
      window.history.replaceState({ ...(window.history.state ?? {}), hdHelp: 0 }, '', addressWith(null));
      push('');
      if (sent) push(sent);
      follow();
    }
    host = (next) => {
      if (helpInAddress() === null) push('');
      if (next !== null && next !== helpInAddress()) push(next);
      else if (next === null && helpInAddress()) {
        // All articles: the index in the article's place.
        window.history.replaceState(window.history.state, '', addressWith(''));
      }
      follow();
    };
    window.addEventListener('popstate', follow);
    return () => { host = null; window.removeEventListener('popstate', follow); };
  }, []);

  /** Closed by its ×, Escape or the scrim: Help's entries are taken back. */
  const close = () => {
    setOpen(false);
    const added = depth();
    if (added > 0) window.history.go(-added);
    else if (helpInAddress() !== null) window.history.replaceState(window.history.state, '', addressWith(null));
  };

  const copyLink = async (article: string) => {
    try {
      await navigator.clipboard.writeText(helpAddress(article));
      setCopied('yes');
    } catch {
      // No clipboard (a page not served over HTTPS): the address is shown to copy by hand.
      setCopied('no');
    }
  };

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
          <button type="button" onClick={() => openHelp(row.name)}>
            <strong>{row.title}</strong>
            {row.line ? <span>{row.line}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  );
  const showing = article && !query.trim();

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next) close(); else setOpen(true); }}>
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
              <Markdown markdown={article.markdown} onArticle={(next) => openHelp(next)} />
              <div className="hda-row gap-xs">
                <button type="button" className="hda-btn hda-btn--quiet hda-btn--sm" onClick={() => openHelp(null)}>
                  {t('admin.help.all')}
                </button>
                {/* Its own address, to send to someone (#391). */}
                <button type="button" className="hda-btn hda-btn--quiet hda-btn--sm" data-help-copy="" onClick={() => void copyLink(article.name)}>
                  {copied === 'yes' ? t('admin.help.copied') : t('admin.help.copyLink')}
                </button>
              </div>
              {copied === 'no' ? (
                <p className="m-0 text-sm" data-help-address="">
                  {t('admin.help.addressIs')} <a className="hda-link break-all" href={helpAddress(article.name)}>{helpAddress(article.name)}</a>
                </p>
              ) : null}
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
