import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCatalog, setLocale } from '../../../src/core/i18n.js';
import { translatedAdmin } from '../../../src/i18n/translated-admin';

const mocks = vi.hoisted(() => ({ features: vi.fn(), switchFeature: vi.fn() }));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import type { FeatureCatalog, FeatureInfo } from '../../api/features';
vi.mock('./connectionFor', () => ({
  CONNECTION_FOR: { music_assistant: { section: 'connection-music', Form: () => <p>the Music Assistant form</p> } },
}));

import { Features } from './Features';
import { ConnectionsOverview } from './ConnectionsOverview';
import { FeatureGate } from './FeatureGate';
import { DependencyBadge } from './DependencyBadge';
import { _setFeatures } from './useFeatures';
import { _resetShowBeta, setShowBeta } from '../../lib/showBeta';

// The rows below are about everything a feature says: beta ones shown, as with the switch on.
beforeEach(() => setShowBeta(true));

const MA = {
  id: 'music_assistant', name: 'Music Assistant', kind: 'service', core: false, state: 'missing' as const,
  checked: true, what_it_is: 'A music server.', why: 'Music on screens.', setup_link: '', help: 'music-assistant',
};

function feature(over: Partial<FeatureInfo>): FeatureInfo {
  return {
    id: 'music_mode', name: 'Whole-home music', tier: 'optional', maturity: 'stable', maturity_note: '',
    summary: 'One queue in any rooms.',
    devices: ['wall'], where: 'Household → Music', help: 'music-assistant', enabled: false,
    state: 'unavailable', builds_on: [],
    needs: [{ ids: ['music_assistant'], required: true, explanation: 'Needs Music Assistant to play.', adds: '',
      help: 'music-assistant', satisfied: false, dependency: MA }],
    ...over,
  };
}

const CATALOG: FeatureCatalog = {
  migrated: 'fresh',
  features: [
    feature({}),
    feature({ id: 'boards', name: 'Boards on screens', tier: 'core', enabled: true, state: 'ready', needs: [], summary: 'What screens show.' }),
    feature({ id: 'weather', name: 'Weather', tier: 'recommended', enabled: true, state: 'ready', needs: [], summary: 'The forecast.' }),
    feature({
      id: 'tablet_voice', name: 'Tablet as a voice assistant', enabled: false, state: 'ready', needs: [],
      summary: 'A tablet listens for a wake word.', maturity: 'beta',
      maturity_note: 'Built and unit-tested, but not yet run on a real tablet. Tell us on GitHub how it went.',
    }),
  ],
  dependencies: [MA],
  attention: [],
};

