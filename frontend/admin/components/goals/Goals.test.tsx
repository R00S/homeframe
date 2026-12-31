/**
 * "What do you want your home to do?" (review, Dec 29): seven outcomes, each
 * saying what it needs before anybody says yes, turned on in place with only
 * what is missing to set up, and ending with something to try.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  features: vi.fn(), switchFeature: vi.fn(), moments: vi.fn(), testDoorbell: vi.fn(), tryGoal: vi.fn(),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});
vi.mock('../features/connectionFor', () => ({
  CONNECTION_FOR: { music_assistant: { section: 'connection-music', Form: () => <p>the Music Assistant form</p> } },
}));

import type { DependencyState, FeatureCatalog, FeatureInfo } from '../../api/features';
import { _setFeatures } from '../features/useFeatures';
import { GOALS, Goals, goalsFor, goalWorking } from './Goals';

const MA: DependencyState = {
  id: 'music_assistant', name: 'Music Assistant', kind: 'service', core: false, state: 'missing',
  checked: true, what_it_is: 'A music server.', why: 'Music on screens.', setup_link: '', help: 'music-assistant',
};
const LINKS: DependencyState = { ...MA, id: 'calendar_links', name: 'Calendar links', help: 'calendar-links' };

function feature(id: string, over: Partial<FeatureInfo> = {}): FeatureInfo {
  return {
    id, name: id, tier: 'optional', maturity: 'stable', maturity_note: '', summary: '', devices: ['wall'], where: '',
    help: '', enabled: false, state: 'ready', builds_on: [], needs: [], ...over,
  };
}

const MUSIC = feature('music', {
  name: 'Music on screens', state: 'unavailable',
  needs: [{ ids: ['music_assistant'], required: true, explanation: 'Needs Music Assistant, connected under Settings → Connections.',
    adds: '', help: 'music-assistant', satisfied: false, dependency: MA }],
});
const CALENDAR = feature('calendar', {
  name: 'Calendar', tier: 'recommended', state: 'unavailable',
  needs: [{ ids: ['calendar_links'], required: true, explanation: 'Paste your calendar’s link.', adds: '', help: 'calendar-links',
    satisfied: false, dependency: LINKS }],
});

const CATALOG: FeatureCatalog = {
  migrated: 'fresh',
  features: [feature('chores'), feature('kids'), CALENDAR, feature('photos', { tier: 'core', enabled: true }), MUSIC,
    feature('cameras'), feature('tv_app')],
  dependencies: [MA, LINKS],
  attention: [],
};

const moments = (doorbells: number, on = true) => ({
  settings: { doorbell: on },
  doorbells: Array.from({ length: doorbells }, (_, n) => ({ entity_id: `event.door_${n}`, name: n ? 'Back door' : 'Front door', area: null, camera: null })),
});

beforeEach(() => {
  vi.clearAllMocks();
  _setFeatures(CATALOG);
  mocks.features.mockResolvedValue(CATALOG);
  mocks.switchFeature.mockResolvedValue({ enabled: true });
  mocks.moments.mockResolvedValue(moments(0));
});

describe('the seven outcomes', () => {
  it('are the seven the review named, in its order, each saying what it needs before Set it up', async () => {
    render(<Goals />);
    const goals = within(screen.getByRole('region', { name: 'What do you want your home to do?' })).getAllByRole('listitem');
    expect(goals.map((goal) => goal.getAttribute('aria-label'))).toEqual([
      'See who’s at the door', 'Give the kids their own screen', 'Put the family calendar on the wall', 'Show our photos',
      'Play music in any room', 'See the cameras', 'Make the TV part of the house',
    ]);
    const needs = ['a doorbell in Home Assistant', 'nothing extra', 'a calendar link, or a sign-in', 'some photos', 'Music Assistant', 'a camera', 'setting switched on in the TV'];
    goals.forEach((goal, at) => expect(goal.textContent).toContain(needs[at]!));
    // And then the whole list.
    expect(screen.getByRole('link', { name: 'See everything' }).getAttribute('href')).toBe('#/features');
  });

  it('leaves out the door in a house without Home Assistant', () => {
    expect(goalsFor({ ...CATALOG, mode: 'standalone' }).map((goal) => goal.id)).not.toContain('door');
    expect(GOALS).toHaveLength(7);
  });

  it('is turned on in place, with only what is missing to set up, and ends with a try: no article opened', async () => {
    render(<Goals />);
    const music = screen.getByRole('listitem', { name: 'Play music in any room' });
    fireEvent.click(within(music).getByRole('button', { name: 'Set it up' }));
    await waitFor(() => expect(mocks.switchFeature).toHaveBeenCalledWith('music', true));
    // The walk-through, with the connection form itself.
    expect(await within(music).findByText('the Music Assistant form')).toBeTruthy();
    // Music Assistant connected: the walk-through gives way to the try.
    _setFeatures({ ...CATALOG, features: CATALOG.features.map((f) => (f.id === 'music' ? { ...f, enabled: true, state: 'ready' } : f)) });
    await waitFor(() => expect(within(music).getByText('Working')).toBeTruthy());
    expect(within(music).getByText(/Open Find music on every open screen/)).toBeTruthy();
    expect(within(music).getByRole('link', { name: 'Set it up' }).getAttribute('href')).toBe('#/screens');
    // The try itself puts something on the screens, and says how many.
    mocks.tryGoal.mockResolvedValue({ goal: 'music', screens: ['a', 'b'], tvs: [] });
    fireEvent.click(within(music).getByRole('button', { name: 'Show the music' }));
    expect(await within(music).findByText('On 2 screens now.')).toBeTruthy();
    expect(mocks.tryGoal).toHaveBeenCalledWith('music');
  });

  it("ends every goal but the door's with a try on the screens, and says when nothing showed it", async () => {
    _setFeatures({ ...CATALOG, features: CATALOG.features.map((f) => ({ ...f, enabled: true, state: 'ready' })),
      dependencies: [...CATALOG.dependencies, { ...MA, id: 'immich', state: 'working' }] });
    mocks.tryGoal.mockResolvedValue({ goal: 'tv', screens: [], tvs: [] });
    render(<Goals />);
    const tries = document.querySelectorAll('[data-goal-try-now]');
    expect([...tries].map((b) => b.closest('[data-goal]')?.getAttribute('data-goal'))).toEqual(
      ['kids', 'calendar', 'photos', 'music', 'cameras', 'tv']);
    const tv = screen.getByRole('listitem', { name: 'Make the TV part of the house' });
    fireEvent.click(within(tv).getByRole('button', { name: 'Say hello on the TVs' }));
    expect(await within(tv).findByText('Nothing showed it: no screen has a page open.')).toBeTruthy();
  });

  it('turns on what an outcome builds on first: chores, then kids', async () => {
    render(<Goals />);
    fireEvent.click(within(screen.getByRole('listitem', { name: 'Give the kids their own screen' })).getByRole('button', { name: 'Set it up' }));
    await waitFor(() => expect(mocks.switchFeature).toHaveBeenCalledTimes(2));
    expect(mocks.switchFeature.mock.calls).toEqual([['chores', true], ['kids', true]]);
  });

  it('sends a calendar that has no form here to its page in the admin, not to an article', async () => {
    render(<Goals />);
    const calendar = screen.getByRole('listitem', { name: 'Put the family calendar on the wall' });
    fireEvent.click(within(calendar).getByRole('button', { name: 'Set it up' }));
    const there = await within(calendar).findByRole('link', { name: /^Set up calendar links$/i });
    expect(there.getAttribute('href')).toBe('#/settings/sources');
  });

  it('rings the screens as its try once a doorbell is found and on, and says when none is', async () => {
    mocks.moments.mockResolvedValue(moments(2));
    mocks.testDoorbell.mockResolvedValue({ rang: 2, screens: ['a', 'b'], camera: null, place: 'Front door', skipped: [] });
    render(<Goals />);
    const door = screen.getByRole('listitem', { name: 'See who’s at the door' });
    fireEvent.click(await within(door).findByRole('button', { name: 'Ring the screens' }));
    expect(await within(door).findByText('Ringing 2 screens.')).toBeTruthy();
    expect(mocks.testDoorbell).toHaveBeenCalledWith({ silent: false, tvs: false });
    expect(goalWorking(GOALS[0]!, { catalog: CATALOG, moments: moments(0) as never })).toBe(false);
    expect(goalWorking(GOALS[0]!, { catalog: CATALOG, moments: moments(1, false) as never })).toBe(false);
  });
});
