/* Settings → Connections folds what only a feature's optional need names
 * (#332): Kroger said "Not set up" on every house because Lists is better with
 * it. Set up, or needed by a feature that is on, it stays in the main list. */

import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ features: vi.fn(), integrations: vi.fn() }));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});
vi.mock('../features/connectionFor', () => ({
  CONNECTION_FOR: { kroger: { section: 'connection-kroger', Form: () => null } },
}));
const { form } = vi.hoisted(() => ({
  form: (name: string) => () => <section aria-label={name}>{name} form</section>,
}));
vi.mock('./HomeAssistant', () => ({ HomeAssistant: form('Home Assistant') }));
vi.mock('./ApiTokens', () => ({ ApiTokens: form('API tokens') }));
vi.mock('./HaHooks', () => ({ HaHooks: form('HA hooks') }));
vi.mock('./Frigate', () => ({ FrigateAndCameras: form('Frigate') }));
vi.mock('./Overseerr', () => ({ Overseerr: form('Overseerr') }));
vi.mock('./Plex', () => ({ Plex: form('Plex') }));
vi.mock('./Hdhomerun', () => ({ Hdhomerun: form('HDHomeRun') }));
vi.mock('./Tunarr', () => ({ Tunarr: form('Tunarr') }));
vi.mock('./Homedocs', () => ({ Homedocs: form('Homedocs') }));
vi.mock('./Immich', () => ({ Immich: form('Immich') }));
vi.mock('./Synology', () => ({ Synology: form('Synology Photos') }));
vi.mock('./Mealie', () => ({ Mealie: form('Mealie') }));
vi.mock('./Kroger', () => ({ Kroger: form('Kroger') }));
vi.mock('./MusicAssistant', () => ({ MusicAssistant: form('Music Assistant') }));
vi.mock('./WatchTargets', () => ({ WatchTargets: form('Watch targets') }));
vi.mock('./Mqtt', () => ({ Mqtt: form('MQTT') }));

import type { DependencyState, FeatureCatalog, FeatureInfo, FeatureNeed } from '../../api/features';
import { depInUse, optionalConnections } from '../features/ConnectionsOverview';
import { _setFeatures } from '../features/useFeatures';
import { ConnectionsPage, optionalRows, sectionsInUse } from './ConnectionsPage';
import { registerCatalog, setLocale } from '../../../src/core/i18n.js';
import { translatedAdmin } from '../../../src/i18n/translated-admin';
const arAdmin = translatedAdmin('ar');

const dep = (id: string, name: string, over: Partial<DependencyState> = {}): DependencyState => ({
  id, name, kind: 'service', core: false, state: 'missing', checked: true, what_it_is: '', why: '',
  setup_link: '', help: '', used_by: [], ...over,
});
const need = (ids: string[], required: boolean) => ({ ids, required, explanation: '', adds: '', help: '', satisfied: false }) as FeatureNeed;
const feature = (id: string, name: string, needs: FeatureNeed[]) =>
  ({ id, name, enabled: true, needs }) as unknown as FeatureInfo;

const LISTS = feature('lists', 'Lists', [need(['homeframe_lists'], true), need(['kroger'], false), need(['ble_tags'], false)]);
const catalog = (deps: DependencyState[], features: FeatureInfo[] = [LISTS]): FeatureCatalog =>
  ({ migrated: 'fresh', features, attention: [], dependencies: deps }) as unknown as FeatureCatalog;

const KROGER = dep('kroger', 'Kroger cart', { used_by: ['lists'] });
const TAGS = dep('ble_tags', 'Bluetooth tags', { kind: 'ha_integration', used_by: ['lists'] });

describe('a connection only an optional need names', () => {
  it('is not in use until somebody sets it up', () => {
    expect(depInUse(KROGER, [LISTS])).toBe(false);
    expect(depInUse({ ...KROGER, state: 'found' }, [LISTS])).toBe(false);
    expect(depInUse({ ...KROGER, state: 'working' }, [LISTS])).toBe(true);
    expect(depInUse({ ...KROGER, state: 'not_working' }, [LISTS])).toBe(true);
  });

  it('is in use when another feature that is on needs it', () => {
    const cart = feature('cart', 'Cart', [need(['kroger'], true)]);
    expect(depInUse({ ...KROGER, used_by: ['lists', 'cart'] }, [LISTS, cart])).toBe(true);
  });

  it('counts as needed when the feature that uses it is not in the catalog', () => {
    expect(depInUse({ ...KROGER, used_by: ['somewhere'] }, [LISTS])).toBe(true);
    expect(depInUse(KROGER)).toBe(true);
  });

  it('goes by the server saying which features need it, when it does', () => {
    // required_by (#332): no need to re-read every feature's needs.
    expect(depInUse({ ...KROGER, required_by: [] })).toBe(false);
    expect(depInUse({ ...KROGER, required_by: ['lists'] }, [LISTS])).toBe(true);
    expect(depInUse({ ...KROGER, state: 'working', required_by: [] })).toBe(true);
    expect(depInUse({ ...KROGER, used_by: [], required_by: [] })).toBe(false);
  });

  it('folds its form, and lists the ones with no form here as rows', () => {
    const read = catalog([KROGER, TAGS, dep('homeframe_lists', 'Homeframe lists', { used_by: ['lists'] })]);
    expect(sectionsInUse(read, [])!.has('connection-kroger')).toBe(false);
    expect(optionalConnections(read).map((d) => d.id)).toEqual(['ble_tags', 'kroger']);
    expect(optionalRows(read).map((d) => d.id)).toEqual(['ble_tags']);
  });
});

