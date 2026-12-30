/**
 * A screen's status in the admin's language (#332, backend core/screen_status.py):
 * its word and its sentence from their ids and values, with the device worded
 * in each language's grammar, and the server's English for what no catalog
 * says (an older server sends no ids; a newer one may send an id we lack).
 */
import { render, screen as find } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { HouseStatus, StatusScreen } from '../api';
import { registerCatalog, setLocale } from '../../src/core/i18n.js';
import { translatedAdmin } from '../../src/i18n/translated-admin';
import { ScreenStatusCell } from '../components/ScreenStatus';
import { HouseStatusContext, screenDetail, screenWord, statusLine } from './houseStatus';

const NOW = Date.parse('2026-12-28T15:00:00Z');

const unreachable: StatusScreen = {
  id: 'kitchen', source: 'panel', kind: 'wall', name: 'Kitchen', room_id: 'kitchen', href: '#/screens/panel/kitchen',
  status: {
    state: 'offline', word: 'Offline', tone: 'alert', seen: '2026-12-28T14:40:00Z',
    detail: 'Homeframe can’t reach this mini PC. It may be switched off or off the network.',
    word_id: 'admin.screenStatus.state.offline',
    detail_id: 'admin.screenStatus.agent.unreachable', params: { device: 'pc' },
    seen_label: null, seen_label_id: null,
  },
};

const personal: StatusScreen = {
  ...unreachable, id: 'sam', kind: 'phone', name: 'Sam’s phone',
  status: {
    state: 'asleep', word: 'Asleep', tone: 'idle', seen: '2026-12-28T14:40:00Z',
    detail: 'The app is closed or the phone is off the network. It checks in when it can.',
    word_id: 'admin.screenStatus.state.asleep',
    detail_id: 'admin.screenStatus.personal.resting', params: { device: 'phone' },
    seen_label: 'Last checked in', seen_label_id: 'admin.screenStatus.seen.checkedIn',
  },
};

const monitors: StatusScreen = {
  ...unreachable, id: 'hall',
  status: {
    state: 'attention', word: 'Needs attention', tone: 'warn', seen: null,
    detail: 'This screen’s monitors on HDMI-1 and bus 3 stopped answering brightness commands, so night dim can’t change it. It may be switched off at its own button. Homeframe looks again the next time the brightness should change.',
    word_id: 'admin.screenStatus.state.attention',
    detail_id: 'admin.screenStatus.monitor.silent',
    params: { which: { id: 'admin.screenStatus.monitor.onMany', params: { names: ['HDMI-1', { id: 'admin.screenStatus.monitor.bus', params: { bus: 3 } }] } } },
  },
};

beforeAll(() => {
  registerCatalog('de', translatedAdmin('de'));
  registerCatalog('ar', translatedAdmin('ar'));
});
afterEach(async () => { await setLocale('en-US'); });

describe('a screen\'s status in the admin\'s language', () => {
  it('says the server\'s English from the catalog, word for word', () => {
    for (const one of [unreachable, personal, monitors]) {
      expect(screenWord(one.status)).toBe(one.status.word);
      expect(screenDetail(one.status)).toBe(one.status.detail);
    }
    expect(statusLine(personal, NOW)).toMatch(/^Last checked in .+\. The app is closed/);
    expect(statusLine(unreachable, NOW)).toMatch(/^Last seen .+\. Homeframe can’t reach this mini PC\./);
  });

  it('says the word, the sentence and the device in German', async () => {
    await setLocale('de');
    expect(screenWord(unreachable.status)).toBe('Offline');
    expect(screenWord(monitors.status)).toBe('Braucht Aufmerksamkeit');
    expect(screenDetail(unreachable.status)).toBe('Homeframe erreicht diesen Mini-PC nicht. Vielleicht ist das Gerät ausgeschaltet oder nicht im Netzwerk.');
    expect(screenDetail(personal.status)).toContain('das Handy ist nicht im Netzwerk');
    expect(screenDetail(monitors.status)).toMatch(/^Die Monitore dieses Bildschirms an HDMI-1 und Bus 3: keine Antwort mehr/);
    expect(statusLine(unreachable, NOW)).toMatch(/^Zuletzt gesehen .+\. Homeframe erreicht/);
    expect(statusLine(personal, NOW)).toMatch(/^Zuletzt gemeldet .+\. Die App ist geschlossen/);
  });

  it('says them in Arabic', async () => {
    await setLocale('ar');
    expect(screenWord(unreachable.status)).toBe('غير متصل');
    expect(screenDetail(unreachable.status)).toContain('الحاسوب المصغّر');
    expect(statusLine(unreachable, NOW)).toMatch(/^آخر ظهور /);
  });

  it('says the English of an older server (no ids) and of an id no catalog holds', async () => {
    await setLocale('de');
    const older: StatusScreen = { ...unreachable, status: { ...unreachable.status, word_id: undefined, detail_id: undefined, params: undefined } };
    // The state still names its word.
    expect(screenWord(older.status)).toBe('Offline');
    expect(screenDetail(older.status)).toBe(unreachable.status.detail);
    const newer = { ...unreachable.status, detail_id: 'admin.screenStatus.fromTheFuture' };
    expect(screenDetail(newer)).toBe(unreachable.status.detail);
  });

  it('is what the Screens list shows', async () => {
    await setLocale('de');
    const house: HouseStatus = { screens: [monitors], counts: { total: 1, working: 0, attention: 1, setup: 0 }, ha: { configured: true, connected: true }, gone_devices: [] } as HouseStatus;
    render(
      <HouseStatusContext.Provider value={{ status: house, refresh: () => undefined }}>
        <ScreenStatusCell source="panel" id="hall" />
      </HouseStatusContext.Provider>,
    );
    expect(find.getByText('Braucht Aufmerksamkeit')).toBeTruthy();
    expect(document.body.textContent).toContain('keine Antwort mehr auf Helligkeitsbefehle');
    expect(document.body.textContent).not.toMatch(/Needs attention|stopped answering/);
  });
});