describe('Features', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.features.mockResolvedValue(CATALOG);
    mocks.switchFeature.mockResolvedValue({ id: 'music_mode', enabled: true });
    _setFeatures(CATALOG);
  });

  it('groups features as Working, Needs setup and Off, core with no switch (#332)', () => {
    _setFeatures({ ...CATALOG, features: [...CATALOG.features, feature({ id: 'chores', name: 'Chores and rewards', enabled: true, needs: [] })] });
    render(<Features />);
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings).toEqual(['Working (2)', 'Needs setup (1)', 'Off (2)']);
    const working = document.getElementById('features-working')!;
    expect(within(working).getByRole('listitem', { name: 'Weather' })).toBeTruthy();
    // Recommended before always on; the group's own word is not said again.
    expect(within(working).getAllByRole('listitem').map((item) => item.getAttribute('aria-label'))).toEqual(['Weather', 'Boards on screens']);
    expect(within(working).queryByText('Working')).toBeNull();
    const boards = screen.getByRole('listitem', { name: 'Boards on screens' });
    expect(within(boards).queryByRole('switch')).toBeNull();
    expect(within(boards).getByText('Always on')).toBeTruthy();
    const setup = document.getElementById('features-setup')!;
    expect(within(setup).getByText('Needs something')).toBeTruthy();
    const off = document.getElementById('features-off')!;
    expect(within(off).getByRole('listitem', { name: 'Whole-home music' })).toBeTruthy();
    // Off and ready to turn on says so; off and not set up says nothing more.
    expect(within(screen.getByRole('listitem', { name: 'Tablet as a voice assistant' })).getByText('Ready')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: 'Whole-home music' })).queryByText('Off')).toBeNull();
  });

  it('marks a recommended feature that is off', () => {
    _setFeatures({ ...CATALOG, features: [feature({ id: 'chores', name: 'Chores and rewards', tier: 'recommended' })] });
    render(<Features />);
    expect(within(screen.getByRole('listitem', { name: 'Chores and rewards' })).getByText('Recommended')).toBeTruthy();
  });

  it('turns a feature on and says what it still needs', async () => {
    render(<Features />);
    const music = screen.getByRole('listitem', { name: 'Whole-home music' });
    fireEvent.click(within(music).getByRole('switch'));
    await waitFor(() => expect(mocks.switchFeature).toHaveBeenCalledWith('music_mode', true));
    expect(await screen.findByText('Whole-home music is on. Set up Music Assistant below so it can work.')).toBeTruthy();
    // The walk-through: only what it still needs, with its connection form in place.
    const walk = within(music).getByRole('region', { name: 'Set up what Whole-home music needs' });
    expect(within(walk).getByText('Needs Music Assistant to play.')).toBeTruthy();
    expect(within(walk).getByText('the Music Assistant form')).toBeTruthy();
  });

  it('marks a beta feature with a badge that opens its note, and no other', () => {
    render(<Features />);
    const voice = screen.getByRole('listitem', { name: 'Tablet as a voice assistant' });
    // A word, in a real button (keyboard-reachable), named for what it opens.
    const badge = within(voice).getByRole('button', { name: /^Beta \(what this means\)$/ });
    expect(badge.textContent).toContain('Beta');
    expect(badge.getAttribute('aria-expanded')).toBe('false');
    const note = document.getElementById(badge.getAttribute('aria-controls')!)!;
    expect(note.hidden).toBe(true);
    fireEvent.click(badge);
    expect(badge.getAttribute('aria-expanded')).toBe('true');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('not yet run on a real tablet');
    fireEvent.click(badge);
    expect(note.hidden).toBe(true);
    // A stable feature has none.
    const music = screen.getByRole('listitem', { name: 'Whole-home music' });
    expect(within(music).queryByRole('button', { name: /Beta/ })).toBeNull();
  });

  it('finds a feature by name or summary', () => {
    render(<Features />);
    fireEvent.change(screen.getByLabelText('Find a feature'), { target: { value: 'forecast' } });
    expect(screen.getByRole('listitem', { name: 'Weather' })).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: 'Whole-home music' })).toBeNull();
  });

  it('finds a feature from a plain sentence, by its everyday words (release review)', () => {
    _setFeatures({ ...CATALOG, features: [...CATALOG.features, feature({
      id: 'camera_popups', name: 'Camera popups', needs: [],
      summary: 'When a person or a package is at a camera, it pops up on the screens and TVs in rooms where someone is.',
    })] });
    render(<Features />);
    fireEvent.change(screen.getByLabelText('Find a feature'), { target: { value: 'someone at the door' } });
    expect(screen.getByRole('listitem', { name: 'Camera popups' })).toBeTruthy();
    expect(screen.queryByRole('listitem', { name: 'Weather' })).toBeNull();
    // Words that say nothing find nothing.
    fireEvent.change(screen.getByLabelText('Find a feature'), { target: { value: 'the of at' } });
    expect(screen.queryByRole('listitem', { name: 'Camera popups' })).toBeNull();
  });

  it('keeps a row switched on where it was, with its walk-through open', async () => {
    render(<Features />);
    const music = screen.getByRole('listitem', { name: 'Whole-home music' });
    fireEvent.click(within(music).getByRole('switch'));
    await waitFor(() => expect(mocks.switchFeature).toHaveBeenCalled());
    _setFeatures({ ...CATALOG, features: CATALOG.features.map((f) => (f.id === 'music_mode' ? { ...f, enabled: true } : f)) });
    const off = document.getElementById('features-off')!;
    expect(await within(off).findByRole('region', { name: 'Set up what Whole-home music needs' })).toBeTruthy();
  });
});

