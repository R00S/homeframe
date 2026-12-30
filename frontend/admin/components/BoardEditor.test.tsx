/**
 * The board editor's frame: what the screens show, or this board's saved
 * draft for this tab only (the runtime's `?draft=1`), reloaded after a save.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { Dashboard, DeviceProfile } from '../types';

vi.mock('../api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number, readonly detail?: unknown) { super(message); }
  }
  return {
    ApiError: MockApiError,
    // What the frame test reads; anything else the editor's settings ask
    // for stays pending, as a slow server would.
    api: new Proxy({
      saveDashboard: vi.fn(async (board: Dashboard) => ({ ...board, revision: (board.revision ?? 0) + 1 })),
      getDashboard: vi.fn(),
      listVersions: vi.fn(async () => ({ versions: [] })),
      listAlerts: vi.fn(async () => ({ alerts: [] })),
      publishDashboard: vi.fn(),
      rollback: vi.fn(),
      validate: vi.fn(),
      listPeople: vi.fn(async () => ({ people: [] })),
      searchEntities: vi.fn(async () => ({ entities: [], total: 0 })),
      listAreas: vi.fn(async () => ({ areas: [] })),
      listDomains: vi.fn(async () => ({ domains: [] })),
      listHaGroups: vi.fn(async () => ({ groups: {} })),
      listDashboards: vi.fn(async () => ({ dashboards: [] })),
      listRooms: vi.fn(async () => ({ rooms: [] })),
      roomWindow: vi.fn(() => new Promise(() => undefined)),
      windowTemplates: vi.fn(async () => ({ templates: [] })),
    } as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (() => new Promise(() => undefined)),
    }),
  };
});

vi.mock('./ui/confirm', () => ({ confirmDialog: vi.fn(async () => true) }));

import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { api } from '../api';
import { BoardEditor, nameWidth } from './BoardEditor';

// The admin's words, as the Shell registers them in the app.
registerCatalog('en', adminWords);

const BOARD = {
  id: 'kitchen', name: 'Kitchen board', profile_id: 'p', revision: 1, version: 1,
  pages: [{ id: 'home', name: 'Home', layout: 'grid', grid_columns: 1, grid_rows: 1, widgets: [] }],
} as unknown as Dashboard;

describe('the board editor bar (#149)', () => {
  it('sizes the board name to its words and says it whole in its title', () => {
    const long = { ...BOARD, name: 'Living room window, the long way round' } as Dashboard;
    render(<BoardEditor initial={long} profiles={[]} onClose={() => undefined} />);
    const name = screen.getByLabelText('Board name') as HTMLInputElement;
    expect(name.title).toBe(long.name);
    expect(name.className).toContain('text-ellipsis');
    expect(name.className).not.toMatch(/max-\[1400px\]/);
  });

  it('keeps the name field within reason for a very short or very long name', () => {
    expect(nameWidth('TV')).toBe(12);
    expect(nameWidth('Kitchen board')).toBe(17);
    expect(nameWidth('x'.repeat(120))).toBe(40);
  });

  it('says the chosen theme and screen size whole in their titles, with no cap that cuts them', () => {
    const profiles = [{ id: 'p', name: 'Wall tablet', width: 1920, height: 1080 }] as unknown as DeviceProfile[];
    render(<BoardEditor initial={BOARD} profiles={profiles} onClose={() => undefined} />);
    const theme = screen.getByLabelText('Theme') as HTMLSelectElement;
    expect(theme.title).toBe(`Theme: ${theme.selectedOptions[0]!.textContent}`);
    expect(theme.className).not.toMatch(/max-w/);
    expect((screen.getByLabelText('Screen size') as HTMLSelectElement).title).toBe('Screen size: Wall tablet · 1920×1080');
  });
});

describe('Save and Publish on a long board', () => {
  it('are in the bar that stays in view, as the TV page’s Save is, with the unsaved mark beside them', () => {
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} />);
    const bar = document.querySelector<HTMLElement>('[data-board-save]')!;
    // The TV page's sticky bar (styles/screen.css .hda-savebar, pinned in styles.page.test.js).
    expect(bar.classList.contains('hda-savebar')).toBe(true);
    expect(within(bar).getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Publish' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Board name'), { target: { value: 'Kitchen, renamed' } });
    expect(within(bar).getByText('Not saved')).toBeTruthy();
  });
});

describe('the board editor frame', () => {
  it('shows the screens’ board, or the saved draft for this tab only', async () => {
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} />);
    const live = screen.getByTitle('Kitchen board, as the screens show it now');
    expect(live.getAttribute('src')).toBe('/dashboards/kitchen?phase=day&preview=1');
    fireEvent.click(screen.getByRole('button', { name: 'Your draft' }));
    const draft = screen.getByTitle('Kitchen board, your saved draft');
    expect(draft.getAttribute('src')).toBe('/dashboards/kitchen?phase=day&draft=1&preview=1');
    expect(screen.getByText('Your draft, here only. No screen shows it until you publish.')).toBeTruthy();
  });

  it('reloads the draft frame after a save', async () => {
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Your draft' }));
    const before = screen.getByTitle('Kitchen board, your saved draft');
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(screen.getByTitle('Kitchen board, your saved draft')).not.toBe(before));
  });
});

describe('Arrange mode’s restore, one scope at a time (#200)', () => {
  const ROOM = {
    ...BOARD,
    pages: [{
      id: 'home', name: 'Home', layout: 'grid', grid_columns: 1, grid_rows: 1,
      widgets: [{ id: 'window', type: 'window', x: 0, y: 0, w: 1, h: 1, config: { tiles: [
        { kind: 'timer', entity: 'timer.oven', label: 'Timer' },
        { kind: 'light', entity: 'light.k', label: 'Lights' },
      ] } }],
    }],
  } as unknown as Dashboard;
  const ALL = { order: ['light', 'timer:timer.oven'], tiles: { light: { size: 'l' } } };
  const saved = () => (api.saveDashboard as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as Dashboard;

  it('puts phones back to generated and leaves the arrangement for all screens alone', async () => {
    const board = { ...ROOM, arrange: { ...ALL, shapes: { phone: { order: ['timer:timer.oven', 'light'], tiles: {} } } } } as unknown as Dashboard;
    render(<BoardEditor initial={board} profiles={[]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arrange tiles' }));
    // Phones have their own, so "all screens" is not every screen, and the button says which it means.
    expect(screen.getByRole('button', { name: 'Restore “All screens” to generated' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore every screen' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Arrange for' })).getByRole('button', { name: 'Phones' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore phones to generated' }));
    expect(screen.getByText(/^Phones are back to the generated order and sizes\. Other screens keep/)).toBeTruthy();
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(saved().arrange).toEqual({ ...ALL, shapes: { phone: { order: [], tiles: {} } } }));
  });

  it('previews a tablet\'s own arrangement on the tablet, and a person\'s phone face at home and away (#240)', () => {
    render(<BoardEditor initial={{ ...ROOM, arrange: ALL } as unknown as Dashboard} profiles={[]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arrange tiles' }));
    const shapes = within(screen.getByRole('group', { name: 'Preview on' }));
    const framed = () => new URL((document.querySelector('iframe') as HTMLIFrameElement).src, 'http://x').searchParams;
    // Arranging for tablets moves the preview to a tablet.
    fireEvent.click(within(screen.getByRole('group', { name: 'Arrange for' })).getByRole('button', { name: 'Tablets' }));
    expect(shapes.getByRole('button', { name: 'Tablet upright' }).getAttribute('aria-pressed')).toBe('true');
    expect(framed().get('face')).toBeNull();
    fireEvent.click(shapes.getByRole('button', { name: 'Phone, person’s face' }));
    expect(framed().get('face')).toBe('phone');
    fireEvent.click(shapes.getByRole('button', { name: 'Phone, person’s away face' }));
    expect(framed().get('face')).toBe('phone-away');
    expect(framed().get('draft')).toBe('1');
    expect(framed().get('arrange')).toBe('draft');
  });

  it('offers one plain restore when no shape has its own arrangement', () => {
    render(<BoardEditor initial={{ ...ROOM, arrange: ALL } as unknown as Dashboard} profiles={[]} onClose={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arrange tiles' }));
    expect(screen.queryByRole('button', { name: 'Restore every screen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore to generated' }));
    expect(screen.getByText('Back to the generated order and sizes. Undo with Ctrl+Z.')).toBeTruthy();
    // TVs follow all screens: there is nothing of their own to put back.
    fireEvent.click(within(screen.getByRole('group', { name: 'Arrange for' })).getByRole('button', { name: 'TVs' }));
    expect((screen.getByRole('button', { name: 'Restore TVs to generated' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('in German and Arabic (#332)', () => {
  it('says the bar, the preview and the themes in the admin’s language', async () => {
    const { setLocale } = await import('../../src/core/i18n.js');
    const { translatedAdmin } = await import('../../src/i18n/translated-admin');
    registerCatalog('de', translatedAdmin('de'));
    registerCatalog('ar', translatedAdmin('ar'));
    try {
      await setLocale('de');
      const view = render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} />);
      expect(screen.getByRole('button', { name: 'Veröffentlichen' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Verlauf' })).toBeTruthy();
      expect(screen.getByTitle('Kitchen board, wie die Bildschirme es jetzt zeigen')).toBeTruthy();
      expect(screen.getByRole('option', { name: 'Hoher Kontrast' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Dein Entwurf' }));
      expect(screen.getByText('Dein Entwurf, nur hier. Kein Bildschirm zeigt ihn, bis du veröffentlichst.')).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Publish|History|Your draft|High contrast/);
      view.unmount();

      await setLocale('ar');
      render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} />);
      expect(screen.getByRole('button', { name: 'نشر' })).toBeTruthy();
      expect(screen.getByLabelText('اسم اللوحة')).toBeTruthy();
      expect(screen.getByRole('option', { name: 'تلقائي (يتبع وقت اليوم)' })).toBeTruthy();
    } finally {
      await setLocale('en-US');
    }
  });
});

describe('one place for the whole board (#356)', () => {
  const rooms = api.listRooms as unknown as ReturnType<typeof vi.fn>;

  it('picks a room’s tiles and scenes here, beside its settings and Arrange, and says so in the address', async () => {
    rooms.mockResolvedValueOnce({ rooms: [{ id: 'kitchen', name: 'Kitchen', board_id: 'kitchen' }] });
    window.location.hash = '#/design/board/kitchen/tiles';
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} initialMode="tiles" />);
    const modes = within(await waitFor(() => screen.getByRole('group', { name: 'What you are editing' })));
    await waitFor(() => expect(modes.getByRole('button', { name: 'Tiles & scenes' }).getAttribute('aria-pressed')).toBe('true'));
    const tiles = document.querySelector<HTMLElement>('[data-board-tiles]')!;
    expect(tiles.hidden).toBe(false);
    // Nothing says the tiles are picked somewhere else.
    expect(document.body.textContent).not.toMatch(/picked for its room under Rooms|Tiles and scenes in Rooms/);
    fireEvent.click(modes.getByRole('button', { name: 'Settings' }));
    expect(window.location.hash).toBe('#/design/board/kitchen');
    // The room's picks stay while another mode shows (not dropped by a look at Settings).
    expect(document.querySelector<HTMLElement>('[data-board-tiles]')!.hidden).toBe(true);
    fireEvent.click(modes.getByRole('button', { name: 'Arrange tiles' }));
    expect(window.location.hash).toBe('#/design/board/kitchen/arrange');
  });

  it('has no Tiles mode for a board no room has, and opens its settings instead', async () => {
    rooms.mockResolvedValueOnce({ rooms: [] });
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} initialMode="tiles" />);
    const modes = within(screen.getByRole('group', { name: 'What you are editing' }));
    await waitFor(() => expect(modes.getByRole('button', { name: 'Settings' }).getAttribute('aria-pressed')).toBe('true'));
    expect(modes.queryByRole('button', { name: 'Tiles & scenes' })).toBeNull();
    expect(document.querySelector('[data-board-tiles]')).toBeNull();
  });
});

describe('Roll back (review, Dec 29)', () => {
  const rooms = api.listRooms as unknown as ReturnType<typeof vi.fn>;
  const plan = (key: string, label: string) => ({
    room: { id: 'kitchen', name: 'Kitchen' }, board_id: 'kitchen', exists: true, unmatched: [], scenes: [], panels: [],
    candidates: [{ key, label, kind: 'switch' }], pick: { tiles: [{ key, label }], scenes: [] },
  });

  it('shows the restored board at once, its tiles too, so Publish there cannot undo it', async () => {
    rooms.mockResolvedValueOnce({ rooms: [{ id: 'kitchen', name: 'Kitchen', board_id: 'kitchen' }] });
    const roomWindow = api.roomWindow as unknown as ReturnType<typeof vi.fn>;
    roomWindow.mockResolvedValueOnce(plan('switch.coffee', 'Coffee')).mockResolvedValue(plan('switch.tea', 'Tea'));
    (api.listVersions as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ versions: [
      { version: 2, updated_at: '2026-12-29T10:00:00Z', name: 'Kitchen board', live: true },
      { version: 1, updated_at: '2026-12-28T10:00:00Z', name: 'Kitchen board' },
    ] });
    (api.rollback as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({});
    (api.getDashboard as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ...BOARD, revision: 3, version: 3 });
    render(<BoardEditor initial={BOARD} profiles={[]} onClose={() => undefined} initialMode="tiles" />);
    expect((await screen.findByLabelText('Label for switch.coffee') as HTMLInputElement).value).toBe('Coffee');
    fireEvent.click(screen.getByRole('button', { name: 'History' }));
    const older = await waitFor(() => {
      const row = document.querySelector<HTMLElement>('[data-version="1"]');
      expect(row).toBeTruthy();
      return row!;
    });
    fireEvent.click(within(older).getByRole('button', { name: 'Roll back' }));
    await waitFor(() => expect(api.rollback).toHaveBeenCalledWith('kitchen', 1));
    // The room's tiles are read again: what the rollback put back, not what was there before it.
    expect((await screen.findByLabelText('Label for switch.tea') as HTMLInputElement).value).toBe('Tea');
    expect(screen.queryByLabelText('Label for switch.coffee')).toBeNull();
  });
});
