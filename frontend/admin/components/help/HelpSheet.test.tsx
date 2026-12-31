import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ helpArticles: vi.fn(), helpArticle: vi.fn(), searchHelp: vi.fn() }));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

// The sheet's words are bundled with the rail's (lib/adminEnglishWords.ts CORE).
import '../../lib/adminEnglishWords';
import { HelpHost, HelpLink, openHelp } from './HelpSheet';
import { articleOf, parseBlocks } from './markdown';

const ARTICLE = {
  name: 'music-assistant', title: 'What Music Assistant adds',
  markdown: '# What Music Assistant adds\n\nIt plays **music**.\n\n## Steps\n\n1. Install it.\n2. See [Plex](plex.md) or [the site](https://example.org).\n',
};

describe('the help sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Each test starts on a page with no article in its address.
    window.history.replaceState(null, '', '/admin/');
    mocks.helpArticles.mockResolvedValue({ articles: [{ name: 'plex', title: 'Plex and Seasons', summary: 'TV rows.' }] });
    mocks.helpArticle.mockImplementation(async (name: string) => (name === 'plex'
      ? { name: 'plex', title: 'Plex and Seasons', markdown: '# Plex and Seasons\n\nRows.' } : ARTICLE));
    mocks.searchHelp.mockResolvedValue({ results: [{ name: 'plex', title: 'Plex and Seasons', line: 'Rows.' }] });
  });

  it('opens an article from a link, as text, and follows a link to another article', async () => {
    render(<><HelpHost /><HelpLink article="music-assistant">About it</HelpLink></>);
    fireEvent.click(screen.getByRole('link', { name: 'About it' }));
    expect(await screen.findByRole('heading', { name: 'What Music Assistant adds' })).toBeTruthy();
    expect(screen.getByText('music').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'the site' }).getAttribute('rel')).toBe('noopener noreferrer');
    fireEvent.click(screen.getByRole('link', { name: 'Plex' }));
    expect(await screen.findByRole('heading', { name: 'Plex and Seasons' })).toBeTruthy();
  });

  it('lists the articles by task, with the index headings', async () => {
    mocks.helpArticles.mockResolvedValue({ articles: [
      { name: 'getting-started', title: 'Getting started', summary: 'First.', group: 'Start here' },
      { name: 'raspberry-pi', title: 'Raspberry Pi', summary: 'A Pi.', group: 'Set up a screen' },
      { name: 'android-tablet', title: 'Android tablets', summary: 'A tablet.', group: 'Set up a screen' },
      { name: 'stray', title: 'Stray', summary: '', group: '' },
    ] });
    render(<HelpHost />);
    act(() => openHelp());
    const screens = await screen.findByRole('list', { name: 'Set up a screen' });
    expect(screens.querySelectorAll('li')).toHaveLength(2);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Start here', 'Set up a screen', 'More']);
  });

  it('puts the groups under their part: Start, Do and Look up', async () => {
    mocks.helpArticles.mockResolvedValue({ articles: [
      { name: 'getting-started', title: 'Getting started', summary: 'First.', group: 'Start here', part: 'Start' },
      { name: 'raspberry-pi', title: 'Raspberry Pi', summary: 'A Pi.', group: 'Set up a screen', part: 'Do' },
      { name: 'weather', title: 'Weather', summary: 'Sun.', group: 'Show the day', part: 'Do' },
      { name: 'server-updates', title: 'Updating Homeframe', summary: 'New.', group: 'Keep it running', part: 'Look up' },
    ] });
    render(<HelpHost />);
    act(() => openHelp());
    await screen.findByRole('list', { name: 'Set up a screen' });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Start', 'Do', 'Look up']);
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(
      ['Start here', 'Set up a screen', 'Show the day', 'Keep it running']);
  });

  it("numbers an article's steps", async () => {
    render(<><HelpHost /><HelpLink article="music-assistant">About it</HelpLink></>);
    fireEvent.click(screen.getByRole('link', { name: 'About it' }));
    await screen.findByRole('heading', { name: 'What Music Assistant adds' });
    expect(screen.getByText('Install it.').closest('ol')).toBeTruthy();
  });

  it('searches every article', async () => {
    render(<HelpHost />);
    act(() => openHelp());
    fireEvent.change(await screen.findByLabelText('Search help'), { target: { value: 'plex rows' } });
    await waitFor(() => expect(mocks.searchHelp).toHaveBeenCalledWith('plex rows'));
    expect(await screen.findByRole('list', { name: 'Search results' })).toBeTruthy();
  });
});

describe("an article's address (#391)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/admin/#/home');
    mocks.helpArticles.mockResolvedValue({ articles: [{ name: 'plex', title: 'Plex and Seasons', summary: 'TV rows.' }] });
    mocks.helpArticle.mockImplementation(async (name: string) => (name === 'plex'
      ? { name: 'plex', title: 'Plex and Seasons', markdown: '# Plex and Seasons\n\nRows.' } : ARTICLE));
  });

  it('puts the article in the address, and Back closes the article, then Help', async () => {
    render(<><HelpHost /><HelpLink article="music-assistant">About it</HelpLink></>);
    fireEvent.click(screen.getByRole('link', { name: 'About it' }));
    expect(await screen.findByRole('heading', { name: 'What Music Assistant adds' })).toBeTruthy();
    expect(window.location.search).toBe('?help=music-assistant');
    expect(window.location.hash).toBe('#/home');

    act(() => { window.history.back(); });
    expect(await screen.findByRole('list', { name: 'More' })).toBeTruthy();
    expect(window.location.search).toBe('?help=');
    act(() => { window.history.back(); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#/home');
  });

  it('opens the article a sent address names, and closing takes Help out of the history', async () => {
    window.history.replaceState(null, '', '/admin/?help=plex#/home');
    render(<HelpHost />);
    expect(await screen.findByRole('heading', { name: 'Plex and Seasons' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close help' }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('copies the address to send someone', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<HelpHost />);
    act(() => openHelp('plex'));
    await screen.findByRole('heading', { name: 'Plex and Seasons' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/admin/?help=plex`));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeTruthy();
    writeText.mockRejectedValueOnce(new Error('no clipboard'));
    fireEvent.click(screen.getByRole('button', { name: 'Link copied' }));
    expect((await screen.findByRole('link', { name: /\?help=plex$/ })).getAttribute('href')).toBe(`${window.location.origin}/admin/?help=plex`);
  });
});

describe('the help Markdown', () => {
  it('knows its blocks', () => {
    expect(parseBlocks('# T\n\n- a\n- b\n\ntext').map((b) => b.kind)).toEqual(['h', 'ul', 'p']);
  });

  it('draws a table as a table', () => {
    const blocks = parseBlocks('Intro\n\n| Pi | What you get |\n|---|---|\n| Pi 5 | Everything |\n\nAfter');
    expect(blocks.map((b) => b.kind)).toEqual(['p', 'table', 'p']);
    const table = blocks[1] as { head: string[]; rows: string[][] };
    expect(table.head).toEqual(['Pi', 'What you get']);
    expect(table.rows).toEqual([['Pi 5', 'Everything']]);
  });

  it('tells article links from web links', () => {
    expect(articleOf('plex.md')).toBe('plex');
    expect(articleOf('help:plex')).toBe('plex');
    expect(articleOf('https://example.org')).toBeNull();
    expect(articleOf('javascript:alert(1)')).toBeNull();
  });
});
