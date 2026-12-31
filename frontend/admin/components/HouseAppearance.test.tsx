/**
 * House-wide appearance.
 *
 * The contract worth pinning: the clock format round-trips through the three
 * states (`true`/`false`/`null`), nothing is sent until Save, the night ink's
 * contrast on the night ground is measured and a failing one is said out loud,
 * and the save reports how many panels it reached rather than just "saved".
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unsavedWhat } from '../hooks/useUnsavedGuard';

vi.mock('../api', () => ({
  ApiError: class extends Error {},
  api: {
    getAppearance: vi.fn(),
    saveAppearance: vi.fn(),
    // The sleep entity's picker (Night) reads Home Assistant's entities.
    searchEntities: vi.fn(),
  },
}));

import { api } from '../api';
import { registerCatalog, setLocale } from '../../src/core/i18n.js';
import { translatedAdmin } from '../../src/i18n/translated-admin';
import { _resetEntityCache } from './EntityPicker';
import { contrastRatio, HouseAppearance } from './HouseAppearance';

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const SETTINGS = {
  hour12: null,
  show_seconds: false,
  accent_light: '#c97a10',
  accent_dark: '#eda63f',
  night_ink: '#b9ab95',
  night_hide_cameras: true,
};

beforeEach(() => {
  _resetEntityCache();
  mocked.searchEntities?.mockResolvedValue({ total: 0, entities: [] });
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const fn of Object.values(mocked)) fn.mockReset();
  // A save applies the house's language to the admin too: the next test starts in English.
  await setLocale('en-US');
});

describe('contrastRatio', () => {
  it('matches WCAG for the pinned pairs', () => {
    // Black on white is the definition; the design language's night ink on the
    // night ground is the pair this screen exists to keep honest.
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrastRatio('#b9ab95', '#05070c')).toBeCloseTo(8.9, 1);
    expect(contrastRatio('#333333', '#05070c')).toBeLessThan(4.5);
    // Garbage is not a color; the ratio says "unreadable" rather than throwing.
    expect(contrastRatio('#zz', '#05070c')).toBe(1);
  });
});

describe('HouseAppearance', () => {
  it('loads the record, and Save is idle until something changes', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    render(<HouseAppearance part="language" />);
    const save = (await screen.findByRole('button', { name: 'Save language and units' })) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'As the language writes it' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('lists every language with a catalog, partial ones with their coverage, and says Arabic is right to left', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    mocked.saveAppearance?.mockImplementation(async (body: unknown) => ({ ...(body as object), panels_reloaded: 0 }));
    render(<HouseAppearance part="language" />);
    await screen.findByRole('button', { name: 'Save language and units' });
    const select = screen.getByLabelText('Language') as HTMLSelectElement;
    const values = [...select.options].map((option) => option.value);
    expect(values).toEqual(['en-US', 'en-GB', 'ar', 'ar-u-nu-arab', 'de', 'ja', 'sv', 'zh', 'zh-Hant', 'auto']);
    // The machine-translated languages say so in the picker.
    for (const tag of ['de', 'ja', 'zh', 'zh-Hant']) {
      expect([...select.options].find((option) => option.value === tag)!.textContent).toMatch(/machine-translated/);
    }
    // Swedish is native, not machine-translated: its option says how much of
    // the screens' words it holds, and the coverage table gives every surface.
    const swedish = [...select.options].find((option) => option.value === 'sv')!;
    expect(swedish.textContent).toMatch(/svenska/);
    expect(swedish.textContent).toMatch(/\d+% translated/);
    expect(swedish.textContent).not.toMatch(/machine-translated/);
    const swedishRow = (await screen.findByText('svenska')).closest('tr')!;
    // One percentage per surface (screens, admin, TV, tablet, e-ink); the numbers
    // move as English gains words, so only their shape is pinned here.
    expect([...swedishRow.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(
      [expect.stringMatching(/^\d+%$/), expect.stringMatching(/^\d+%$/), expect.stringMatching(/^\d+%$/), expect.stringMatching(/^\d+%$/), expect.stringMatching(/^\d+%$/)]);
    const arabic = [...select.options].find((option) => option.value === 'ar')!;
    expect(arabic.textContent).toMatch(/العربية/);
    // The option carries a percentage only while the screens' words (the
    // on-demand files too) are not all there: Arabic has them all today, and
    // loses some each time English grows, so neither is held here.
    expect([...select.options].find((option) => option.value === 'ar-u-nu-arab')!.textContent).toMatch(/١٢٣/);

    fireEvent.change(select, { target: { value: 'ar' } });
    // A tab, the menu or Back would ask now, naming this part (#356).
    expect(unsavedWhat()).toContain('the house’s language and units');
    expect(screen.getByText(/Written right to left/)).toBeTruthy();
    expect(screen.getByText(/Partly translated/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save language and units' }));
    await waitFor(() => expect(mocked.saveAppearance).toHaveBeenCalledWith({ ...SETTINGS, locale: 'ar' }));
  });

  it('sends the clock choice and reports how many panels it reached', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    mocked.saveAppearance?.mockImplementation(async (body: unknown) => ({ ...(body as object), panels_reloaded: 3 }));
    render(<HouseAppearance part="language" />);
    await screen.findByRole('button', { name: 'Save language and units' });

    fireEvent.click(screen.getByRole('button', { name: '24-hour · 15:30' }));
    fireEvent.click(screen.getByLabelText('Show seconds'));
    expect(mocked.saveAppearance).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save language and units' }));
    await waitFor(() =>
      expect(mocked.saveAppearance).toHaveBeenCalledWith({ ...SETTINGS, hour12: false, show_seconds: true }),
    );
    expect(await screen.findByText('Saved. 3 screens reloaded.')).toBeTruthy();
    // Settled: nothing dirty any more, and the reply's count did not become state.
    expect((screen.getByRole('button', { name: 'Save language and units' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends how screens look to Themes: no face, accent or night ink here any more', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    render(<HouseAppearance part="look" />);
    await screen.findByRole('button', { name: 'Save the look' });
    expect(screen.getByRole('link', { name: 'Themes' }).getAttribute('href')).toBe('#/design/themes');
    expect(screen.queryByRole('button', { name: 'Bloom' })).toBeNull();
    expect(screen.queryByLabelText('Accent in daylight — hex')).toBeNull();
    expect(screen.queryByLabelText('Night text — hex')).toBeNull();
  });

  it('keeps calendar words off every screen, as a list', async () => {
    mocked.getAppearance?.mockResolvedValue({ ...SETTINGS, calendar_hide: ['sam working'] });
    mocked.saveAppearance?.mockImplementation(async (body: unknown) => ({ ...(body as object), panels_reloaded: 1 }));
    render(<HouseAppearance part="look" />);

    const words = (await screen.findByLabelText(/Leave out events containing/)) as HTMLInputElement;
    expect(words.value).toBe('sam working');
    fireEvent.change(words, { target: { value: 'sam working, On Call ,' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save the look' }));

    await waitFor(() =>
      expect(mocked.saveAppearance).toHaveBeenCalledWith({ ...SETTINGS, calendar_hide: ['sam working', 'On Call'] }),
    );
  });
});

describe('Language and units in its own words (#368)', () => {
  it('says the clock and its Save in German, with no English left', async () => {
    const words = translatedAdmin('de');
    registerCatalog('de', words);
    await setLocale('de');
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    render(<HouseAppearance part="language" />);
    expect(await screen.findByRole('button', { name: words['admin.language.save']! })).toBeTruthy();
    expect(screen.getByRole('heading', { name: words['admin.language.clock.title']! })).toBeTruthy();
    expect(screen.getByRole('group', { name: words['admin.language.clock.format']! })).toBeTruthy();
    expect(screen.getByLabelText(words['admin.language.clock.seconds']!)).toBeTruthy();
    for (const english of ['Save appearance', 'Clock', 'Time format', 'Show seconds', '12-hour · 3:30 PM']) {
      expect(screen.queryByText(english)).toBeNull();
    }
  });

  it('gives each part its own Save', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    render(<HouseAppearance part="night" />);
    expect(await screen.findByRole('button', { name: 'Save night' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save appearance' })).toBeNull();
  });
});

describe('the house-wide text size (#358)', () => {
  it('sets the least every screen draws at, beside each screen’s own', async () => {
    mocked.getAppearance?.mockResolvedValue(SETTINGS);
    mocked.saveAppearance?.mockImplementation(async (body: unknown) => ({ ...(body as object), panels_reloaded: 2 }));
    render(<HouseAppearance part="look" />);
    const group = await screen.findByRole('group', { name: 'Text size on every screen' });
    fireEvent.click(within(group).getByRole('button', { name: 'Large' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save the look' }));
    await waitFor(() => expect(mocked.saveAppearance).toHaveBeenCalledWith({ ...SETTINGS, text_size: 'large' }));
  });
});
