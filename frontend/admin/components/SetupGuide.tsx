/**
 * The guided setup: from "I just ran docker compose up" to a house that works.
 *
 * It owns no forms of its own where one already exists. Each connection step
 * is the Connections page's own section (test before save, secrets in and
 * never back out), Pictures is the Pictures page, and the invite is the
 * Accounts page's dialog — so what somebody learns here is what they will
 * find again later, and a fix to one is a fix to both.
 *
 * Four rules the flow keeps:
 *
 *   - **It resumes.** Where you are and what you did or skipped live on the
 *     server (`/api/setup/progress`), so a reload, a crash or another browser
 *     opens on the same step.
 *   - **Every step can be revisited.** The step list is buttons, not a record
 *     of the past; "Start setup over" clears the place and the marks, never a
 *     saved connection.
 *   - **Home Assistant is the one gate.** Next stays off until a connection
 *     has been tested and saved, because every other step reads from it.
 *     Everything after is optional, and a failed test never takes Skip away.
 *     As a Home Assistant add-on it is already connected: the server marks
 *     the step done and Start passes over it (it stays in the step list).
 *   - **Errors are sentences.** What reaches the reader is what to do next,
 *     not the exception text behind it.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  api,
  ApiError,
  type AccountInfo,
  type AreaChoice,
  type PanelInfo,
  type PersonInfo,
  type SetupProgress,
  type SetupStepId,
  type SetupStepState,
} from '../api';
import { freeId } from '../lib/ids';
import { tvHub } from '../tvhub';
import { SETUP_GROUPS, SETUP_STEPS, asked, setupStep, type SetupStep } from '../lib/setupSteps';
import { t } from '../../src/core/i18n.js';
import { WhatYouHave, type HaveSaver } from './guide/WhatYouHave';
import { forgetGuide, rememberGuide } from './guide/BackToSetup';
import { HaChoice } from './standalone/HaChoice';
import { StandaloneSources } from './standalone/Sources';
import { HomeAssistant, Frigate, Immich, Mealie, MediaServers, Mqtt, MusicAssistant, Overseerr, Plex } from './Connections';
import { Pictures } from './Pictures';
import { Section } from './Shell';
import { InviteDialog, throwawayPassword } from './Users';
import { Button, Check, Chip, ChipButton, Empty, EmptyState, Note, Status, Skeleton } from './ui/ad';
import { confirmDialog } from './ui/confirm';
import { isolate } from '../../src/core/format.js';
import { inline } from '../lib/inline';

type Feedback = { tone: 'ok' | 'error' | 'busy'; message: string } | null;
type Marks = SetupProgress['steps'];

/**
 * Whatever went wrong, as something to do about it. The server's own refusals
 * are written as sentences ("Office tablet is in this room. Move it first.")
 * and pass through; anything that is not one — a 500, a validation dump, a
 * traceback, a network failure — becomes a plain line instead.
 */
export function plainError(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.status === 401) return t('admin.guide.error.signedOut');
    if (cause.status === 403) return t('admin.guide.error.admin');
    if (cause.status >= 500) return t('admin.guide.error.server');
    const message = cause.message ?? '';
    const readable = message.length > 0 && message.length < 240
      && !/Traceback|File "|\n|\[object |^\d{3} /.test(message);
    return readable ? message : t('admin.guide.error.refused');
  }
  return t('admin.guide.error.offline');
}

// --- the steps' bodies -----------------------------------------------------

/** The steps whose form brings its own titled section, named as the step is. */
const OWN_TITLE = new Set<string>(['ha', 'connections', 'pictures']);

function Welcome() {
  return (
    <div className="grid gap-sm">
      <p className="m-0">{t('admin.guide.welcome.intro')}</p>
      <ol className="m-0 grid gap-2xs ps-lg">
        <li><strong>{t('admin.guide.welcome.haTitle')}</strong> — {t('admin.guide.welcome.ha')}</li>
        <li><strong>{t('admin.guide.welcome.roomsTitle')}</strong> — {t('admin.guide.welcome.rooms')}</li>
        <li><strong>{t('admin.guide.welcome.extrasTitle')}</strong> — {t('admin.guide.welcome.extras')}</li>
        <li><strong>{t('admin.guide.welcome.last')}</strong></li>
      </ol>
      <p className="hda-dim hda-small m-0">{t('admin.guide.welcome.optional')}</p>
    </div>
  );
}

