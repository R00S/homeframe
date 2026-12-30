/**
 * A window board's own settings — name, profile, theme, the Appearance sheet —
 * and save / publish / history (FR-B-6), with validation and cost telemetry
 * (FR-B-10). A drill-down from Boards that takes the whole page.
 */

import { THEMES, THEME_NAMES } from '../../src/core/theme.js';
import { Appearance } from './Appearance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api, type BoardProposal, type DashboardValidation, type VersionSummary } from '../api';
import { confirmDialog } from './ui/confirm';
import { Button, Input, Segmented, Select, Skeleton, Status } from './ui/ad';
import { ArrowLeft } from 'lucide-react';
import { RoomWindow } from './RoomWindow';
import { boardModeHash, type BoardMode } from '../lib/boards';
import { since } from './PanelHealth';
import { DevicePreview, StageStrip, type DeviceKind, type Stage } from './ui/DevicePreview';
import { useUnsavedGuard } from '../hooks/useUnsavedGuard';
import { useEditor } from '../state/useEditor';
import type { Arrange, ArrangeContext, Dashboard, DeviceProfile, EntityInfo } from '../types';
import { isolate } from '../../src/core/format.js';
import { t } from '../../src/core/i18n.js';
import { resolveArrange, shapeOf } from '../../src/core/arrange.js';
import { BoardArrange, restoreScope, scopeArranged, type ArrangeScope } from './BoardArrange';
import { BoardCustomTiles } from './tiles/BoardCustomTiles';
import { BoardNamedPages } from './BoardNamedPages';
import { VersionBar } from './BoardHistory';
import { entityLabel, loadEntities } from './EntityPicker';
import { swapTileDevice } from '../lib/swapTile';
import { BoardProposalNote, proposalContent, withProposal, type ProposalContent } from './BoardProposal';

/** Arrange mode's preview shapes (#121): the board's own screen, and the glasses
 *  one board must also fit. Sizes in CSS px, as those screens report them. */
type Shape = 'board' | 'tablet' | 'tv' | 'phone' | 'person' | 'away';
const SHAPES: Record<Exclude<Shape, 'board'>, { kind: DeviceKind; width: number; height: number }> = {
  tablet: { kind: 'tablet', width: 800, height: 1280 },
  tv: { kind: 'tv', width: 1920, height: 1080 },
  phone: { kind: 'phone', width: 412, height: 915 },
  /** A person's phone: the face a signed-in phone draws (pages/window-phone.js), not the wall board at a phone's size. */
  person: { kind: 'phone', width: 412, height: 915 },
  /** The same face while its person is out (#240): the away sections, whatever context the board is set to. */
  away: { kind: 'phone', width: 412, height: 915 },
};
/** What the preview's frame asks of the runtime (runtime/preview-arrange.js): the board's draft, arranged, and for a person's phone its face. */
const previewQuery = (shape: Shape): Record<string, string> => ({
  draft: '1',
  arrange: 'draft',
  ...(shape === 'person' ? { face: 'phone' } : shape === 'away' ? { face: 'phone-away' } : {}),
});


const boardMode = (value: string | undefined): BoardMode => (value === 'tiles' || value === 'arrange' ? value : 'settings');

/** The board name's width in `ch`: its own length (and the field's padding), within reason. */
export const nameWidth = (name: string) => Math.max(12, Math.min(40, [...name].length + 4));
/** A wall theme by name, in the admin's language; one the runtime does not ship, by its id. */
const themeLabel = (name: string) =>
  (name in THEMES ? t(`admin.board.theme.${name === 'high-contrast' ? 'highContrast' : name}`) : name);
const profileTitle = (profile: DeviceProfile | undefined) =>
  (profile ? t('admin.board.screenSizeTitle', { name: profile.name, width: String(profile.width), height: String(profile.height) }) : t('admin.board.screenSize'));

/** A note in the frame — validate's verdict, the history, what the board is: one line and a list. */
const NOTE = 'm-0 max-w-none items-start justify-between';
/** Capped, so a board with forty dead entities cannot push the page off the screen. */
const NOTE_BODY = 'grid max-h-[28vh] min-w-0 flex-[1_1_auto] gap-2xs overflow-auto [&>p]:m-0 [&>p]:flex [&>p]:flex-wrap [&>p]:items-baseline [&>p]:gap-x-sm';
const NOTE_LIST = 'm-0 flex list-none flex-wrap gap-x-md gap-y-2xs p-0 text-sm';

