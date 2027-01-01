/**
 * Groups in the entity picker open to show their members, and a member that is
 * itself a group opens in turn (backend api/ha.py `group_members`). A member
 * outside the picker's domains is shown but cannot be chosen.
 */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntityInfo } from '../types';

vi.mock('../api', () => ({
  api: {
    searchEntities: vi.fn(),
    listAreas: vi.fn(async () => ({ areas: [] })),
    listDomains: vi.fn(async () => ({ domains: [] })),
    listHaGroups: vi.fn(),
  },
}));

import { api } from '../api';
import { EntityListPicker, EntityPicker, _resetEntityCache, loadEntities } from './EntityPicker';
import { setShowIds } from '../lib/showIds';
import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';

registerCatalog('en', adminWords);

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

function entity(entityId: string, name: string): EntityInfo {
  return {
    entity_id: entityId, domain: entityId.split('.')[0] ?? '', name,
    area_id: null, area_name: null, device_id: null, device_name: null, device_class: null,
    unit_of_measurement: null, icon: null, entity_category: null, disabled: false, hidden: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  _resetEntityCache();
  mocked.searchEntities?.mockResolvedValue({
    total: 5,
    entities: [
      entity('group.upstairs', 'Upstairs'),
      entity('group.bedroom', 'Bedroom'),
      entity('light.bed_left', 'Bed left'),
      entity('light.landing', 'Landing'),
      entity('switch.fan', 'Fan'),
    ],
  });
  mocked.listHaGroups?.mockResolvedValue({
    groups: {
      'group.upstairs': ['group.bedroom', 'light.landing', 'switch.fan'],
      'group.bedroom': ['light.bed_left', 'group.upstairs'],
    },
  });
});

afterEach(() => _resetEntityCache());

async function openPicker(domains?: string[]) {
  const onChange = vi.fn();
  render(<EntityPicker value={null} onChange={onChange} domains={domains} label="Light" />);
  fireEvent.click(await screen.findByRole('button', { name: /select an entity/i }));
  return onChange;
}