function HaStep({ onReady, viaAddon }: { onReady: () => void; viaAddon: boolean }) {
  // Signing in is the way in (§15.1): the guide says so first, and a token is
  // the fallback, its steps inside the token option where they are needed.
  const tokenHelp = (
    <details className="text-sm">
      <summary className="cursor-pointer">{t('admin.guide.ha.how')}</summary>
      <ol className="m-0 mt-2xs grid gap-2xs ps-lg">
        <li>{t('admin.guide.ha.how1')}</li>
        <li>{inline('admin.guide.ha.how2', { security: <strong>{t('admin.guide.ha.security')}</strong> })}</li>
        <li>{inline('admin.guide.ha.how3', {
          tokens: <strong>{t('admin.guide.ha.tokens')}</strong>, create: <strong>{t('admin.guide.ha.create')}</strong>,
        })}</li>
        <li>{t('admin.guide.ha.how4')}</li>
      </ol>
    </details>
  );
  return (
    <div className="grid gap-md">
      {viaAddon ? null : (
        <p className="m-0">{inline('admin.guide.ha.signIn', {
          find: <strong>{t('admin.guide.ha.find')}</strong>,
          signIn: <strong>{t('admin.homeAssistant.signIn')}</strong>,
        })}</p>
      )}
      <HomeAssistant onSaved={onReady} back="guide" tokenHelp={tokenHelp} />
    </div>
  );
}

/** HA's areas, ticked to be rooms. Each tick saves on its own: nothing is lost by pressing Next. */
function RoomsStep() {
  const [areas, setAreas] = useState<AreaChoice[] | null>(null);
  const [status, setStatus] = useState<Feedback>(null);

  useEffect(() => {
    api.getRoomImport()
      .then((body) => setAreas(body.areas))
      .catch((cause) => {
        setAreas([]);
        setStatus({ tone: 'error', message: plainError(cause) });
      });
  }, []);

  const toggle = async (id: string, on: boolean) => {
    if (!areas) return;
    const before = areas;
    const wanted = areas.filter((area) => (area.id === id ? on : area.is_room)).map((area) => area.id);
    setAreas(areas.map((area) => (area.id === id ? { ...area, is_room: on, skipped: !on } : area)));
    setStatus({ tone: 'busy', message: t('admin.guide.saving') });
    try {
      const result = await api.saveRoomImport(wanted);
      setAreas(result.areas);
      const kept = result.kept.map((entry) => t('admin.guide.rooms.kept', {
        name: isolate(entry.name), screens: entry.screens.map(isolate).join(', '), count: entry.screens.length,
      }));
      setStatus({ tone: kept.length ? 'error' : 'ok', message: kept.length ? kept.join(' ') : t('admin.guide.saved') });
    } catch (cause) {
      setAreas(before);
      setStatus({ tone: 'error', message: plainError(cause) });
    }
  };

  return (
    <div className="grid gap-sm">
      <p className="m-0">{t('admin.guide.rooms.intro')}</p>
      {areas === null && <Skeleton label={t('admin.guide.rooms.loading')} />}
      {areas !== null && areas.length === 0 && !status && (
        <EmptyState
          title={t('admin.guide.rooms.none.title')}
          action={<a className="hda-btn hda-btn--sm" href="https://www.home-assistant.io/docs/organizing/areas/" target="_blank" rel="noreferrer">{t('admin.guide.rooms.none.action')}</a>}
        >
          {t('admin.guide.rooms.none.why')}
        </EmptyState>
      )}
      {areas !== null && areas.length > 0 && (
        <fieldset className="m-0 grid gap-2xs border-0 p-0">
          <legend className="hda-sr-only">{t('admin.guide.rooms.legend')}</legend>
          {areas.map((area) => (
            <Check
              key={area.id}
              label={area.name}
              checked={area.is_room}
              onChange={(event) => void toggle(area.id, event.target.checked)}
            />
          ))}
        </fieldset>
      )}
      <Status status={status} />
    </div>
  );
}