/**
 * A window board's settings: name, profile, theme, the Appearance sheet, and
 * save / publish / history. The window's own tiles, scenes and speakers are
 * picked per room (Rooms & people → Rooms), which publishes through the same path.
 */
export function BoardEditor({
  initial,
  profiles,
  onClose,
  onOpen,
  initialMode,
  focusTile,
}: {
  initial: Dashboard;
  /** A tile's key in Arrange mode (`#/design/board/<id>/arrange/<key>`): Home's link to a tile whose device is gone. */
  focusTile?: string;
  profiles: DeviceProfile[];
  onClose: () => void;
  /** The mode in the address (`#/design/board/<id>/<mode>`): `tiles` from a room or a screen. */
  initialMode?: string;
  /** Open another board in the editor (a copy just made). */
  onOpen?: (id: string) => void;
}) {
  const editor = useEditor(initial);
  // A reload or a closed tab asks; so does "← Boards" (the badge saying
  // "Unsaved" is not a guard).
  const leave = useUnsavedGuard(editor.dirty, t('admin.board.unsaved'));
  /** Which of save / publish / validate is in flight — each button's own label says so. */
  const [busy, setBusy] = useState<'save' | 'publish' | 'validate' | null>(null);
  const [stage, setStage] = useState<Stage>('day');
  /** Bumped by each publish: the preview loads what the screens now show. */
  const [published, setPublished] = useState(0);
  /** The frame shows what the screens show, or this board's saved draft
   *  (the runtime's `?draft=1`, for this tab only: no screen sees it). */
  const [showing, setShowing] = useState<'live' | 'draft'>('live');
  /** Bumped by each save of the draft: the draft frame reloads to show it. */
  const [draftSaved, setDraftSaved] = useState(0);
  const profile = profiles.find((candidate) => candidate.id === editor.dashboard.profile_id);
  /** The one place the frame reports: dim for progress and success, alert for failure. */
  const [status, setStatus] = useState<{ tone: 'busy' | 'ok' | 'error'; message: string } | null>(null);
  const [validation, setValidation] = useState<DashboardValidation | null>(null);
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  /** The room's tiles and scenes, the board's settings, or Arrange mode (#121); in the address (#356). */
  const [mode, setMode] = useState<BoardMode>(boardMode(initialMode));
  /** The glass Arrange mode previews on. */
  const [shape, setShape] = useState<Shape>('board');
  /** Which screens Arrange mode is arranging (#149): all of them, or one shape's own arrangement. */
  const [scope, setScope] = useState<ArrangeScope>('all');
  /** The arrangement the previewed shape draws (#149): a phone's or a TV's own where the board has
   *  one, as the server picks it for a real screen; "This screen" is the shape the board was made for. */
  const previewShape = shape === 'board' ? shapeOf({ deviceClass: profile?.device_class }) : shape === 'person' || shape === 'away' ? 'phone' : shape;
  const draftArrange = editor.dashboard.arrange ?? null;
  /** Whether phones or TVs have an arrangement of their own, so "all screens" is not every screen. */
  const ownShapes = Object.keys(draftArrange?.shapes ?? {}).length > 0;
  const previewArrange = useMemo(function resolved() {
    return resolveArrange(draftArrange, previewShape) as Arrange | null;
  }, [draftArrange, previewShape]);
  /** The change an assistant proposed for this board (#71), waiting for a person. */
  const [proposal, setProposal] = useState<BoardProposal | null>(null);
  /** Set by Review: the tiles and arrangement before it, for Discard to put back. */
  const [prior, setPrior] = useState<ProposalContent | null>(null);
  const boardId = editor.dashboard.id;
  const loadProposal = useCallback(async () => {
    try {
      setProposal((await api.getBoardProposal(boardId)).proposal);
    } catch {
      // The editor works without it; the note comes back with the next look.
    }
  }, [boardId]);
  useEffect(() => { void loadProposal(); }, [loadProposal]);
  /** The room whose board this is, whose tiles and scenes are picked here too (#356);
   *  `undefined` until the rooms are read, `null` for a board no room has. */
  const [roomId, setRoomId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    // Through a promise, so a missing or failing read only leaves out the Tiles mode.
    Promise.resolve().then(() => api.listRooms())
      .then(({ rooms }) => { if (live) setRoomId(rooms.find((room) => room.board_id === boardId)?.id ?? null); })
      .catch(() => { if (live) setRoomId(null); });
    return () => { live = false; };
  }, [boardId]);
  /** Tiles without a room to pick them for: the settings. */
  const shownMode: BoardMode = mode === 'tiles' && roomId === null ? 'settings' : mode;
  /** The Tiles mode, once opened, stays mounted while another mode shows. */
  const [tilesSeen, setTilesSeen] = useState(mode === 'tiles');
  /** Bumped by a rollback: the room's tiles are read again, so Publish there
   *  cannot put back what the rollback took away. */
  const [restored, setRestored] = useState(0);
  /** Picks in the room's tiles not published yet: a rollback drops them too. */
  const [tilesDirty, setTilesDirty] = useState(false);
  /** Another mode: the address says it (Back from elsewhere returns to it), without a new history entry. */
  const chooseMode = (next: BoardMode) => {
    setMode(next);
    if (next === 'tiles') setTilesSeen(true);
    window.history.replaceState(window.history.state, '', boardModeHash(boardId, next));
  };
  /** The room's tiles not yet published (RoomWindow.tsx): the header's Publish publishes them. */
  const roomPublish = useRef<(() => Promise<void>) | null>(null);
  /** The room published its tiles: the board here is read again unless it holds changes of its own. */
  const tilesPublished = () => {
    setDraftSaved((n) => n + 1);
    setPublished((n) => n + 1);
    if (editor.dirty) return;
    api.getDashboard(boardId).then((board) => editor.replaceDocument(board)).catch(() => undefined);
  };
  /** What a tile's rule can name, read when Arrange mode first opens. */
  const [named, setNamed] = useState<ArrangeContext | null>(null);
  useEffect(() => {
    if (mode !== 'arrange' || named) return undefined;
    let live = true;
    api.arrangeContext(editor.dashboard.id)
      .then((context) => { if (live) setNamed(context); })
      .catch(() => { if (live) setNamed({ people: [], rooms: [] }); });
    return () => { live = false; };
  }, [mode, named, editor.dashboard.id]);

  const save = useCallback(async () => {
    // One save at a time: a second (⌘S twice, or ⌘S during Publish) would go
    // out with the old revision and be refused as somebody else's edit.
    if (busy) return;
    setBusy('save');
    setStatus({ tone: 'busy', message: t('admin.board.saving') });
    try {
      const sent = editor.dashboard;
      const saved = await api.saveDashboard(sent, sent.revision);
      editor.markSaved(saved, sent);
      setDraftSaved((n) => n + 1);
      setStatus({ tone: 'ok', message: t('admin.board.saved') });
    } catch (cause) {
      // A 409 means someone else saved while this editor was working. Offer
      // the only two honest choices — keep editing, or reload and lose local
      // changes — rather than quietly clobbering their work.
      if (cause instanceof ApiError && cause.status === 409) {
        const reload = await confirmDialog({
          title: cause.message,
          body: t('admin.board.conflict.body'),
          action: t('admin.board.conflict.reload'),
        });
        if (reload) {
          editor.replaceDocument(await api.getDashboard(editor.dashboard.id));
          setStatus({ tone: 'ok', message: t('admin.board.conflict.reloaded') });
        } else {
          setStatus({ tone: 'error', message: t('admin.board.conflict.kept') });
        }
      } else {
        setStatus({ tone: 'error', message: t('admin.board.saveFailed', { error: (cause as Error).message }) });
      }
    } finally {
      setBusy(null);
      setTimeout(() => setStatus(null), 5000);
    }
  }, [editor, busy]);

  /** Save the draft and publish it. `override`: publish this document in place
   *  of the one on screen (a proposal from an assistant, taken without Review). */
  const publish = useCallback(async (override?: Dashboard) => {
    if (busy) return;
    // Tiles picked in the Tiles tab and not yet published: those are what
    // Publish means there (the board's own document does not hold them).
    if (!override && roomPublish.current && !editor.dirty) {
      setBusy('publish');
      try {
        await roomPublish.current();
      } finally {
        setBusy(null);
      }
      return;
    }
    setBusy('publish');
    setStatus({ tone: 'busy', message: t('admin.board.publishing') });
    try {
      const sent = override ?? editor.dashboard;
      const saved = await api.saveDashboard(sent, sent.revision);
      if (override) editor.replaceDocument(saved);
      else editor.markSaved(saved, sent);
      setDraftSaved((n) => n + 1);
      let result;
      try {
        result = await api.publishDashboard(editor.dashboard.id);
        setPublished((n) => n + 1);
      } catch (refusal) {
        // The server validates before publishing. A refusal lists why, and
        // publishing anyway is a deliberate second click, not the default.
        // The response body is FastAPI's `{ detail: { message, issues } }`.
        const detail = refusal instanceof ApiError
          ? (refusal.detail as { detail?: { issues?: { message: string }[] } } | undefined)?.detail
          : undefined;
        if (!(refusal instanceof ApiError) || refusal.status !== 422 || !detail?.issues) throw refusal;
        const anyway = await confirmDialog({
          title: t('admin.board.errors.title'),
          body: `${detail.issues.map((issue) => `• ${issue.message}`).join('\n')}\n\n${t('admin.board.errors.body')}`,
          action: t('admin.board.errors.anyway'),
          tone: 'danger',
        });
        if (!anyway) {
          setStatus({ tone: 'error', message: t('admin.board.errors.kept') });
          return;
        }
        result = await api.publishDashboard(editor.dashboard.id, true);
      }
      setStatus({
        tone: 'ok',
        message: result.watching
          ? t('admin.board.published.watching', { version: result.version })
          : t('admin.board.published', { version: result.version }),
      });
      setVersions(null);
      // A publish that carried the proposal closed it.
      setPrior(null);
      void loadProposal();
    } catch (cause) {
      setStatus({ tone: 'error', message: t('admin.board.publishFailed', { error: (cause as Error).message }) });
    } finally {
      setBusy(null);
      setTimeout(() => setStatus(null), 4000);
    }
  }, [editor, busy, loadProposal]);

  /** Review: the proposal goes into the draft on screen (one undo takes it out), in Arrange mode. */
  const reviewProposal = useCallback(() => {
    if (!proposal) return;
    setPrior(proposalContent(editor.dashboard));
    editor.commit((draft) => withProposal(draft, proposal));
    setMode('arrange');
  }, [editor, proposal]);

  const publishProposal = useCallback(async () => {
    if (!proposal || busy) return;
    if (!(await confirmDialog({
      title: t('admin.board.proposal.publishTitle', { name: isolate(editor.dashboard.name) }),
      action: t('admin.board.proposal.publish'),
    }))) return;
    await publish(withProposal(editor.dashboard, proposal));
  }, [busy, editor, proposal, publish]);

  const discardProposal = useCallback(async () => {
    if (!proposal || busy) return;
    try {
      await api.discardBoardProposal(boardId);
      // Reviewed first: its changes leave the draft on screen with it.
      if (prior) editor.commit((draft) => withProposal(draft, prior));
      setProposal(null);
      setPrior(null);
    } catch (cause) {
      setStatus({ tone: 'error', message: (cause as Error).message });
    }
  }, [prior, boardId, busy, editor, proposal]);

  const runValidation = useCallback(async () => {
    // Validation validates the *server's* copy, so the draft is saved first —
    // and the editor must adopt the revision that save produced. Without that
    // the editor kept holding the old revision, and the next Save or Publish
    // hit its own 409: "changed since you loaded it", where the other editor
    // was this one, one button earlier.
    if (busy) return;
    setBusy('validate');
    try {
      const sent = editor.dashboard;
      editor.markSaved(await api.saveDashboard(sent, sent.revision), sent);
      setDraftSaved((n) => n + 1);
      setValidation(await api.validate(editor.dashboard.id));
    } catch (cause) {
      setStatus({ tone: 'error', message: t('admin.board.checkFailed', { error: (cause as Error).message }) });
    } finally {
      setBusy(null);
    }
  }, [editor, busy]);

  /** A copy of this board, arrangement and all, opened at once (unpublished). */
  const duplicate = useCallback(async () => {
    if (busy) return;
    setBusy('save');
    setStatus({ tone: 'busy', message: t('admin.arrange.duplicating') });
    try {
      // The copy is of the saved draft: what is on screen is saved first.
      if (editor.dirty) {
        const sent = editor.dashboard;
        editor.markSaved(await api.saveDashboard(sent, sent.revision), sent);
        setDraftSaved((n) => n + 1);
      }
      const copy = await api.duplicateDashboard(editor.dashboard.id);
      setStatus({ tone: 'ok', message: t('admin.arrange.duplicated', { name: isolate(copy.name) }) });
      onOpen?.(copy.id);
    } catch (cause) {
      setStatus({ tone: 'error', message: t('admin.arrange.duplicateFailed', { reason: (cause as Error).message }) });
    } finally {
      setBusy(null);
    }
  }, [busy, editor, onOpen]);

  // Keyboard: undo/redo and save (FR-B-1).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // Never hijack typing in a form field.
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const mod = event.metaKey || event.ctrlKey;

      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) editor.redo();
        else editor.undo();
      } else if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor, save]);

  return (
    // The normal page's anatomy (#356, ADMIN-UX-PLAN §9.1): Back above the
    // board's name, the same place and size as a screen's page, inside the
    // shell, so the menu and ⌘K stay. Every row wraps rather than scrolling
    // sideways: at a phone's width Save and Publish stay on the screen.
    <div className="hda-object" data-board-editor="">
      <a className="hda-back" href="#/design" onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); void leave(onClose); }}>
        <ArrowLeft className="hda-flip-rtl" aria-hidden="true" />{t('admin.board.back')}
      </a>
      {/* Two zones, in the order the questions are asked: what am I editing,
          what am I doing. Publish, the one irreversible action here, stays
          at the end, beside nothing unrelated to it. The bar stays in view
          while a long board scrolls, as the TV page's Save does (.hda-savebar):
          an unsaved change is never out of reach of Save and Publish. */}
      <header className="hda-objhead hda-savebar" data-board-save="">
        {/* The name is as wide as it is long (#149), never wider than the column. */}
        <Input
          className="hda-input--title hda-objhead__rename max-w-full min-w-28 text-ellipsis"
          style={{ width: `${nameWidth(editor.dashboard.name)}ch` }}
          aria-label={t('admin.board.name')}
          title={editor.dashboard.name}
          value={editor.dashboard.name}
          onChange={(event) => editor.setMeta({ name: event.target.value })}
        />
        {status ? (
          <span className="hda-objhead__status max-w-[26rem] min-w-0" title={status.message}>
            <Status status={status} className="line-clamp-2 min-h-0 leading-tight break-words" />
          </span>
        ) : editor.dirty ? (
          <span className="hda-objhead__status text-sm whitespace-nowrap text-ink-2">{t('admin.board.unsavedMark')}</span>
        ) : null}
        <div className="hda-objhead__actions flex-wrap items-center [&>.hda-btn]:flex-none">
          {/* Icons, because the verbs are on the keyboard (Ctrl+Z) and the bar
              has to stay one row on a laptop; the name is on the button for
              anyone who cannot see the arrow. */}
          <Button variant="quiet" size="sm" icon disabled={!editor.canUndo} onClick={editor.undo} aria-label={t('admin.board.undo')} title={t('admin.board.undo.title')}>
            <svg className="hda-flip-rtl" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 6 3.5 9.5 7 13" />
              <path d="M3.5 9.5H12a4 4 0 0 1 0 8H9" />
            </svg>
          </Button>
          <Button variant="quiet" size="sm" icon disabled={!editor.canRedo} onClick={editor.redo} aria-label={t('admin.board.redo')} title={t('admin.board.redo.title')}>
            <svg className="hda-flip-rtl" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="m13 6 3.5 3.5L13 13" />
              <path d="M16.5 9.5H8a4 4 0 0 0 0 8h3" />
            </svg>
          </Button>
          <Button
            variant="quiet"
            size="sm"
            onClick={runValidation}
            state={busy === 'validate' ? 'loading' : 'idle'}
            disabled={busy !== null && busy !== 'validate'}
          >
            {busy === 'validate' ? t('admin.board.checking') : t('admin.board.check')}
          </Button>
          <Button
            size="sm"
            onClick={save}
            data-save-shortcut=""
            state={busy === 'save' ? 'loading' : 'idle'}
            disabled={busy !== null && busy !== 'save'}
          >
            {busy === 'save' ? t('admin.board.saving') : t('admin.board.save')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void publish()}
            state={busy === 'publish' ? 'loading' : 'idle'}
            disabled={busy !== null && busy !== 'publish'}
          >
            {busy === 'publish' ? t('admin.board.publishing') : t('admin.board.publish')}
          </Button>
          <Button
            variant="quiet"
            size="sm"
            aria-pressed={versions !== null}
            onClick={async () =>
              setVersions(versions ? null : (await api.listVersions(editor.dashboard.id)).versions)
            }
          >
            {t('admin.board.history')}
          </Button>
        </div>
      </header>

      {/* How the board is looked at: the screen it is made for and its theme. */}
      <div className="flex flex-wrap items-center gap-xs">
          <Select
            value={editor.dashboard.profile_id}
            onChange={(event) => editor.setMeta({ profile_id: event.target.value })}
            className="w-auto min-w-0"
            aria-label={t('admin.board.screenSize')}
            title={profileTitle(profiles.find((candidate) => candidate.id === editor.dashboard.profile_id))}
          >
            {profiles.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name} · {candidate.width}×{candidate.height}
              </option>
            ))}
          </Select>

          {/* NFR-9: a dashboard is what a room's panel shows, so its theme *is*
              the per-room theme. `auto` follows the clock. */}
          <Select
            value={editor.dashboard.theme ?? 'auto'}
            onChange={(event) => editor.setMeta({ theme: event.target.value })}
            className="w-auto min-w-0"
            aria-label={t('admin.board.theme')}
            title={t('admin.board.themeTitle', { name: themeLabel(editor.dashboard.theme ?? 'auto') })}
          >
            {THEME_NAMES.map((name) => (
              <option key={name} value={name}>
                {themeLabel(name)}
              </option>
            ))}
          </Select>
      </div>

      {proposal && (
        <BoardProposalNote
          proposal={proposal}
          reviewing={prior !== null}
          busy={busy !== null}
          className={NOTE}
          bodyClassName={NOTE_BODY}
          listClassName={NOTE_LIST}
          onReview={reviewProposal}
          onPublish={() => void publishProposal()}
          onDiscard={() => void discardProposal()}
        />
      )}

      {validation && (
        <ValidationBar validation={validation} onDismiss={() => setValidation(null)} />
      )}

      {versions && (
        <VersionBar
          boardId={editor.dashboard.id}
          boardName={editor.dashboard.name}
          profile={profile}
          versions={versions}
          onRollback={async (version) => {
            // A rollback is a publish: the walls change. Asked, by version,
            // and said plainly when it would also drop unsaved edits.
            if (busy || !(await confirmDialog({
              title: t('admin.board.rollback.title', { version }),
              body: [
                t('admin.board.rollback.body', { name: editor.dashboard.name, version }),
                editor.dirty || tilesDirty ? t('admin.board.rollback.dropped') : '',
              ].filter(Boolean).join(' '),
              action: t('admin.board.rollback.action', { version }),
            }))) return;
            setBusy('publish');
            setStatus({ tone: 'busy', message: t('admin.board.rollback.busy', { version }) });
            try {
              await api.rollback(editor.dashboard.id, version);
              editor.replaceDocument(await api.getDashboard(editor.dashboard.id));
              // Everything on this page shows the restored board at once: the
              // room's tiles, the live frame and the draft frame.
              setRestored((n) => n + 1);
              setPublished((n) => n + 1);
              setDraftSaved((n) => n + 1);
              setVersions(null);
              setStatus({ tone: 'ok', message: t('admin.board.rollback.done', { version }) });
            } catch (cause) {
              setStatus({ tone: 'error', message: t('admin.board.rollback.failed', { error: (cause as Error).message }) });
            } finally {
              setBusy(null);
            }
          }}
          onDismiss={() => setVersions(null)}
        />
      )}

      {/* One place for the whole board (#356): its room's tiles and scenes,
          its settings, and Arrange, beside the signature move (§10.3): the
          device frame with the board as the screens show it now. */}
      <section className="grid min-w-0 gap-md" aria-label={t('admin.board.main')}>
          <div className="flex flex-wrap items-center gap-xs">
            <Segmented
              label={t('admin.arrange.mode')}
              value={shownMode}
              options={[
                ...(roomId ? [{ value: 'tiles' as const, label: t('admin.arrange.mode.tiles') }] : []),
                { value: 'settings' as const, label: t('admin.arrange.mode.settings') },
                { value: 'arrange' as const, label: t('admin.arrange.mode.arrange') },
              ]}
              onChange={chooseMode}
            />
            {mode === 'arrange' && (
              <div className="ms-auto flex flex-wrap items-center gap-xs">
                {/* One scope at a time (#200): the screens being arranged go back to
                    generated, the others keep what they have. */}
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={!scopeArranged(editor.dashboard.arrange, scope)}
                  onClick={() => {
                    editor.setMeta({ arrange: restoreScope(editor.dashboard.arrange, scope) });
                    setStatus({ tone: 'ok', message: t(scope !== 'all' || ownShapes ? `admin.arrange.restored.${scope}` : 'admin.arrange.restored') });
                    setTimeout(() => setStatus(null), 5000);
                  }}
                >
                  {t(scope !== 'all' || ownShapes ? `admin.arrange.restore.${scope}` : 'admin.arrange.restore')}
                </Button>
                {/* Every screen at once, offered only where that is more than the button beside it. */}
                {ownShapes && (
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => {
                      editor.setMeta({ arrange: null });
                      setStatus({ tone: 'ok', message: t('admin.arrange.restored.every') });
                      setTimeout(() => setStatus(null), 5000);
                    }}
                  >
                    {t('admin.arrange.restore.every')}
                  </Button>
                )}
                <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => void duplicate()}>
                  {t('admin.arrange.duplicate')}
                </Button>
              </div>
            )}
          </div>
          {/* The room's tiles and scenes (RoomWindow.tsx), kept while another mode
              shows: picks not published yet are not dropped by a look at Arrange. */}
          {roomId && tilesSeen ? (
            <div hidden={shownMode !== 'tiles'} data-board-tiles="">
              <RoomWindow key={`tiles-${restored}`} roomId={roomId} onPublished={tilesPublished} onDirty={setTilesDirty} publishRef={roomPublish} />
            </div>
          ) : null}
          {shownMode === 'tiles' && roomId === undefined ? <Skeleton label={t('admin.board.tilesLoading')} /> : null}
          {shownMode !== 'tiles' && (
      <div className="hda-split">
        <div className="hda-split__main">
          {mode === 'arrange' ? (
            <>
            <BoardArrange
              dashboard={editor.dashboard}
              context={named}
              onChange={(arrange) => editor.setMeta({ arrange })}
              focus={focusTile}
              onSwap={async (key, entityId) => {
                // Checked against what Home Assistant has, when that can be read (#359).
                const list = await loadEntities().catch(() => [] as EntityInfo[]);
                const found = list.find((entity) => entity.entity_id === entityId.trim());
                const swapped = swapTileDevice(editor.dashboard, key, entityId, {
                  known: new Set(list.map((entity) => entity.entity_id)),
                  label: found ? entityLabel(found, found.entity_id) : undefined,
                });
                if ('refused' in swapped) return t(`admin.arrange.swap.refused.${swapped.refused}`);
                // One change, one undo step: the tile's device and its arrangement's key together.
                editor.commit((draft) => Object.assign(draft, { pages: swapped.pages, arrange: swapped.arrange }));
                return null;
              }}
              scope={scope}
              onScope={(next) => {
                setScope(next);
                // The preview follows: a shape's arrangement is seen on that shape.
                if (next !== 'all') setShape(next);
              }}
            />
            {/* Named pages (#305): the tiles above split into pages the household names. */}
            <BoardNamedPages
              dashboard={editor.dashboard}
              onChange={(named_pages) => editor.setMeta({ named_pages })}
            />
            {/* Custom tiles (#42): placed here, then arranged in the list above like any tile. */}
            <BoardCustomTiles
              dashboard={editor.dashboard}
              onChange={(custom_tiles) => editor.setMeta({ custom_tiles })}
            />
            </>
          ) : (
            <Appearance dashboard={editor.dashboard} onChange={(patch) => editor.setMeta(patch)} />
          )}
        </div>
        {mode === 'arrange' ? (
          <aside className="hda-split__aside" aria-label={t('admin.arrange.preview')}>
            <Segmented<Shape>
              label={t('admin.arrange.shape')}
              value={shape}
              options={[
                { value: 'board', label: t('admin.arrange.shape.board') },
                { value: 'tablet', label: t('admin.arrange.shape.tablet') },
                { value: 'tv', label: t('admin.arrange.shape.tv') },
                { value: 'phone', label: t('admin.arrange.shape.phone') },
                { value: 'person', label: t('admin.arrange.shape.person') },
                { value: 'away', label: t('admin.arrange.shape.away') },
              ]}
              onChange={setShape}
            />
            <DevicePreview
              key={`arrange-${shape}-${draftSaved}`}
              boardId={editor.dashboard.id}
              kind={shape === 'board' ? 'wall' : SHAPES[shape].kind}
              width={shape === 'board' ? profile?.width : SHAPES[shape].width}
              height={shape === 'board' ? profile?.height : SHAPES[shape].height}
              stage={stage}
              title={t('admin.arrange.previewTitle', { name: isolate(editor.dashboard.name) })}
              query={previewQuery(shape)}
              arrange={previewArrange}
              namedPages={editor.dashboard.named_pages ?? null}
            />
            <StageStrip value={stage} onChange={setStage} label={t('admin.arrange.stage')} />
            <p className="hda-apply">{t('admin.arrange.previewHint')}</p>
          </aside>
        ) : (
        <aside className="hda-split__aside" aria-label={t('admin.board.preview')}>
          <Segmented
            label={t('admin.board.show')}
            value={showing}
            options={[{ value: 'live', label: t('admin.board.show.live') }, { value: 'draft', label: t('admin.board.show.draft') }]}
            onChange={setShowing}
          />
          <DevicePreview
            key={showing === 'draft' ? `draft-${draftSaved}` : `live-${published}`}
            boardId={editor.dashboard.id}
            kind="wall"
            width={profile?.width}
            height={profile?.height}
            stage={stage}
            title={showing === 'draft'
              ? t('admin.board.preview.draft', { name: editor.dashboard.name })
              : t('admin.board.preview.live', { name: editor.dashboard.name })}
            query={showing === 'draft' ? { draft: '1' } : undefined}
          />
          <StageStrip value={stage} onChange={setStage} label={t('admin.board.stage')} />
          <p className="hda-apply">
            {showing === 'draft'
              ? editor.dirty
                ? t('admin.board.apply.dirty')
                : t('admin.board.apply.draft')
              : t('admin.board.apply.live')}
          </p>
        </aside>
        )}
      </div>
          )}
      </section>
    </div>
  );
}

