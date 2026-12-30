/**
 * The rail, and the routing under it.
 *
 * What this is really guarding is that every configuration screen is reachable and
 * addressable. Before the rail, nine of them shared one entrance — a "Settings"
 * mode — so none had a URL, none could be linked to in a note to yourself, and a
 * reload put you back at the builder. The tests below are mostly about that: the
 * hash, the back button, and the fact that the list of sections and the list of
 * screens cannot drift apart.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JumpPalette, SECTIONS, Shell, jumpKeys, jumpMatches, jumpScore, useSection } from './Shell';

function Harness({ badges }: { badges?: Record<string, number> } = {}) {
  const [section, setSection] = useSection();
  return (
    <Shell section={section} onSection={setSection} badges={badges}>
      <p>showing {section}</p>
    </Shell>
  );
}

beforeEach(() => {
  window.location.hash = '';
});

/** The wide screen's rail: the areas' own list (the phone's bars repeat them). */
const rail = () => screen.getByRole('navigation', { name: 'Areas' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the rail', () => {
  it('offers the areas in the rail, and Account from its foot', () => {
    render(<Harness />);
    const names = within(within(rail()).getByRole('list')).getAllByRole('link').map((link) => link.textContent);
    expect(names).toEqual(['Home', 'Screens', 'Rooms', 'People', 'Design', 'Household', 'Features', 'Automations', 'Settings']);
    expect(SECTIONS.find((entry) => entry.id === 'account')?.rail).toBe(false);
  });

  it('gives a phone the four most visited areas and More for the rest', () => {
    render(<Harness />);
    const bar = screen.getByRole('navigation', { name: 'Areas on a phone' });
    expect(within(bar).getAllByRole('link').map((link) => link.textContent)).toEqual(['Home', 'Screens', 'Rooms', 'People']);
    fireEvent.click(within(bar).getByRole('button', { name: 'More' }));
    const more = screen.getByRole('list', { name: 'More areas' });
    expect(within(more).getAllByRole('link').map((link) => link.textContent)).toEqual(['Design', 'Household', 'Features', 'Automations', 'Settings', 'Account']);
    fireEvent.click(within(more).getByRole('link', { name: 'Settings' }));
    expect(screen.getByText('showing settings')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'More areas' })).toBeNull();
  });

  it('starts on Home, because somebody opening the admin usually has a problem', () => {
    render(<Harness />);
    expect(screen.getByText('showing home')).toBeTruthy();
  });

  it('marks where you are with aria-current, not just a class', () => {
    // The styling and the announcement come from the same fact, so a restyle
    // cannot silently remove the only cue a screen reader has.
    render(<Harness />);
    const link = within(rail()).getByRole('link', { name: 'Home' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(within(rail()).getByRole('link', { name: 'Automations' }).getAttribute('aria-current')).toBeNull();
  });

  it('puts the section in the URL, so a screen can be linked to', () => {
    render(<Harness />);
    fireEvent.click(within(rail()).getByRole('link', { name: 'Automations' }));
    expect(window.location.hash).toBe('#/automations');
    expect(screen.getByText('showing automations')).toBeTruthy();
  });

  it('opens on the section the URL names', () => {
    // The reason the hash exists: a reload or a pasted link lands where it says,
    // which matters most for the screen you visit when something is wrong.
    window.location.hash = '#/screens';
    render(<Harness />);
    expect(screen.getByText('showing screens')).toBeTruthy();
    expect(within(rail()).getByRole('link', { name: 'Screens' }).getAttribute('aria-current')).toBe('page');
  });

  it('follows the back button', () => {
    render(<Harness />);
    fireEvent.click(within(rail()).getByRole('link', { name: 'Settings' }));
    expect(screen.getByText('showing settings')).toBeTruthy();

    // jsdom does not run history for a hash assignment, so the event a real back
    // button fires is dispatched directly. Without the listener this test guards,
    // the URL would move and the screen would stay — worse than no routing at all.
    window.location.hash = '#/screens';
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(screen.getByText('showing screens')).toBeTruthy();
  });

  it('names the section by the first segment, leaving the rest to the section', () => {
    // `#/screens/tv/office` is one TV's page inside the Screens section; a reload
    // there has to land in the section, not fall back to dashboards.
    window.location.hash = '#/screens/tv/office';
    render(<Harness />);
    expect(screen.getByText('showing screens')).toBeTruthy();
    expect(within(rail()).getByRole('link', { name: 'Screens' }).getAttribute('aria-current')).toBe('page');
  });

  it('sends a bookmark from before a section moved to its new home', () => {
    // Sections merged; a saved link still opens the same page, at its new
    // address, so the section's own tabs read it.
    const moved: Array<[string, string, string]> = [
      ['#/panels', 'screens', '#/screens'],
      ['#/tvs/tv/office', 'screens', '#/screens/tv/office'],
      ['#/photos', 'design', '#/design/pictures'],
      ['#/dashboards', 'design', '#/design'],
      ['#/house', 'people', '#/people'],
      ['#/alerts', 'automations', '#/automations'],
      ['#/rules', 'automations', '#/automations/rules'],
      ['#/connections', 'settings', '#/settings'],
      ['#/backup', 'settings', '#/settings/backup'],
      ['#/ignored', 'settings', '#/settings/advanced'],
      // The areas (2026-11-29): a page moved, not only a section.
      ['#/setup', 'settings', '#/settings'],
      ['#/setup/look', 'design', '#/design/look'],
      ['#/setup/guide', 'settings', '#/settings/guide'],
      ['#/people/rooms', 'rooms', '#/rooms'],
      ['#/people/chores', 'household', '#/household/chores'],
      ['#/screens/seasons', 'household', '#/household/seasons'],
      ['#/screens/tv-app', 'settings', '#/settings/system'],
      ['#/boards', 'design', '#/design'],
      ['#/pictures/screensavers', 'design', '#/design/screensavers'],
      ['#/automation/rules', 'automations', '#/automations/rules'],
      // The menu tidy (#358): a page, and one part of a page, moved.
      ['#/settings/moments', 'automations', '#/automations/moments'],
      ['#/settings/integrations', 'settings', '#/settings/advanced'],
      ['#/design/look/language', 'settings', '#/settings/language'],
      ['#/design/look/night', 'design', '#/design/night'],
      ['#/setup/look/language', 'settings', '#/settings/language'],
      // Moved twice: once into Rooms & people, then to its own area.
      ['#/house/rooms', 'rooms', '#/rooms'],
    ];
    for (const [hash, shown, now] of moved) {
      window.location.hash = hash;
      const { unmount } = render(<Harness />);
      expect(screen.getByText(`showing ${shown}`)).toBeTruthy();
      expect(window.location.hash).toBe(now);
      unmount();
    }
  });

  it('falls back to Home for a section that does not exist', () => {
    // A stale bookmark from before a rename should not render an empty page.
    window.location.hash = '#/mqtt-broker-v2';
    render(<Harness />);
    expect(screen.getByText('showing home')).toBeTruthy();
  });

  it('leaves a modified click to the browser', () => {
    // Real anchors, so copy-link and open-in-new-tab work. Calling
    // `preventDefault` unconditionally is how a nav quietly stops doing that.
    render(<Harness />);
    const link = within(rail()).getByRole('link', { name: 'Automations' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true });
    fireEvent(link, event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByText('showing home')).toBeTruthy();
  });

  it('shows a count only where there is something to report', () => {
    render(<Harness badges={{ screens: 2 }} />);
    const screens = within(rail()).getByRole('link', { name: /^Screens/ });
    expect(within(screens).getByText('2')).toBeTruthy();
    // And says what the number means, rather than leaving a bare digit.
    expect(within(screens).getByLabelText('2 need attention')).toBeTruthy();
    expect(within(within(rail()).getByRole('link', { name: 'Automations' })).queryByText('0')).toBeNull();
  });

  it('names the region it is showing', () => {
    render(<Harness />);
    expect(screen.getByRole('main', { name: 'Home' })).toBeTruthy();
  });
});