describe('EntityPicker groups', () => {
  it('opens a group, and a group inside it, and picks a member', async () => {
    const onChange = await openPicker();

    fireEvent.click(await screen.findByRole('button', { name: 'Show the 3 in Upstairs' }));
    const upstairs = screen.getByRole('list', { name: 'In Upstairs' });
    expect(within(upstairs).getByText('Landing')).toBeTruthy();

    fireEvent.click(within(upstairs).getByRole('button', { name: 'Show the 1 in Bedroom' }));
    // The bedroom's way back to upstairs is not offered: it would open forever.
    const bedroom = screen.getByRole('list', { name: 'In Bedroom' });
    expect(within(bedroom).queryByText('Upstairs')).toBeNull();

    fireEvent.click(within(bedroom).getByRole('button', { name: /Bed left/ }));
    expect(onChange).toHaveBeenCalledWith('light.bed_left');
  });

  it('shows a member the picker cannot take, without letting it be chosen', async () => {
    mocked.searchEntities?.mockResolvedValue({
      total: 3,
      entities: [entity('light.upstairs', 'Upstairs lights'), entity('light.landing', 'Landing'), entity('switch.fan', 'Fan')],
    });
    mocked.listHaGroups?.mockResolvedValue({ groups: { 'light.upstairs': ['light.landing', 'switch.fan'] } });
    await openPicker(['light']);

    fireEvent.click(await screen.findByRole('button', { name: 'Show the 2 in Upstairs lights' }));
    const members = screen.getByRole('list', { name: 'In Upstairs lights' });
    expect((within(members).getByRole('button', { name: /Landing/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(members).getByRole('button', { name: /Fan/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('still lists everything when the members cannot be had', async () => {
    mocked.listHaGroups?.mockRejectedValue(new Error('Home Assistant is not reachable'));
    await openPicker();
    expect(await screen.findByRole('button', { name: /Upstairs/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Show the/ })).toBeNull();
  });
});

describe('EntityPicker keys', () => {
  it('moves through the list with the arrow keys and picks with Enter (#393)', async () => {
    const onChange = await openPicker();
    const search = screen.getByRole('searchbox', { name: /search/i });
    await screen.findByRole('button', { name: /Landing/ });
    fireEvent.change(search, { target: { value: 'landing' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('light.landing');
  });

  it('ArrowDown from the search goes to the first choice, ArrowUp back to the search', async () => {
    await openPicker();
    const search = screen.getByRole('searchbox', { name: /search/i });
    await screen.findByRole('button', { name: /Landing/ });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const first = document.activeElement as HTMLElement;
    expect(first.classList.contains('hda-picker__option')).toBe(true);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).not.toBe(first);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(search);
  });
});

describe('EntityPicker devices it cannot offer', () => {
  it('says how many of its kinds are left out and why, with the help', async () => {
    mocked.searchEntities?.mockResolvedValue({
      total: 1,
      entities: [entity('light.landing', 'Landing')],
      unlisted: ['light.old_yaml', 'light.other_yaml', 'sensor.template'],
    });
    await openPicker(['light']);
    const line = await screen.findByText(/2 Home Assistant devices aren't listed here/);
    expect(line.textContent).toMatch(/no ID of their own \(a unique ID\)/);
    expect(screen.getByRole('link', { name: 'Why, and how to add them' }).getAttribute('href')).toBe('?help=missing-devices');
  });

  it('says nothing when every device can be picked', async () => {
    await openPicker();
    await screen.findByRole('button', { name: /Landing/ });
    expect(document.querySelector('[data-picker-unlisted]')).toBeNull();
  });
});

describe('EntityListPicker', () => {
  it('shows the chosen ones by name, adds from the picker and removes from a chip', async () => {
    const onChange = vi.fn();
    render(<EntityListPicker value={['light.landing']} onChange={onChange} label="Lights" />);
    const chosen = screen.getByRole('list', { name: 'Lights' });
    expect(await within(chosen).findByText('Landing')).toBeTruthy();
    fireEvent.click(within(chosen).getByRole('button', { name: 'Remove Landing' }));
    expect(onChange).toHaveBeenLastCalledWith([]);

    fireEvent.click(await screen.findByRole('button', { name: /select an entity/i }));
    fireEvent.click(await screen.findByText('Fan'));
    expect(onChange).toHaveBeenLastCalledWith(['light.landing', 'switch.fan']);
  });
});

describe('EntityPicker browsing (#307)', () => {
  const placed = (entityId: string, name: string, area: [string, string] | null): EntityInfo => ({
    ...entity(entityId, name), area_id: area?.[0] ?? null, area_name: area?.[1] ?? null,
  });
  beforeEach(() => {
    mocked.searchEntities?.mockResolvedValue({
      total: 4,
      entities: [
        placed('light.kitchen_main', 'Kitchen Main', ['kitchen', 'Kitchen']),
        placed('switch.kettle', 'Kettle', ['kitchen', 'Kitchen']),
        placed('sensor.dryer_status', 'Dryer', ['laundry', 'Laundry']),
        placed('vacuum.downstairs', 'Robot Vacuum', null),
      ],
    });
    mocked.listHaGroups?.mockResolvedValue({ groups: {} });
  });

  it('lists every device under its room, no room last, and picks from an opened room', async () => {
    const onChange = await openPicker();
    fireEvent.click(await screen.findByRole('button', { name: 'By room' }));
    const heads = screen.getAllByRole('button', { expanded: false }).map((b) => b.textContent);
    expect(heads).toEqual(['Kitchen2', 'Laundry1', 'No room1']);
    // Nothing is listed until a room is opened.
    expect(screen.queryByRole('button', { name: /Kettle/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Kitchen/ }));
    const kitchen = screen.getByRole('list', { name: 'Kitchen' });
    fireEvent.click(within(kitchen).getByRole('button', { name: /Kettle/ }));
    expect(onChange).toHaveBeenCalledWith('switch.kettle');
  });

  it('lists every device under its kind, in words', async () => {
    await openPicker();
    fireEvent.click(await screen.findByRole('button', { name: 'By kind' }));
    const heads = screen.getAllByRole('button', { expanded: false }).map((b) => b.querySelector('bdi')?.textContent);
    expect(heads).toEqual(['Lights', 'Sensors', 'Switches', 'Vacuums']);
  });

  it('a search narrows the groups and opens the ones it leaves', async () => {
    await openPicker();
    fireEvent.click(await screen.findByRole('button', { name: 'By room' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search entities' }), { target: { value: 'dry' } });
    const laundry = screen.getByRole('list', { name: 'Laundry' });
    expect(within(laundry).getByRole('button', { name: /Dryer/ })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Kitchen' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Kitchen/ })).toBeNull();
  });
});

describe('EntityPicker rows (#313)', () => {
  it('name a device by the name Home Assistant shows, with its room, and its id only as small print', async () => {
    mocked.searchEntities?.mockResolvedValue({
      total: 3,
      entities: [
        { ...entity('sensor.dryer_status', 'Dryer'), area_id: 'laundry', area_name: 'Laundry' },
        // A device-named entity whose own name is its id: the device's name.
        { ...entity('sensor.washer', 'sensor.washer'), device_name: 'Washer' },
        entity('switch.porch_light_2', ''),
      ],
    });
    mocked.listHaGroups?.mockResolvedValue({ groups: {} });
    await openPicker();
    const dryer = await screen.findByRole('button', { name: /Dryer/ });
    expect(dryer.querySelector('.hda-picker__name')?.textContent).toBe('Dryer');
    expect(dryer.querySelector('.hda-picker__sub .hda-picker__where')?.textContent).toBe('Laundry');
    // Names by default; its id with Show ids on (#359).
    expect(dryer.querySelector('.hda-picker__id')).toBeNull();
    act(() => setShowIds(true));
    expect(dryer.querySelector('.hda-picker__sub .hda-picker__id')?.textContent).toBe('sensor.dryer_status');
    act(() => setShowIds(false));
    const names = [...document.querySelectorAll('.hda-picker__option .hda-picker__name')].map((n) => n.textContent);
    expect(names).toContain('Washer');
    expect(names).toContain('Porch light 2');
    expect(names).not.toContain('sensor.washer');
  });
});

describe('EntityPicker, a device Home Assistant no longer has (#357)', () => {
  it('says so in words, with Choose another and Clear', async () => {
    const onChange = vi.fn();
    render(<EntityPicker value="light.old_porch" onChange={onChange} label="Light" />);
    expect(await screen.findByText('This device is no longer in Home Assistant. Choose another or clear it.')).toBeTruthy();
    expect(screen.queryByText('Unknown entity')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith(null);

    fireEvent.click(screen.getByRole('button', { name: 'Choose another' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('says nothing of it while the list is still loading', () => {
    mocked.searchEntities?.mockReturnValue(new Promise(() => {}));
    render(<EntityPicker value="light.old_porch" onChange={vi.fn()} label="Light" />);
    expect(screen.queryByText(/no longer in Home Assistant/)).toBeNull();
  });

  it('offers no Clear where the field cannot be empty', async () => {
    render(<EntityPicker value="light.old_porch" onChange={vi.fn()} label="Light" allowClear={false} />);
    await screen.findByText(/no longer in Home Assistant/);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});

describe('a big house’s entities (#383)', () => {
  const house = Array.from({ length: 1234 }, (_, index) => entity(`sensor.s${String(index).padStart(4, '0')}`, `S ${index}`));

  it('reads them a page at a time from a server that pages', async () => {
    mocked.searchEntities?.mockImplementation(async ({ offset = 0, limit }: { offset?: number; limit: number }) => ({
      total: house.length, offset, entities: house.slice(offset, offset + limit),
    }));
    const all = await loadEntities();
    expect(all.map((e) => e.entity_id)).toEqual(house.map((e) => e.entity_id));
    // 1,234 entities: three reads, none by domain.
    expect(mocked.searchEntities).toHaveBeenCalledTimes(3);
    expect(mocked.listDomains).not.toHaveBeenCalled();
  });

  it('widens by domain on an older server that has no offset', async () => {
    mocked.listDomains?.mockResolvedValue({ domains: ['sensor'] });
    mocked.searchEntities?.mockImplementation(async ({ domain, limit }: { domain?: string[]; limit: number }) => ({
      total: house.length, entities: domain ? house : house.slice(0, limit),
    }));
    const all = await loadEntities();
    expect(all).toHaveLength(house.length);
    expect(mocked.listDomains).toHaveBeenCalledTimes(1);
  });
});

describe('EntityPicker words (the admin review)', () => {
  it('says each row’s kind in words, never the domain, and no search timing', async () => {
    mocked.searchEntities?.mockResolvedValue({
      total: 2,
      entities: [entity('media_player.kitchen', 'Kitchen speaker'), entity('binary_sensor.door', 'Door')],
    });
    mocked.listHaGroups?.mockResolvedValue({ groups: {} });
    await openPicker();
    await screen.findByText('Kitchen speaker');
    const kinds = [...document.querySelectorAll('.hda-picker__domain')].map((chip) => chip.textContent);
    expect(kinds).toEqual(expect.arrayContaining(['Speakers and TVs', 'Open, closed and motion']));
    expect(document.body.textContent).not.toMatch(/media_player|binary_sensor/);
    expect(document.querySelector('.hda-picker__meta')!.textContent).not.toMatch(/\bms\b/);
  });
});
