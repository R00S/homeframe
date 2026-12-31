/**
 * Alerts — what the panels are allowed to worry about, against a stubbed API.
 *
 * The behaviors worth pinning are the ones the screen exists to guarantee:
 * the live list says what a wall is showing right now, with how long; the
 * rules table shows each rule's on/off state; the enable checkbox is
 * optimistic and rolls back if the save fails, so it never lies about what the
 * panels are doing; a preset is a one-click create of the *right shape*; the
 * editor refuses the one thing the server refuses (no states); and delete
 * asks first.
 *
 * The api is partially mocked so the real `ApiError` survives — the rollback
 * path checks `error instanceof ApiError`, and a mocked class would make that
 * branch dead.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AlertRule, LiveAlert } from '../api';

const { listAlerts, liveAlerts, saveAlert, deleteAlert, searchEntities, listAreas, listDomains, listPanels, einkDisplays } =
  vi.hoisted(() => ({
    listPanels: vi.fn(),
    einkDisplays: vi.fn(),
    listAlerts: vi.fn(),
    liveAlerts: vi.fn(),
    saveAlert: vi.fn(),
    deleteAlert: vi.fn(),
    searchEntities: vi.fn(),
    listAreas: vi.fn(),
    listDomains: vi.fn(),
  }));

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    api: { ...real.api, listAlerts, liveAlerts, saveAlert, deleteAlert, searchEntities, listAreas, listDomains, listPanels, einkDisplays },
  };
});

// Imported after the mock so the component and the picker see the stubbed api.
import { ApiError } from '../api';
import { _resetEntityCache } from './EntityPicker';
import { Alerts } from './Alerts';
import { choose } from './menu.testutil';

const doorUnlocked: AlertRule = {
  id: 'doors_unlocked',
  name: 'Door unlocked',
  enabled: true,
  severity: 'warning',
  entity_ids: [],
  domain: 'lock',
  device_classes: [],
  exclude: ['car'],
  states: ['unlocked'],
  delay_seconds: 300,
  text: '{name} is unlocked',
};

const smoke: AlertRule = {
  id: 'safety',
  name: 'Smoke, gas or water',
  enabled: false,
  severity: 'critical',
  entity_ids: ['binary_sensor.freezer_door'],
  domain: 'binary_sensor',
  device_classes: ['smoke', 'gas', 'moisture'],
  exclude: [],
  states: ['on'],
  delay_seconds: 0,
  text: '{name}',
};

const frontDoor: LiveAlert = {
  rule_id: 'doors_unlocked',
  entity_id: 'lock.front_door',
  text: 'Front door is unlocked',
  severity: 'warning',
  seconds: 720,
};

function seed(rules: AlertRule[] = [doorUnlocked, smoke], live: LiveAlert[] = []) {
  listAlerts.mockResolvedValue({ alerts: rules });
  liveAlerts.mockResolvedValue({ alerts: live });
}

beforeEach(() => {
  vi.clearAllMocks();
  _resetEntityCache();
  searchEntities.mockResolvedValue({ total: 0, entities: [] });
  listAreas.mockResolvedValue({ areas: [] });
  listDomains.mockResolvedValue({ domains: [] });
  listPanels.mockResolvedValue({ panels: [
    { id: 'kitchen', name: 'Kitchen' }, { id: 'bedroom', name: 'Bedroom' }, { id: 'office', name: 'Office' },
  ] });
  einkDisplays.mockResolvedValue({ displays: [{ id: 'hall-eink', name: 'Hall e-ink' }] });
  saveAlert.mockResolvedValue(doorUnlocked);
  deleteAlert.mockResolvedValue({ deleted: 'doors_unlocked' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('live now', () => {
  it('heads its list as the alerts it is, not "Rules" beside the Rules tab', async () => {
    seed([doorUnlocked]);
    render(<Alerts />);
    await screen.findByText('Door unlocked');
    expect(screen.getByRole('heading', { name: 'Your alerts' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Rules' })).toBeNull();
  });

  it('says nothing is wrong when nothing is', async () => {
    seed([doorUnlocked], []);
    render(<Alerts />);
    expect(await screen.findByText('Nothing is wrong.')).toBeTruthy();
  });

  it('lists what a wall is showing, with its severity, entity and how long', async () => {
    seed([doorUnlocked], [frontDoor]);
    render(<Alerts />);
    const list = await screen.findByTestId('live-alerts');
    expect(within(list).getByText('Front door is unlocked')).toBeTruthy();
    expect(within(list).getByText('Front door')).toBeTruthy();
    expect(within(list).getByText('Warning')).toBeTruthy();
    // Minutes, because nobody thinks about a door in seconds.
    expect(within(list).getByText('for 12 min')).toBeTruthy();
  });
});

describe('the rule table', () => {
  it('renders each rule with its on/off state, what it watches and its delay', async () => {
    seed();
    render(<Alerts />);

    expect(await screen.findByText('Door unlocked')).toBeTruthy();
    // By role, not text: the preset row offers the same name as a button.
    expect(screen.getByRole('cell', { name: 'Smoke, gas or water' })).toBeTruthy();

    const on = screen.getByLabelText('Door unlocked enabled') as HTMLInputElement;
    const off = screen.getByLabelText('Smoke, gas or water enabled') as HTMLInputElement;
    expect(on.checked).toBe(true);
    expect(off.checked).toBe(false);

    // The delay is read back in minutes; zero is said as "at once", because
    // right for a smoke alarm and wrong for a door is invisible otherwise.
    expect(screen.getByText('after 5 min')).toBeTruthy();
    expect(screen.getByText('at once')).toBeTruthy();
    // The explicit list is a count beside the kind, not an id dump.
    expect(screen.getByText('1 entity')).toBeTruthy();
  });
});

describe('the enable checkbox', () => {
  it('flips optimistically and rolls back when the save fails', async () => {
    seed([doorUnlocked]);
    saveAlert.mockRejectedValueOnce(new ApiError('store unwritable', 500));
    render(<Alerts />);

    const box = (await screen.findByLabelText('Door unlocked enabled')) as HTMLInputElement;
    expect(box.checked).toBe(true);

    fireEvent.click(box);

    // The save was attempted with the flipped value, against the rule's id…
    await waitFor(() => expect(saveAlert).toHaveBeenCalled());
    expect(saveAlert.mock.calls[0]?.[0]).toBe('doors_unlocked');
    expect((saveAlert.mock.calls[0]?.[1] as AlertRule).enabled).toBe(false);

    // …and because it failed, the checkbox returns to on rather than lying.
    await waitFor(() =>
      expect((screen.getByLabelText('Door unlocked enabled') as HTMLInputElement).checked).toBe(true),
    );
    expect(screen.getByRole('alert').textContent).toBe('store unwritable');
  });
});

describe('the editor', () => {
  it('opens under the row with the delay in minutes, and refuses a rule with no states', async () => {
    seed([doorUnlocked]);
    render(<Alerts />);
    await screen.findByText('Door unlocked');

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    // Minutes, because nobody thinks about a door in seconds.
    const delay = screen.getByLabelText(/Only after/) as HTMLInputElement;
    expect(delay.value).toBe('5');
    expect(screen.getByText('minutes')).toBeTruthy();

    const states = screen.getByLabelText(/Alert when the state is/) as HTMLInputElement;
    expect(states.value).toBe('unlocked');
    fireEvent.change(states, { target: { value: '' } });

    // The one rule the server refuses. Saying so here beats a 422.
    expect(screen.getByText('Needs at least one state to watch for')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(states, { target: { value: 'unlocked, jammed' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saveAlert).toHaveBeenCalled());
    expect((saveAlert.mock.calls[0]?.[1] as AlertRule).states).toEqual(['unlocked', 'jammed']);
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('opens Add where you are looking, with its first question focused (#356)', async () => {
    seed([doorUnlocked]);
    const into = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<Alerts />);
    await screen.findByText('Door unlocked');
    fireEvent.click(screen.getByRole('button', { name: 'Add an alert' }));
    const form = document.querySelector<HTMLElement>('[data-alert-editor]')!;
    expect(into.mock.contexts).toContain(form);
    expect(document.activeElement).toBe(within(form).getByLabelText('What to watch'));
  });

  it('makes "garage open after 10 PM, kitchen and bedroom only" with nothing typed (#390)', async () => {
    seed([doorUnlocked]);
    render(<Alerts />);
    await screen.findByText('Door unlocked');
    fireEvent.click(screen.getByRole('button', { name: 'Add an alert' }));
    const form = document.querySelector<HTMLElement>('[data-alert-editor]')!;
    const typed = vi.fn();
    // Nothing typed: no text field changes, only picks and ticks.
    form.addEventListener('change', (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox') typed();
    }, true);

    fireEvent.change(within(form).getByLabelText('What to watch'), { target: { value: 'garage' } });
    // The kind says its states in words, two of them ticked already.
    expect((within(form).getByLabelText('Open') as HTMLInputElement).checked).toBe(true);
    expect((within(form).getByLabelText('Opening') as HTMLInputElement).checked).toBe(true);
    expect((within(form).getByLabelText('Name') as HTMLInputElement).value).toBe('A garage left open');

    fireEvent.change(within(form).getByLabelText('When it shows'), { target: { value: 'some' } });
    expect((within(form).getByLabelText('Shows from') as HTMLSelectElement).value).toBe('22:00');
    fireEvent.change(within(form).getByLabelText('Where it shows'), { target: { value: 'some' } });
    fireEvent.click(await within(form).findByLabelText('Kitchen'));
    fireEvent.click(within(form).getByLabelText('Bedroom'));
    expect(within(form).getByLabelText('Hall e-ink')).toBeTruthy();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saveAlert).toHaveBeenCalled());
    const [id, saved] = saveAlert.mock.calls[0] as [string, AlertRule];
    expect(id).toBe('a_garage_left_open');
    expect(saved).toMatchObject({
      name: 'A garage left open', domain: 'cover', device_classes: ['garage'], states: ['open', 'opening'],
      delay_seconds: 600, quiet_start: '06:00', quiet_end: '22:00', screens: ['kitchen', 'bedroom'],
      text: '{name} has been open a while',
    });
    expect(typed).not.toHaveBeenCalled();
  });

  it('keeps the code words under Advanced, open for a rule the words cannot say', async () => {
    const odd: AlertRule = { ...doorUnlocked, id: 'odd', name: 'Odd', domain: 'climate', states: ['heat'] };
    seed([odd]);
    render(<Alerts />);
    await screen.findByText('Odd');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect((screen.getByLabelText('What to watch') as HTMLSelectElement).value).toBe('other');
    expect((document.querySelector('[data-alert-advanced]') as HTMLDetailsElement).open).toBe(true);
    expect((screen.getByLabelText(/Watch this kind/) as HTMLInputElement).value).toBe('climate');
  });

  it('reads its hours and screens from the list', async () => {
    seed([{ ...doorUnlocked, quiet_start: '06:00', quiet_end: '22:00', screens: ['kitchen', 'bedroom'] }]);
    render(<Alerts />);
    const row = (await screen.findByText('Door unlocked')).closest('tr')!;
    const line = row.querySelector('[data-alert-where-line]')!;
    expect(line.textContent).toMatch(/^10:00\sPM–6:00\sAM · 2 screens$/);
  });

  it('round-trips notify and where it goes', async () => {
    // Two panels sat dark for a week with the chip on every wall; the same
    // rule can now reach a phone, and the box that says so must save.
    seed([doorUnlocked]);
    render(<Alerts />);
    await screen.findByText('Door unlocked');
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    expect(screen.queryByLabelText(/Notify through/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Also notify in Home Assistant'));
    const through = screen.getByLabelText(/Notify through/) as HTMLInputElement;
    expect(through.value).toBe('persistent_notification');
    fireEvent.change(through, { target: { value: 'notify.mobile_app_phone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(saveAlert).toHaveBeenCalled());
    const saved = saveAlert.mock.calls[0]?.[1] as AlertRule;
    expect(saved.notify).toBe(true);
    expect(saved.notify_service).toBe('notify.mobile_app_phone');
  });

  it('deletes only after the confirm', async () => {
    seed([doorUnlocked]);
    const confirm = vi.spyOn(window, 'confirm');
    render(<Alerts />);
    await screen.findByText('Door unlocked');

    // Delete is under More…, apart from Edit (#332).
    const row = screen.getByText('Door unlocked').closest('tr') as HTMLElement;
    expect(within(row).queryByRole('button', { name: 'Delete' })).toBeNull();
    confirm.mockReturnValueOnce(false);
    choose(row, 'Delete');
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(deleteAlert).not.toHaveBeenCalled();

    confirm.mockReturnValueOnce(true);
    choose(row, 'Delete');
    await waitFor(() => expect(deleteAlert).toHaveBeenCalledWith('doors_unlocked'));
  });
});

describe('the presets', () => {
  it('one-click creates the right shape for a lock left unlocked', async () => {
    seed([]);
    render(<Alerts />);
    await screen.findByText(/No alert rules yet/);

    fireEvent.click(screen.getByRole('button', { name: 'A lock left unlocked' }));

    await waitFor(() => expect(saveAlert).toHaveBeenCalled());
    const [id, created] = saveAlert.mock.calls[0] as [string, AlertRule];
    expect(id).toBe('a_lock_left_unlocked');
    expect(created.domain).toBe('lock');
    expect(created.states).toEqual(['unlocked']);
    // The delay is the feature: a lock that is unlocked is somebody coming in.
    expect(created.delay_seconds).toBe(300);
    expect(created.severity).toBe('warning');
    expect(created.enabled).toBe(true);
  });
});

describe('while it loads, and what a rule says (#332)', () => {
  it('claims neither "no rules" nor "nothing is wrong" before the server has answered', async () => {
    listAlerts.mockReturnValue(new Promise(() => undefined));
    liveAlerts.mockReturnValue(new Promise(() => undefined));
    render(<Alerts />);
    expect(screen.getByText('Loading the alert rules…')).toBeTruthy();
    expect(screen.getByText('Checking what the walls show…')).toBeTruthy();
    expect(screen.queryByText(/No alert rules yet/)).toBeNull();
    expect(screen.queryByText('Nothing is wrong.')).toBeNull();
  });

  it('says a rule’s words with a name where {name} goes, never the raw placeholder', async () => {
    seed([doorUnlocked], []);
    render(<Alerts />);
    const row = (await screen.findByText('Door unlocked')).closest('tr')!;
    expect(within(row).queryByText(/\{name\}/)).toBeNull();
    expect(row.textContent).toContain('Its name is unlocked');
  });
});

describe('in German and Arabic (#332)', () => {
  it('says the live list, the table and a preset in the admin’s language, the wall sentence too', async () => {
    const { registerCatalog, setLocale } = await import('../../src/core/i18n.js');
    const { translatedAdmin } = await import('../../src/i18n/translated-admin');
    registerCatalog('de', translatedAdmin('de'));
    registerCatalog('ar', translatedAdmin('ar'));
    try {
      await setLocale('de');
      seed(undefined, [frontDoor]);
      const view = render(<Alerts />);
      const list = await screen.findByTestId('live-alerts');
      expect(within(list).getByText('Warnung')).toBeTruthy();
      expect(within(list).getByText('seit 12 Min.')).toBeTruthy();
      expect(await screen.findByText('nach 5 Min.')).toBeTruthy();
      expect(screen.getByText('sofort')).toBeTruthy();
      expect(screen.getByText('1 Entität')).toBeTruthy();
      expect(screen.getByRole('columnheader', { name: 'Schweregrad' })).toBeTruthy();
      expect(screen.getByLabelText('Door unlocked aktiviert')).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Live now|Start from a shape|at once|after 5 min|Severity/);
      view.unmount();

      await setLocale('ar');
      seed([]);
      render(<Alerts />);
      fireEvent.click(await screen.findByRole('button', { name: 'قفل تُرك مفتوحًا' }));
      await waitFor(() => expect(saveAlert).toHaveBeenCalled());
      const [id, created] = saveAlert.mock.calls.at(-1) as [string, AlertRule];
      // The shape's id is the same in every language; its name and its wall sentence are Arabic.
      expect(id).toBe('a_lock_left_unlocked');
      expect(created.name).toBe('قفل تُرك مفتوحًا');
      expect(created.text).toBe('{name} غير مقفل');
    } finally {
      await setLocale('en-US');
    }
  });
});