describe('Settings → Connections', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.integrations.mockResolvedValue({ integrations: [] });
  });

  it('folds Kroger under a closed More connections with a count', async () => {
    const read = catalog([KROGER, TAGS, dep('immich', 'Immich', { used_by: ['photos'] })]);
    mocks.features.mockResolvedValue(read);
    _setFeatures(read);
    render(<ConnectionsPage />);
    const summary = await screen.findByText(/^More connections \(\d+\)$/);
    const fold = summary.closest('details')!;
    expect(fold.open).toBe(false);
    // 16 folded forms (all but Immich) and the one optional row with no form.
    expect(summary.textContent).toBe('More connections (17)');
    expect(summary.tagName).toBe('SUMMARY');
    expect(within(fold).getByRole('region', { name: 'Kroger' })).toBeTruthy();
    expect(within(fold).getByText('Optional for Lists.')).toBeTruthy();
    expect(within(fold).getByText('Bluetooth tags')).toBeTruthy();
    // In use: outside the fold. Optional: not "Not set up" in the overview.
    expect(fold.contains(screen.getByRole('region', { name: 'Immich' }))).toBe(false);
    const overview = document.getElementById('connections-overview')!;
    expect(within(overview).queryByText('Kroger cart')).toBeNull();
    expect(within(overview).getByText('Immich')).toBeTruthy();
  });

  it('keeps Kroger in the main list once it is set up', async () => {
    const read = catalog([{ ...KROGER, state: 'working' }]);
    mocks.features.mockResolvedValue(read);
    _setFeatures(read);
    render(<ConnectionsPage />);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Kroger' })).toBeTruthy());
    const fold = screen.getByText(/^More connections/).closest('details')!;
    expect(fold.contains(screen.getByRole('region', { name: 'Kroger' }))).toBe(false);
    expect(within(fold).queryByText('Optional for Lists.')).toBeNull();
  });
});

describe('Settings → Connections in Arabic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.integrations.mockResolvedValue({ integrations: [] });
    registerCatalog('ar', arAdmin);
  });
  afterEach(() => { void setLocale('en-US'); });

  it('names the connections and the features by id in the admin\'s language', async () => {
    // The catalog sends the registry's English; an id the catalogs do not hold
    // (Bluetooth tags, Lists here) keeps it.
    const todo = feature('todo_lists', 'Shopping and to-do lists', [need(['covers', 'ble_tags'], false)]);
    const covers = dep('covers', 'Blinds, shades and garage doors', { kind: 'ha_integration', used_by: ['todo_lists'], required_by: [] });
    const tags = { ...TAGS, used_by: ['todo_lists', 'lists'] };
    const read = catalog([covers, tags], [todo, LISTS]);
    mocks.features.mockResolvedValue(read);
    _setFeatures(read);
    await setLocale('ar');
    render(<ConnectionsPage />);
    const fold = (await screen.findByText(/^اتصالات أخرى/)).closest('details')!;
    const row = (name: string) => within(fold).getByText(name).closest('li')!.textContent ?? '';
    expect(row('الستائر والمظلات وأبواب المرآب')).toContain('قوائم التسوق والمهام');
    expect(within(fold).queryByText('Blinds, shades and garage doors')).toBeNull();
    // Joined the Arabic way ("A وB"), not with an English comma.
    expect(row('Bluetooth tags')).toContain('قوائم التسوق والمهام وLists');
    expect(row('Bluetooth tags')).not.toContain('Shopping and to-do lists');
    // And its state: "Not found" was English on an Arabic page.
    expect(row('Bluetooth tags')).toContain('غير موجود');
    expect(row('Bluetooth tags')).not.toContain('Not found');
  });
});