/** Each HA person: who they are here, and whether they can sign in. */
function PeopleStep() {
  const [people, setPeople] = useState<PersonInfo[] | null>(null);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [status, setStatus] = useState<Feedback>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [invite, setInvite] = useState<{ account: AccountInfo; url: string; expires_at: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [household, users, self] = await Promise.all([api.listPeople(), api.listUsers(), api.me()]);
      setPeople(household.people.filter((person) => person.in_ha));
      setAccounts(users.users);
      setMe(self.user.id);
    } catch (cause) {
      setPeople((current) => current ?? []);
      setStatus({ tone: 'error', message: plainError(cause) });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const mine = accounts.find((account) => account.id === me);
  const accountFor = (person: PersonInfo) =>
    accounts.find((account) => account.person_entity_id === person.entity_id);

  const thisIsMe = async (person: PersonInfo) => {
    if (!me) return;
    setBusy(person.entity_id);
    try {
      await api.updateUser(me, { person_entity_id: person.entity_id });
      setStatus({ tone: 'ok', message: t('admin.guide.people.youAre', { name: isolate(person.name) }) });
      await load();
    } catch (cause) {
      setStatus({ tone: 'error', message: plainError(cause) });
    } finally {
      setBusy(null);
    }
  };

  const giveSignIn = async (person: PersonInfo) => {
    setBusy(person.entity_id);
    setStatus({ tone: 'busy', message: t('admin.guide.people.making', { name: isolate(person.name) }) });
    try {
      const id = freeId(person.name, accounts.map((account) => account.id), 'person').replace(/^[^a-z0-9]+/, '');
      const { user } = await api.createViewer({
        id,
        name: person.name,
        // Never shown and never kept: the invite replaces it with one they choose.
        password: throwawayPassword(),
        person_entity_id: person.entity_id,
      });
      const minted = await api.mintInvite(user.id);
      setInvite({ account: user, url: minted.url, expires_at: minted.expires_at });
      setStatus({ tone: 'ok', message: t('admin.guide.people.made', { name: isolate(person.name) }) });
      await load();
    } catch (cause) {
      setStatus({ tone: 'error', message: plainError(cause) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-sm">
      <p className="m-0">{t('admin.guide.people.intro')}</p>
      {people === null && <Skeleton label={t('admin.guide.people.loading')} />}
      {people !== null && people.length === 0 && (
        <EmptyState
          title={t('admin.guide.people.none.title')}
          action={<a className="hda-btn hda-btn--sm" href="https://www.home-assistant.io/integrations/person/" target="_blank" rel="noreferrer">{t('admin.guide.people.none.action')}</a>}
        >
          {t('admin.guide.people.none.why')}
        </EmptyState>
      )}
      {people !== null && people.length > 0 && (
        <ul className="m-0 grid list-none gap-0 p-0">
          {people.map((person) => {
            const account = accountFor(person);
            return (
              <li key={person.entity_id} className="flex flex-wrap items-center gap-sm border-b border-rule py-xs last:border-b-0">
                <span className="min-w-0 flex-[1_1_10rem] font-semibold" dir="auto">{person.name}</span>
                {account ? (
                  <Chip tone="ok">{account.id === me ? t('admin.guide.people.you') : t('admin.guide.people.signsInAs', { id: account.id })}</Chip>
                ) : (
                  <span className="flex flex-wrap gap-xs">
                    {mine && !mine.person_entity_id ? (
                      <Button size="sm" disabled={busy !== null} onClick={() => void thisIsMe(person)}>{t('admin.guide.people.me')}</Button>
                    ) : null}
                    <Button
                      size="sm"
                      disabled={busy !== null}
                      state={busy === person.entity_id ? 'loading' : 'idle'}
                      onClick={() => void giveSignIn(person)}
                    >
                      {inline('admin.guide.people.give', { name: <bdi>{person.name}</bdi> })}
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Status status={status} />
      {invite && (
        <InviteDialog
          account={invite.account}
          url={invite.url}
          expiresAt={invite.expires_at}
          onClose={() => setInvite(null)}
        />
      )}
    </div>
  );
}

/** One optional connection: what it adds, then the Connections page's own section. */
function ConnectionStep({ step }: { step: SetupStep }) {
  const form = (() => {
    switch (step.id) {
      case 'frigate': return <Frigate />;
      case 'immich': return <Immich />;
      case 'media': return <><Plex /><Overseerr /></>;
      case 'media_server': return <><MediaServers /><Overseerr /></>;
      case 'music': return <MusicAssistant />;
      case 'mqtt': return <Mqtt />;
      case 'mealie': return <Mealie />;
      default: return null;
    }
  })();
  return (
    <div className="grid gap-sm">
      <p className="m-0">{step.adds} {t('admin.guide.connections.optional', { name: step.label })}</p>
      {form}
    </div>
  );
}

function PicturesStep() {
  return (
    <div className="grid gap-sm">
      <p className="m-0">{t('admin.guide.pictures.intro')}</p>
      <Pictures />
    </div>
  );
}

/**
 * Whether a screen has ever reached the server: a Pi's or a tablet's agent
 * (`last_seen`, `agent_last_seen`), or the board's page in a browser, which is
 * all a screen added by code in a browser ever sends (`browser_last_seen`).
 */
export function screenHasConnected(panel: Pick<PanelInfo, 'online' | 'last_seen' | 'agent_last_seen' | 'browser_last_seen'>): boolean {
  return Boolean(panel.online || panel.last_seen || panel.agent_last_seen || panel.browser_last_seen);
}

/**
 * The first screen the house has that has connected, by name: a wall or a
 * tablet that has reached the server, or a TV whose app is up. Asked again
 * every few seconds while the step is open, so the step finishes on its own
 * once the screen added in another tab (or on the TV) comes up.
 */
function useConnectedScreen(active: boolean): string | null | undefined {
  const [found, setFound] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const look = async () => {
      const [panels, tvs] = await Promise.all([
        Promise.resolve().then(api.listPanels).then((r) => r.panels).catch(() => []),
        Promise.resolve().then(tvHub.listTvs).catch(() => []),
      ]);
      const panel = panels.find(screenHasConnected);
      const tv = tvs.find((entry) => entry.online);
      if (live) setFound(panel?.name ?? tv?.name ?? null);
    };
    void look();
    const timer = window.setInterval(() => void look(), 5000);
    return () => { live = false; window.clearInterval(timer); };
  }, [active]);
  return found;
}

function ScreenStep({ connected, standalone }: { connected: string | null | undefined; standalone: boolean }) {
  const card = 'hda-surface grid gap-2xs text-ink no-underline hover:text-accent-text focus-visible:[box-shadow:var(--ring-offset)] focus-visible:outline-none';
  return (
    <div className="grid gap-sm">
      <Note>{t(standalone ? 'admin.guide.screen.boards.solo' : 'admin.guide.screen.boards')}</Note>
      <p className="m-0">{t('admin.guide.screen.introBack')}</p>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-sm p-0">
        <li>
          <a className={card} href="#/screens/add/pi" onClick={rememberGuide}>
            <strong>{t('admin.guide.screen.pi')}</strong>
            <span className="text-sm text-ink-2">{t('admin.guide.screen.piHint')}</span>
          </a>
        </li>
        <li>
          <a className={card} href="#/screens/add/code" onClick={rememberGuide}>
            <strong>{t('admin.guide.screen.code')}</strong>
            <span className="text-sm text-ink-2">{t('admin.guide.screen.codeHint')}</span>
          </a>
        </li>
        <li>
          <a className={card} href="#/screens/add" onClick={rememberGuide}>
            <strong>{t('admin.guide.screen.tablet')}</strong>
            <span className="text-sm text-ink-2">{t('admin.guide.screen.tabletHint')}</span>
          </a>
        </li>
        <li>
          <a className={card} href="#/screens/add" onClick={rememberGuide}>
            <strong>{t('admin.guide.screen.tv')}</strong>
            <span className="text-sm text-ink-2">{t('admin.guide.screen.tvHint')}</span>
          </a>
        </li>
      </ul>
      {connected === undefined ? null : connected ? (
        <Status status={{ tone: 'ok', message: t('admin.guide.screen.connected', { name: isolate(connected) }) }} />
      ) : (
        <p className="hda-dim hda-small m-0" role="status">{t('admin.guide.screen.waiting')}</p>
      )}
    </div>
  );
}

type Outcome = 'connected' | 'done' | 'skipped' | 'todo';

/**
 * The summary: what is connected, from each connection's own record — never
 * from the marks, which only say what was chosen — and what was skipped,
 * each with where to set it up later.
 */
function DoneStep({ marks, have, standalone }: { marks: Marks; have: Set<string> | null; standalone: boolean }) {
  const [live, setLive] = useState<Partial<Record<SetupStepId, boolean>> | null>(null);

  useEffect(() => {
    const ask = <T,>(call: () => Promise<T>, ok: (value: T) => boolean) =>
      Promise.resolve().then(call).then(ok).catch(() => false);
    Promise.all([
      ask(api.haStatus, (s) => s.connected),
      ask(api.listRooms, (r) => r.rooms.length > 0),
      ask(api.getFrigate, (s) => s.configured),
      ask(api.getImmich, (s) => s.configured),
      ask(api.getOverseerr, (s) => s.configured),
      ask(api.getMusic, (s) => s.configured),
      ask(api.getMqtt, (s) => s.configured),
      ask(api.getMealie, (s) => s.configured),
      ask(api.listPanels, (s) => s.panels.some(screenHasConnected)),
      ask(tvHub.listTvs, (tvs) => tvs.length > 0),
      ask(api.getMediaServers, (s) => s.servers.some((server) => server.configured)),
      // Pictures: an album of the household's own, not the sample pictures.
      ask(tvHub.listAlbums, (albums) => albums.some((album) => album.kind !== 'bundled' && (album.kind !== 'upload' || album.count > 0))),
      // People: anybody given a sign-in, or the first account said who it is.
      ask(api.listUsers, (s) => s.users.length > 1 || s.users.some((user) => Boolean(user.person_entity_id))),
    ]).then(([ha, rooms, frigate, immich, media, music, mqtt, mealie, panels, tvs, mediaServer, pictures, people]) =>
      setLive({ ha, rooms, frigate, immich, media, music, mqtt, mealie, media_server: mediaServer, screen: panels || tvs, pictures, people }));
  }, []);

  const outcome = (step: SetupStep): Outcome => {
    if (live?.[step.id]) return step.group === 'connections' || step.id === 'ha' ? 'connected' : 'done';
    const mark = marks[step.id]?.state;
    if (mark === 'skipped') return 'skipped';
    // Next pressed on Pictures or People with nothing entered: passed over,
    // so it says Skipped, not Done.
    if (mark === 'done' && (step.id === 'pictures' || step.id === 'people')) return 'skipped';
    // A connection marked done but not configured was passed over, not done; so
    // is First screen in a house with no screen yet.
    if (mark === 'done' && step.group !== 'connections' && step.id !== 'ha' && step.id !== 'screen') return 'done';
    return 'todo';
  };
  const words: Record<Outcome, string> = {
    connected: t('admin.guide.done.connected'), done: t('admin.guide.done.done'),
    skipped: t('admin.guide.done.skipped'), todo: t('admin.guide.done.todo'),
  };
  const tone: Record<Outcome, 'live' | 'ok' | 'idle'> = { connected: 'live', done: 'ok', skipped: 'idle', todo: 'idle' };
  const rows = SETUP_STEPS.filter((step) => !['welcome', 'done'].includes(step.id) && asked(step, have, standalone));

  return (
    <div className="grid gap-sm">
      <p className="m-0">{t('admin.guide.done.intro')}</p>
      {live === null ? <Empty nothingToDo>{t('admin.guide.done.checking')}</Empty> : (
        <ul className="m-0 grid list-none gap-0 p-0" aria-label={t('admin.guide.done.summary')}>
          {rows.map((step) => {
            const result = outcome(step);
            return (
              <li key={step.id} className="flex flex-wrap items-center gap-sm border-b border-rule py-xs last:border-b-0">
                <span className="min-w-0 flex-[1_1_10rem]">{step.label}</span>
                <Chip tone={tone[result]}>{words[result]}</Chip>
                {result === 'skipped' || result === 'todo' ? (
                  <a className="text-sm" href={step.later}>{t(step.id === 'screen' ? 'admin.guide.screen.add' : 'admin.guide.later')}</a>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// --- the guide -------------------------------------------------------------

export function SetupGuide() {
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [step, setStep] = useState<SetupStepId>('welcome');
  const [marks, setMarks] = useState<Marks>({});
  const [haReady, setHaReady] = useState(false);
  const [haViaAddon, setHaViaAddon] = useState(false);
  const [status, setStatus] = useState<Feedback>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  /** The "What do you have?" answers: which connection steps are asked (null: all). */
  const [have, setHave] = useState<Set<string> | null>(null);
  const saver: HaveSaver = useRef(null);
  /** "Do you use Home Assistant?" answered No (docs/STANDALONE.md): its steps are passed over. */
  const [standalone, setStandalone] = useState(false);
  // Home Assistant already set up (if not answering yet): the question is not asked.
  const [haConfigured, setHaConfigured] = useState(false);
  // First screen finishes once a screen has connected, not when a card was pressed.
  const firstScreen = useConnectedScreen(step === 'screen');

  // Back in the guide: the pages it sent somebody to stop offering the way back.
  useEffect(() => { forgetGuide(); }, []);

  useEffect(() => {
    api.getSetupProgress()
      .then((saved) => {
        setProgress(saved);
        setStep(saved.current_step);
        setMarks(saved.steps);
        // Opened as asked on arrival (#296): once is enough, any save clears it.
        if (saved.open_on_arrival) api.saveSetupProgress({ current_step: saved.current_step }).catch(() => undefined);
      })
      .catch((cause) => {
        // Still usable: the guide starts at Welcome and says why it did not resume.
        setProgress({ current_step: 'welcome', steps: {}, started_at: null, updated_at: null, finished_at: null });
        setLoadError(plainError(cause));
      });
    Promise.resolve().then(api.haStatus).then((ha) => setHaReady(ha.connected)).catch(() => undefined);
    Promise.resolve().then(api.getHave)
      .then((list) => { if (list?.saved) setHave(new Set(list.steps)); })
      .catch(() => undefined);
    Promise.resolve().then(api.getHaConnection).then((ha) => setHaViaAddon(ha.via === 'addon')).catch(() => undefined);
    Promise.resolve().then(api.standalone)
      .then((state) => {
        setStandalone(state?.effective_mode === 'standalone');
        setHaConfigured(Boolean(state?.ha_configured));
      })
      .catch(() => undefined);
  }, []);

  // Focus the step's heading when the step changes (not on first paint), so a
  // keyboard or screen-reader user lands on the new step rather than on a
  // button that has gone.
  useEffect(() => {
    if (!moved.current) return;
    heading.current?.focus();
  }, [step]);

  /** Move to a step, marking the one being left; saved, but never waited on. */
  const go = (target: SetupStepId, mark?: SetupStepState) => {
    moved.current = true;
    const leaving = step;
    setStep(target);
    if (mark) setMarks((current) => ({ ...current, [leaving]: { state: mark, at: new Date().toISOString() } }));
    api.saveSetupProgress({
      current_step: target,
      ...(mark ? { steps: { [leaving]: mark } } : {}),
      ...(target === 'done' ? { finished: true } : {}),
    })
      .then((saved) => {
        setProgress(saved);
        setStatus(null);
      })
      .catch((cause) => setStatus({
        tone: 'error',
        message: t('admin.guide.notSaved', { error: plainError(cause) }),
      }));
  };

  /** Next: on "What do you have?" the answers are saved first, and decide the next step. */
  const advance = async (target: SetupStepId) => {
    if (step !== 'have' || !saver.current) { go(target, 'done'); return; }
    const saved = await saver.current();
    if (saved === null) return;
    const chosen = new Set(saved);
    setHave(chosen);
    const from = SETUP_STEPS.findIndex((entry) => entry.id === 'have');
    const after = SETUP_STEPS.slice(from + 1).find((entry) => asked(entry, chosen, standalone));
    go(after?.id ?? target, 'done');
  };

  const startOver = async () => {
    const sure = await confirmDialog({
      title: t('admin.guide.over.confirm'),
      body: t('admin.guide.over.body'),
      action: t('admin.guide.over.action'),
    });
    if (!sure) return;
    try {
      const saved = await api.resetSetupProgress();
      moved.current = true;
      setProgress(saved);
      setMarks(saved.steps);
      setStep('welcome');
      setStatus({ tone: 'ok', message: t('admin.guide.over.done') });
    } catch (cause) {
      setStatus({ tone: 'error', message: plainError(cause) });
    }
  };

  if (progress === null) return <Skeleton label={t('admin.guide.loading')} />;

  const index = SETUP_STEPS.findIndex((entry) => entry.id === step);
  const current = setupStep(step);
  // Steps the answers to "What do you have?" did not ask for are passed over.
  const shown = (entry: SetupStep) => asked(entry, have, standalone);
  const previous = SETUP_STEPS.slice(0, Math.max(0, index)).reverse().find(shown);
  // Forward passes over Home Assistant when the add-on is already connected.
  const following = SETUP_STEPS.slice(index + 1).find((entry) => shown(entry) && !(entry.id === 'ha' && haViaAddon));
  const next = following;
  const inGroup = SETUP_STEPS.filter((entry) => entry.group === current.group && shown(entry));
  const blocked = step === 'ha' && !haReady && !haViaAddon && !standalone;
  // First screen: Next (to Done) waits for a screen that has connected; Skip does not.
  const waitingForScreen = step === 'screen' && !firstScreen;

  // The step list and its count hold only the steps this house is asked: a
  // group with none (Calendars & weather with Home Assistant, Rooms without)
  // is not a step it "skipped", it is not one of its steps at all.
  const groups = SETUP_GROUPS.filter((group) => group.id === current.group
    || SETUP_STEPS.some((entry) => entry.group === group.id && shown(entry)));
  const groupIndex = groups.findIndex((group) => group.id === current.group);

  const groupState = (group: string): SetupStepState | null => {
    const members = SETUP_STEPS.filter((entry) => entry.group === group && shown(entry));
    if (!members.length) return 'skipped';
    if (members.every((entry) => marks[entry.id]?.state === 'done')) return 'done';
    if (members.every((entry) => marks[entry.id])) return 'skipped';
    return null;
  };

  const body = (() => {
    switch (current.group) {
      case 'welcome': return <Welcome />;
      case 'ha': return (
        <>
          {haViaAddon || haReady || haConfigured ? null : <HaChoice standalone={standalone} onChange={setStandalone} />}
          {standalone ? null : <HaStep onReady={() => setHaReady(true)} viaAddon={haViaAddon} />}
        </>
      );
      case 'rooms': return <RoomsStep />;
      case 'people': return <PeopleStep />;
      case 'have': return <WhatYouHave saver={saver} onSaved={() => undefined} standalone={standalone} />;
      case 'sources': return <StandaloneSources />;
      case 'connections': return <ConnectionStep key={current.id} step={current} />;
      case 'pictures': return <PicturesStep />;
      case 'screen': return <ScreenStep connected={firstScreen} standalone={standalone} />;
      default: return <DoneStep marks={marks} have={have} standalone={standalone} />;
    }
  })();

  return (
    <Section
      id="setup-guide"
      // One title: the page's own "Set up Homeframe" (App.tsx); this is where you are in it.
      title={t('admin.guide.stepOf', { number: groupIndex + 1, total: groups.length })}
      hint={t('admin.guide.savedAsYouGo')}
      actions={<Button size="sm" variant="quiet" onClick={() => void startOver()}>{t('admin.guide.over.button')}</Button>}
    >
      <nav aria-label={t('admin.guide.steps')}>
        <ol className="m-0 flex list-none flex-wrap gap-xs p-0">
          {groups.map((group, at) => {
            const state = groupState(group.id);
            const first = SETUP_STEPS.find((entry) => entry.group === group.id && shown(entry))
              ?? SETUP_STEPS.find((entry) => entry.group === group.id)!;
            return (
              <li key={group.id}>
                <ChipButton
                  tone={state === 'done' ? 'ok' : 'plain'}
                  pressed={group.id === current.group}
                  aria-current={group.id === current.group ? 'step' : undefined}
                  onClick={() => go(first.id)}
                >
                  {at + 1}. {group.label}
                  {state === 'done' ? <span className="hda-sr-only"> {t('admin.guide.stepDone')}</span> : null}
                  {/* Passed over, it is still there to do: "optional", not "skipped". */}
                  {state === 'skipped' ? <span className="text-ink-2 in-aria-pressed:text-inherit"> · {t('admin.guide.stepOptional')}</span> : null}
                </ChipButton>
              </li>
            );
          })}
        </ol>
      </nav>

      {loadError ? <Note tone="alert">{t('admin.guide.loadFailed', { error: loadError })}</Note> : null}

      <div className="grid gap-md">
        <h3 className="hda-h3 focus-visible:outline-none" ref={heading} tabIndex={-1}>
          {/* A step whose form is a titled section of its own (Home Assistant, a
              connection, Pictures) says its name once, in that section (#332):
              this heading stays for the focus and the screen reader. */}
          <span className={OWN_TITLE.has(current.group) ? 'hda-sr-only' : undefined}>{current.label}</span>
          {inGroup.length > 1 ? (
            <span className="hda-dim hda-small font-normal">
              {' '}{t('admin.guide.position', { position: inGroup.indexOf(current) + 1, total: inGroup.length })}
            </span>
          ) : null}
        </h3>
        {body}
      </div>

      {step !== 'done' ? (
        <div className="hda-row flex-wrap gap-sm border-t border-rule pt-md">
          {previous ? <Button onClick={() => go(previous.id)}>{t('admin.guide.back')}</Button> : null}
          {current.optional && next ? (
            <Button variant="quiet" onClick={() => go(next.id, 'skipped')}>{t('admin.guide.skip')}</Button>
          ) : null}
          {step === 'ha' && blocked ? (
            <a className="text-sm" href="#/home">{t('admin.guide.later')}</a>
          ) : null}
          {next ? (
            <Button
              variant="primary"
              className="ms-auto"
              disabled={blocked || waitingForScreen}
              title={blocked ? t('admin.guide.testFirst') : waitingForScreen ? t('admin.guide.screen.nextWaits') : undefined}
              onClick={() => void advance(next.id)}
            >
              {t(step === 'welcome' ? 'admin.guide.start' : 'admin.guide.next')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="hda-row flex-wrap gap-sm border-t border-rule pt-md">
          <Button onClick={() => go('screen')}>{t('admin.guide.back')}</Button>
          <a className="hda-btn hda-btn--primary ms-auto" href="#/home">{t('admin.guide.goHome')}</a>
        </div>
      )}
      {blocked ? (
        <p className="hda-dim hda-small m-0">{t('admin.guide.blocked')}</p>
      ) : null}
      <Status status={status} />
    </Section>
  );
}

/** On the Connections page: back into the guide, from the top, keeping every mark. */
export function RunSetupAgain() {
  const [status, setStatus] = useState<Feedback>(null);
  const run = async () => {
    try {
      await api.saveSetupProgress({ current_step: 'welcome', finished: false });
    } catch (cause) {
      // The guide still opens; it just resumes where it was rather than at the top.
      setStatus({ tone: 'error', message: plainError(cause) });
    }
    window.location.hash = '#/settings/guide';
  };
  return (
    <Section
      id="setup-run-again"
      title={t('admin.guide.title')}
      hint={t('admin.guide.again.hint')}
      actions={<Button size="sm" onClick={() => void run()}>{t('admin.guide.again.button')}</Button>}
    >
      <Status status={status} />
    </Section>
  );
}