describe('beta features wait behind Show beta (review, Dec 29)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setShowBeta(false);
    _resetShowBeta();
    _setFeatures(CATALOG);
  });

  it('a new home sees none until it asks, a search finds them, and the switch is remembered', () => {
    const { unmount } = render(<Features />);
    expect(screen.queryByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeNull();
    expect(document.querySelector('[data-beta-hidden]')!.textContent).toMatch(/^1 beta feature is hidden/);
    // A search always finds it.
    fireEvent.change(screen.getByLabelText('Find a feature'), { target: { value: 'wake word' } });
    expect(screen.getByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Find a feature'), { target: { value: '' } });
    expect(screen.queryByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Show beta features (1)' }));
    expect(screen.getByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeTruthy();
    expect(document.querySelector('[data-beta-hidden]')).toBeNull();
    unmount();
    // Remembered in this browser: the next visit opens with them shown.
    _resetShowBeta();
    render(<Features />);
    expect(screen.getByRole('switch', { name: 'Show beta features (1)' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeTruthy();
  });

  it('never hides a beta feature that is on', () => {
    _setFeatures({ ...CATALOG, features: CATALOG.features.map((f) => (f.id === 'tablet_voice' ? { ...f, enabled: true } : f)) });
    render(<Features />);
    expect(screen.getByRole('listitem', { name: 'Tablet as a voice assistant' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Show beta/ })).toBeNull();
  });

  it('asks what the home should do, from Features too', () => {
    render(<Features />);
    const ask = screen.getByRole('button', { name: 'What do you want your home to do?' });
    expect(ask.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(ask);
    expect(screen.getByRole('region', { name: 'What do you want your home to do?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See everything' }));
    expect(screen.queryByRole('region', { name: 'What do you want your home to do?' })).toBeNull();
  });
});

describe('Features in the admin\'s language (#332)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.features.mockResolvedValue(CATALOG);
    mocks.switchFeature.mockResolvedValue({ id: 'music_mode', enabled: true });
    _setFeatures({ ...CATALOG, features: [...CATALOG.features, feature({ id: 'chores', name: 'Chores and rewards', enabled: true, needs: [] })] });
  });
  afterEach(async () => { await setLocale('en-US'); });

  it('in German', async () => {
    registerCatalog('de', translatedAdmin('de'));
    await setLocale('de');
    render(<Features />);
    const setup = document.getElementById('features-setup')!;
    expect(within(setup).getByText('Braucht noch etwas')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: 'Boards auf Bildschirmen' })).getByText('Immer an')).toBeTruthy();
    const music = screen.getByRole('listitem', { name: 'Musik im ganzen Haus' });
    fireEvent.click(within(music).getByRole('button', { name: 'Was sie braucht' }));
    expect(within(music).getByRole('heading', { name: 'Was du brauchst' })).toBeTruthy();
    expect(screen.getByLabelText('Funktion suchen')).toBeTruthy();
    fireEvent.click(within(music).getByRole('switch'));
    expect(await screen.findByText(/^Musik im ganzen Haus ist an\. Richte unten .*Music Assistant ein, damit es funktioniert\.$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Needs something|What it needs|Set up|Always on/);
  });

  it('in Arabic', async () => {
    registerCatalog('ar', translatedAdmin('ar'));
    await setLocale('ar');
    render(<Features />);
    const setup = document.getElementById('features-setup')!;
    expect(within(setup).getByText('تحتاج إلى شيء')).toBeTruthy();
    const music = screen.getByRole('listitem', { name: 'الموسيقى في كل البيت' });
    fireEvent.click(within(music).getByRole('button', { name: 'ما تحتاجه' }));
    fireEvent.click(within(music).getByRole('switch'));
    expect(await screen.findByText(/مفعّلة\. أعدّ .*Music Assistant.* أدناه لكي تعمل\.$/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Needs something|What it needs|Set up|Always on/);
  });
});

describe('what the server says of a feature, in the admin\'s language (#332)', () => {
  const SAID = ['featureSummary', 'featureWhere', 'featureNeed'];
  const open = (name: string) => {
    const row = screen.getByRole('listitem', { name });
    fireEvent.click(row.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!);
    return row;
  };
  const newer = feature({
    id: 'from_the_future', name: 'A newer feature', summary: 'Something a newer server has.', where: 'Somewhere new',
    needs: [{ ...feature({}).needs[0]!, ids: ['newer_thing'], explanation: 'Needs a newer thing.' }],
  });
  beforeEach(() => {
    vi.clearAllMocks();
    _setFeatures({ ...CATALOG, features: [feature({}), newer] });
  });
  afterEach(async () => { await setLocale('en-US'); });

  it('says the server\'s English in English: the admin does not carry it twice', () => {
    render(<Features />);
    const music = open('Whole-home music');
    expect(within(music).getByText('One queue in any rooms.')).toBeTruthy();
    expect(within(music).getByText('Needs Music Assistant to play.')).toBeTruthy();
    expect(music.textContent).toContain('Set it up in Household → Music.');
  });

  for (const [tag, findLabel] of [['de', 'Funktion suchen'], ['ar', '']] as const) {
    it(`says the summary, where it is set up and why it needs something in ${tag}, the server's English for an id it lacks`, async () => {
      const words = translatedAdmin(tag);
      for (const group of SAID) expect(Object.keys(words).some((id) => id.startsWith(`admin.${group}.`)), group).toBe(true);
      registerCatalog(tag, words);
      await setLocale(tag);
      render(<Features />);
      const name = words['admin.featureName.music_mode']!;
      const music = open(name);
      const summary = words['admin.featureSummary.music_mode']!;
      const why = words['admin.featureNeed.music_mode.music_assistant']!;
      const where = words['admin.featureWhere.music_mode']!;
      expect(within(music).getByText(summary)).toBeTruthy();
      expect(within(music).getByText(why)).toBeTruthy();
      expect(music.textContent).toContain(where);
      expect(music.textContent).not.toMatch(/One queue in any rooms|Needs Music Assistant|Household → Music/);
      // A feature no catalog holds, from a newer server: its own English.
      const later = open('A newer feature');
      expect(within(later).getByText('Something a newer server has.')).toBeTruthy();
      expect(within(later).getByText('Needs a newer thing.')).toBeTruthy();
      expect(later.textContent).toContain('Somewhere new');
      if (findLabel) {
        // A search finds a feature by the words its row says.
        fireEvent.change(screen.getByLabelText(findLabel), { target: { value: summary.split(' ').slice(0, 3).join(' ') } });
        expect(screen.getByRole('listitem', { name })).toBeTruthy();
        expect(screen.queryByRole('listitem', { name: 'A newer feature' })).toBeNull();
      }
    });
  }

  it('says a feature\'s summary on the page it gates, and why it needs something on its badge, in German', async () => {
    const words = translatedAdmin('de');
    registerCatalog('de', words);
    await setLocale('de');
    _setFeatures({ ...CATALOG, features: [feature({}), newer] });
    const { unmount } = render(<FeatureGate feature="music_mode"><p>the page</p></FeatureGate>);
    expect(document.body.textContent).toContain(words['admin.featureSummary.music_mode']!);
    unmount();
    _setFeatures({ ...CATALOG, features: [feature({ enabled: true })] });
    render(<DependencyBadge feature="music_mode" />);
    expect(document.body.textContent).toContain(words['admin.featureNeed.music_mode.music_assistant']!);
    expect(document.body.textContent).not.toContain('Needs Music Assistant to play.');
  });
});

describe('what a connection adds, what it is and a feature\'s notes, in the admin\'s language (#332)', () => {
  const SAID = ['featureAdds', 'depWhat', 'depWhy', 'featureBeta', 'featureSolo'];
  const open = (name: string) => {
    const row = screen.getByRole('listitem', { name });
    fireEvent.click(row.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!);
    return row;
  };
  const HA_MA = { ...MA, id: 'ha_music_assistant', name: 'Music Assistant in Home Assistant', state: 'working' as const,
    what_it_is: 'The integration.', why: 'Rooms for speakers.' };
  const music = feature({ needs: [
    // No explanation of its own: the connection's own words say what it is.
    { ...feature({}).needs[0]!, explanation: '' },
    { ids: ['ha_music_assistant'], required: false, explanation: '', adds: "Finds each speaker's room for you.",
      help: '', satisfied: true, dependency: HA_MA },
  ] });
  const beta = feature({
    id: 'tablet_speaker', name: 'Tablet as a speaker', needs: [], state: 'ready', maturity: 'beta',
    maturity_note: 'Built and unit-tested on the English side.',
  });
  const solo = feature({
    id: 'phone_view', name: 'Phone view', needs: [], state: 'ready', standalone: 'limited',
    standalone_note: 'Less without Home Assistant, in English.',
  });
  beforeEach(() => {
    vi.clearAllMocks();
    _setFeatures({ ...CATALOG, mode: 'standalone', features: [music, beta, solo] });
  });
  afterEach(async () => { await setLocale('en-US'); });

  it('says the server\'s English in English', () => {
    render(<Features />);
    const row = open('Whole-home music');
    expect(within(row).getByText('A music server.')).toBeTruthy();
    expect(within(row).getByText("Finds each speaker's room for you.")).toBeTruthy();
    expect(document.body.textContent).toContain('Less without Home Assistant, in English.');
  });

  for (const tag of ['de', 'ar'] as const) {
    it(`says what a met need adds, what a connection is, the beta and no-Home-Assistant notes in ${tag}`, async () => {
      const words = translatedAdmin(tag);
      for (const group of SAID) expect(Object.keys(words).some((id) => id.startsWith(`admin.${group}.`)), group).toBe(true);
      registerCatalog(tag, words);
      await setLocale(tag);
      render(<Features />);
      const row = open(words['admin.featureName.music_mode']!);
      expect(within(row).getByText(words['admin.depWhat.music_assistant']!)).toBeTruthy();
      expect(within(row).getByText(words['admin.featureAdds.music_mode.ha_music_assistant']!)).toBeTruthy();
      expect(row.textContent).not.toMatch(/A music server|speaker's room/);
      expect(document.body.textContent).toContain(words['admin.featureSolo.phone_view']!);
      expect(document.body.textContent).not.toContain('in English');
      const speaker = screen.getByRole('listitem', { name: words['admin.featureName.tablet_speaker']! });
      expect(speaker.textContent).toContain(words['admin.featureBeta.tablet_speaker']!);
    });
  }

  it('says a met need with nothing of its own by why the connection is wanted, in German', async () => {
    const words = translatedAdmin('de');
    registerCatalog('de', words);
    await setLocale('de');
    _setFeatures({ ...CATALOG, features: [feature({ needs: [{ ...music.needs[1]!, adds: '' }] })] });
    render(<Features />);
    const row = open(words['admin.featureName.music_mode']!);
    expect(within(row).getByText(words['admin.depWhy.ha_music_assistant']!)).toBeTruthy();
  });
});

describe('Connections, by dependency', () => {
  beforeEach(() => _setFeatures({ ...CATALOG, dependencies: [
    { ...MA, used_by: ['music_mode'] },
    { ...MA, id: 'bermuda', name: 'Bermuda (Bluetooth room presence)', kind: 'ha_integration', state: 'working' as const, help: 'bermuda', used_by: ['room_presence'] },
    { ...MA, id: 'raspberry_pi', name: 'A Raspberry Pi behind a screen', kind: 'hardware', state: 'working' as const, help: '', used_by: ['pi_screens'] },
    { ...MA, id: 'adb_debugging', name: 'Developer mode (wireless debugging)', kind: 'device_app', state: 'missing' as const, help: '', used_by: ['tv_app'] },
    // Nothing uses it and it is not set up: left out.
    { ...MA, id: 'mealie', name: 'Mealie', state: 'missing' as const, used_by: [] },
  ] }));

  it('lists what features use, worst first, with where each is set up', () => {
    render(<ConnectionsOverview />);
    const items = screen.getAllByRole('listitem');
    // Not set up before working.
    expect(items.map((item) => item.querySelector('strong')!.textContent)).toEqual([
      'Developer mode (wireless debugging)', 'Music Assistant', 'A Raspberry Pi behind a screen', 'Bermuda (Bluetooth room presence)',
    ]);
    const ma = items[1]!;
    expect(ma.textContent).toContain('Used by Whole-home music.');
    expect(within(ma).getByRole('button', { name: 'Set up' })).toBeTruthy();
    // Set up in Home Assistant: no form here, the article says how.
    const bermuda = items[3]!;
    expect(within(bermuda).getByText('In Home Assistant')).toBeTruthy();
    expect(within(bermuda).getByRole('link', { name: 'How' })).toBeTruthy();
  });

  it('folds what is working under one line (#332)', () => {
    render(<ConnectionsOverview />);
    const fold = screen.getByText('Working (2)').closest('details')!;
    expect(fold.open).toBe(false);
    expect(within(fold).getByText('Bermuda (Bluetooth room presence)')).toBeTruthy();
    expect(within(fold).queryByText('Music Assistant')).toBeNull();
  });

  it('never says a Raspberry Pi or a device setting is in Home Assistant (#332)', () => {
    render(<ConnectionsOverview />);
    const pi = screen.getByText('A Raspberry Pi behind a screen').closest('li')!;
    expect(within(pi).queryByText('In Home Assistant')).toBeNull();
    expect(within(pi).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('#/screens/add/pi');
    const adb = screen.getByText('Developer mode (wireless debugging)').closest('li')!;
    expect(within(adb).getByText('On the device itself')).toBeTruthy();
    expect(screen.queryByText('Mealie')).toBeNull();
  });
});

describe('a page whose feature is off', () => {
  beforeEach(() => _setFeatures(CATALOG));

  it('says so, with the switch, instead of its controls', () => {
    render(<FeatureGate feature="music_mode"><p>the music page</p></FeatureGate>);
    expect(screen.queryByText('the music page')).toBeNull();
    expect(screen.getByText('Whole-home music is off')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn on Whole-home music' })).toBeTruthy();
  });

  it('says a beta feature is beta before it is turned on', () => {
    render(<FeatureGate feature="tablet_voice"><p>the voice page</p></FeatureGate>);
    expect(screen.getByText(/not yet run on a real tablet/)).toBeTruthy();
  });

  it('shows the page when it is on', () => {
    render(<FeatureGate feature="weather"><p>the weather page</p></FeatureGate>);
    expect(screen.getByText('the weather page')).toBeTruthy();
  });
});

describe('the dependency badge', () => {
  beforeEach(() => _setFeatures(CATALOG));

  it('names what is missing, with its article', () => {
    render(<DependencyBadge feature="music_mode" />);
    expect(screen.getByText(/Needs Music Assistant to play\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'About Music Assistant' })).toBeTruthy();
  });

  it('is silent when the feature is ready', () => {
    const { container } = render(<DependencyBadge feature="weather" />);
    expect(container.textContent).toBe('');
  });
});