// --- supporting UI ---------------------------------------------------------

/**
 * What validate found, as one line and a list — in the frame, not a box of its
 * own. FR-B-10 cost telemetry rides on the same line so the weight of the board
 * is read before it is published.
 */
function ValidationBar({
  validation,
  onDismiss,
}: {
  validation: DashboardValidation;
  onDismiss: () => void;
}) {
  return (
    <div
      className={`hda-note ${validation.ok ? 'hda-note--ok' : 'hda-note--alert'} ${NOTE}`}
      role={validation.ok ? 'status' : 'alert'}
    >
      <div className={NOTE_BODY}>
        <p>
          <strong>{validation.ok ? t('admin.board.validation.ok') : t('admin.board.validation.problems')}</strong>
          <span className="text-ink-2 tabular-nums">
            {t('admin.board.validationCounts', { widgets: validation.widget_count, entities: validation.entity_count, streams: validation.stream_count })}
          </span>
        </p>
        {validation.issues.length > 0 && (
          <ul className={NOTE_LIST}>
            {validation.issues.map((issue, index) => (
              <li key={index} className={issue.severity === 'error' ? 'text-alert' : issue.severity === 'warning' ? 'text-warn' : undefined}>
                {issue.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Button variant="quiet" size="tiny" onClick={onDismiss}>
        {t('admin.board.dismiss')}
      </Button>
    </div>
  );
}

/** "Pi 15″ 1080p · 1920×1080", or the bare id when the profile is gone. */