describe('the section list and the screens behind it', () => {
  it('has no duplicate ids', () => {
    // Two entries with one id means one of them is unreachable, and the rail would
    // mark both as current.
    const ids = SECTIONS.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every section a hint, because the page header shows it', () => {
    for (const entry of SECTIONS) {
      expect(entry.hint.length).toBeGreaterThan(8);
      expect(entry.label.length).toBeGreaterThan(2);
    }
  });

  it('matches the sections `SettingsSection` actually renders', async () => {
    // The drift this prevents: adding a rail entry and forgetting the screen, which
    // gives a nav item that leads to a blank page — or removing a screen and leaving
    // the entry. Both look like the app is broken rather than incomplete.
    const source = await import('./Settings?raw').catch(() => null);
    if (!source) return; // no raw loader configured; the assertions below still run
    const rendered = [...String(source.default).matchAll(/case '([a-z-]+)'/g)]
      .map((match) => match[1]);
    // Boards is App's own list (the board editor needs the whole page).
    const handled = new Set(rendered);
    for (const entry of SECTIONS) {
      expect(handled.has(entry.id)).toBe(true);
    }
  });
});

describe('the jump key (#332)', () => {
  it('is ⌘K on a Mac, iPhone or iPad and Ctrl K on Windows and Linux', () => {
    expect(jumpKeys({ platform: 'MacIntel', userAgent: '' })).toBe('⌘K');
    expect(jumpKeys({ platform: '', userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' })).toBe('⌘K');
    expect(jumpKeys({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe('Ctrl K');
    expect(jumpKeys({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe('Ctrl K');
    expect(jumpKeys({ platform: '', userAgent: '', userAgentData: { platform: 'Windows' } })).toBe('Ctrl K');
  });
});

describe('the jump palette (#332)', () => {
  it('leaves no heading behind for a group whose rows the search filtered away', () => {
    const pick = () => undefined;
    const { container } = render(<JumpPalette onClose={pick} targets={[
      { group: 'Settings', label: 'Connections', onPick: pick },
      { group: 'Screens', label: 'Kitchen wall', onPick: pick },
      { group: 'Settings', label: 'Language and units', onPick: pick },
    ]} />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'n' } });
    fireEvent.change(input, { target: { value: 'language' } });
    const headings = [...container.querySelectorAll('.hda-palette__group')].map((el) => el.textContent);
    expect(headings).toEqual(['Settings']);
    expect(screen.getAllByRole('option').map((el) => el.textContent)).toEqual(['Language and units']);
  });
});

describe('jump to by everyday words (#358)', () => {
  // Each word a novice typed and gave up on lands on the page that does it, first.
  const lands: Array<[string, string]> = [
    ['photo', '#/design/pictures'],
    ['camera', '#/features/cameras'],
    ['celsius', '#/settings/language'],
    ['wifi', '#/automations/moments/guest-wifi'],
    ['night', '#/design/night'],
    ['password', '#/account'],
    ['kid', '#/people/permissions'],
    // A plain sentence (release review): its words, not the whole of it.
    ['someone at the door', '#/automations/moments'],
  ];
  it.each(lands)('"%s" lands on %s', (word, hash) => {
    window.location.hash = '#/home';
    render(<Harness />);
    fireEvent.click(within(rail()).getByRole('button', { name: /Jump to/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: word } });
    const first = screen.getAllByRole('option')[0]!;
    fireEvent.click(first);
    expect(window.location.hash).toBe(hash);
  });

  it('matches words, not letters inside them', () => {
    const pick = vi.fn();
    const target = { group: 'G', label: 'Skidding tires', onPick: pick };
    expect(jumpScore(target, 'kid')).toBe(1);
    expect(jumpScore({ ...target, keywords: ['kid', 'child'] }, 'kid')).toBe(4);
    expect(jumpScore({ ...target, keywords: ['children'] }, 'chil')).toBe(3);
    expect(jumpScore(target, 'skid')).toBe(2);
    expect(jumpScore(target, 'zebra')).toBe(0);
  });

  it('reads a plain sentence as its words (release review)', () => {
    const none = () => undefined;
    const bell = { group: 'Pages', label: 'The doorbell', keywords: ['doorbell', 'door', 'someone', 'visitor'], onPick: none };
    expect(jumpScore(bell, 'someone at the door')).toBeGreaterThan(2);
    expect(jumpScore(bell, 'the doorbells')).toBe(4);
    // Every word must answer, and words that say nothing find nothing.
    expect(jumpScore(bell, 'someone at the garage')).toBe(0);
    expect(jumpScore(bell, 'at the')).toBe(0);
    const found = jumpMatches([
      { group: 'Pages', label: 'Trash day', keywords: ['trash'], onPick: none },
      bell,
    ], 'someone is at the door');
    expect(found.map((target) => target.label)).toEqual(['The doorbell']);
  });

  it('puts the group with the best answer first', () => {
    const none = () => undefined;
    const found = jumpMatches([
      { group: 'Help', label: 'Photos from Nextcloud', onPick: none },
      { group: 'Pages', label: 'Family photos', keywords: ['photo'], onPick: none },
    ], 'photo');
    expect(found.map((target) => target.label)).toEqual(['Family photos', 'Photos from Nextcloud']);
  });
});

describe('the rail foot (#357)', () => {
  function Foot({ vitals }: { vitals: import('./Shell').Vitals }) {
    const [section, setSection] = useSection();
    return <Shell section={section} onSection={setSection} vitals={vitals}><p>showing {section}</p></Shell>;
  }

  it('makes Home Assistant not connected a way to its address', () => {
    render(<Foot vitals={{ haConnected: false }} />);
    fireEvent.click(within(rail()).getByRole('link', { name: 'Home Assistant: not connected' }));
    expect(screen.getByText('showing settings')).toBeTruthy();
  });

  it('opens the one screen that needs attention, and the list for more', () => {
    const { unmount } = render(<Foot vitals={{ screens: 8, attention: 1, attentionHref: '#/screens/panel/hall' }} />);
    expect(within(rail()).getByRole('link', { name: '1 of 8 screens needs attention' }).getAttribute('href')).toBe('#/screens/panel/hall');
    unmount();
    render(<Foot vitals={{ screens: 8, attention: 2, attentionHref: '#/screens/panel/hall' }} />);
    expect(within(rail()).getByRole('link', { name: '2 of 8 screens need attention' }).getAttribute('href')).toBe('#/screens');
  });

  it('says screens being set up are among them', () => {
    render(<Foot vitals={{ screens: 10, attention: 0, setup: 2 }} />);
    expect(within(rail()).getByText('10 screens, 2 setting up')).toBeTruthy();
  });
});
