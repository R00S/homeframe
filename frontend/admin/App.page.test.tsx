/**
 * One page design everywhere (#356): a board's editor opens inside the normal
 * page (the menu and ⌘K stay, Back above the board's name), and every page
 * opens at its top.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Dashboard } from './types';

const BOARD = {
  id: 'kitchen', name: 'Kitchen board', profile_id: 'p', revision: 1, version: 1, kind: 'window',
  pages: [{ id: 'home', name: 'Home', layout: 'grid', grid_columns: 1, grid_rows: 1, widgets: [] }],
} as unknown as Dashboard;

vi.mock('./api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number, readonly detail?: unknown) { super(message); }
  }
  const answers: Record<string, unknown> = {
    me: vi.fn(async () => ({ user: { id: 'alex', name: 'Alex', role: 'admin', must_change_password: false } })),
    getAppearance: vi.fn(async () => { throw new Error('none here'); }),
    listDashboards: vi.fn(async () => ({ dashboards: [{ id: 'kitchen', name: 'Kitchen board', kind: 'window', published: true }] })),
    listProfiles: vi.fn(async () => ({ profiles: [] })),
    getDashboard: vi.fn(async () => BOARD),
    listRooms: vi.fn(async () => ({ rooms: [] })),
    listPeople: vi.fn(async () => ({ people: [] })),
    helpArticles: vi.fn(async () => ({ articles: [] })),
  };
  return {
    ApiError: MockApiError,
    SIGNED_OUT_EVENT: 'hadash:signed-out',
    // The TVs' own endpoint table (tvhub.ts), read by the Screens page: pending too.
    request: () => new Promise(() => undefined),
    requestForm: () => new Promise(() => undefined),
    // Anything else the pages ask for stays pending, as a slow server would.
    api: new Proxy(answers, { get: (target, key: string) => target[key] ?? (() => new Promise(() => undefined)) }),
  };
});

import { App } from './App';

let scrolled: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.stubGlobal('WebSocket', undefined);
  scrolled = vi.fn();
  window.scrollTo = scrolled as unknown as typeof window.scrollTo;
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('a board’s editor inside the normal page (#356)', () => {
  for (const width of [390, 1280]) {
    it(`keeps the menu and ⌘K, with Back above the board's name, at ${width} px`, async () => {
      window.innerWidth = width;
      window.location.hash = '#/design/board/kitchen';
      render(<App />);
      const name = await screen.findByLabelText('Board name');
      // The shell is there: the menu, the phone's bottom bar and the column the page sits in.
      expect(screen.getByRole('navigation', { name: 'Areas' })).toBeTruthy();
      const main = document.getElementById('hda-main')!;
      expect(main.contains(name)).toBe(true);
      // Back first, then the name, as on a screen's page; no section heading or tabs above it.
      const back = within(main).getByRole('link', { name: 'Boards' });
      expect(back.className).toBe('hda-back');
      expect(back.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(main).queryByRole('heading', { level: 1, name: 'Design' })).toBeNull();
      // Save and Publish in the header, whose rows wrap rather than run off the side.
      const head = name.closest('header')!;
      expect(within(head).getByRole('button', { name: 'Save' })).toBeTruthy();
      expect(within(head).getByRole('button', { name: 'Publish' })).toBeTruthy();
      for (const row of main.querySelectorAll('[class*="flex-nowrap"]')) expect(row.closest('[data-board-editor]')).toBeNull();
      // Only one main landmark: the editor's own area is a region inside the shell's.
      expect(document.querySelectorAll('main')).toHaveLength(1);
      // ⌘K works there.
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      expect(await screen.findByRole('dialog')).toBeTruthy();
    });
  }
});

describe('every page opens at its top (#356)', () => {
  it('scrolls to the top when the section, the tab or the item changes, not on the first paint', async () => {
    window.location.hash = '#/design';
    render(<App />);
    await screen.findByRole('navigation', { name: 'Areas' });
    expect(scrolled).not.toHaveBeenCalled();
    await act(async () => {
      window.location.hash = '#/design/board/kitchen';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await screen.findByLabelText('Board name');
    expect(scrolled).toHaveBeenCalledWith(0, 0);
    scrolled.mockClear();
    await act(async () => {
      window.location.hash = '#/rooms';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith(0, 0));
  });
});

describe('moving between pages keeps the admin around them', () => {
  it('keeps the same menu, never hidden, and asks for nothing the whole admin already read', async () => {
    const { api } = (await import('./api')) as unknown as { api: Record<string, ReturnType<typeof vi.fn>> };
    window.innerWidth = 1280;
    window.location.hash = '#/home';
    render(<App />);
    const rail = await screen.findByRole('navigation', { name: 'Areas' });
    const main = document.getElementById('hda-main')!;
    // The reads the admin makes once, at sign-in (a page may read the boards list for itself: Rooms does).
    const reads = () => [api.me, api.listProfiles, api.getAppearance].map((read) => read!.mock.calls.length);
    const once = reads();
    for (const hash of ['#/screens', '#/design', '#/rooms', '#/people', '#/settings', '#/home']) {
      act(() => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); });
      await waitFor(() => expect(screen.getByRole('navigation', { name: 'Areas' }).querySelector('[aria-current="page"]')?.getAttribute('href')).toBe(hash));
      // The same menu and the same page column, not drawn again.
      expect(screen.getByRole('navigation', { name: 'Areas' })).toBe(rail);
      expect(document.getElementById('hda-main')).toBe(main);
      for (let node: HTMLElement | null = rail; node; node = node.parentElement) expect(node.style.visibility, hash).not.toBe('hidden');
    }
    expect(reads()).toEqual(once);
  });
});

describe('the boards list is read again (#386)', () => {
  it('when Design or Screens opens, and when a board is made anywhere, without a reload', async () => {
    const { api } = (await import('./api')) as unknown as { api: Record<string, ReturnType<typeof vi.fn>> };
    const { BOARDS_CHANGED_EVENT } = await import('./api/http');
    window.innerWidth = 1280;
    window.location.hash = '#/home';
    render(<App />);
    await screen.findByRole('navigation', { name: 'Areas' });
    const go = async (hash: string) => {
      await act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    };
    const read = () => api.listDashboards!.mock.calls.length;
    // Rooms reads the list for itself; settled there, each step below adds one read.
    await go('#/rooms');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    const before = read();
    await go('#/design');
    await waitFor(() => expect(read()).toBe(before + 1));
    await go('#/screens');
    await waitFor(() => expect(read()).toBeGreaterThan(before + 1));
    // A starter board made in Rooms, or by the setup guide (api/http.ts says so).
    await go('#/home');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    const home = read();
    await act(async () => { window.dispatchEvent(new Event(BOARDS_CHANGED_EVENT)); });
    await waitFor(() => expect(read()).toBe(home + 1));
  });
});
