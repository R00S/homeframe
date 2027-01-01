/**
 * Rooms — where a reactive rule can point without naming a screen.
 *
 * A room is a name and the binary sensors whose "on" means someone is in it.
 * That is the whole of it, and it is the whole of what FR-R-3 needs: a rule can
 * target "whichever panel is in the occupied room" instead of a specific wall,
 * so "wake the screen in the room the motion is in" is one rule rather than one
 * per panel.
 *
 * Occupancy is a *list* of sensors, not one, because a room is bigger than a
 * single PIR: the kitchen has motion at the door and mmWave over the table, and
 * either being on means somebody is standing there. The editor mirrors Groups —
 * a row you scan, opened to add or drop a sensor — because it is the same shape
 * of task and the house should not have two idioms for one idea.
 *
 * The row is the shared NamedRow (Groups uses it too). Never style it with an
 * `.hd-room*` class: the runtime owns those for the panel's room pills and the
 * admin loads its stylesheet.
 */

import { RESTORED_EVENT, showUndo } from './ui/UndoToast';
import { goTo } from '../lib/utils';
import { useCallback, useEffect, useRef, useState } from 'react';

import { confirmDialog } from './ui/confirm';
import { api, ApiError, type DashboardSummary, type RoomInfo } from '../api';
import { peekRead } from '../api/http';
import { boardModeHash, isWindowBoard } from '../lib/boards';
import { slugify } from '../lib/ids';
import { rowId } from '../lib/spotlight';
import { Button, Chip, Empty, EmptyState, Field, Input, SavedTick, Select, Status, Table, useSavedTick, Skeleton } from './ui/ad';
import { AddRow, NamedList, NamedRow, RowDrawer } from './NamedRow';
import { Section } from './Shell';
import { RoomPhotosEditor } from './RoomPhotos';
import { EntityName, EntityPicker } from './EntityPicker';
import { RoomWindow } from './RoomWindow';
import { RowMenu } from './RowMenu';
import { StarterBoard } from './StarterBoard';
import { t } from '../../src/core/i18n.js';
import { isolate } from '../../src/core/format.js';
import { ThemePick } from './themes/ThemePick';
import { themeName, useThemes, type ThemeLibrary } from './themes/useThemes';
import { DevicePreview, StageStrip, type Stage } from './ui/DevicePreview';
import { ListTools } from './ui/ListTools';
import { ShownId } from './ui/ShownId';
import { MANY, matches, sortBy } from '../lib/listTools';
import { featureById, useFeatures } from './features/useFeatures';

/** What the Rooms list can be narrowed to and ordered by (#359). */
export type RoomFilter = 'all' | 'board' | 'noBoard' | 'noScreens';
export type RoomSort = 'name' | 'floor' | 'screens';

/** The rooms that answer the search and the filter, in the order asked for. */
export function shownRooms(rooms: RoomInfo[], boards: DashboardSummary[], query: string, filter: RoomFilter, sort: RoomSort): RoomInfo[] {
  const boardName = (room: RoomInfo) => boards.find((board) => board.id === room.board_id)?.name ?? '';
  const kept = rooms.filter((room) => matches(query, room.name, room.id, room.floor, boardName(room), ...(room.screens ?? []).map((one) => one.name))
    && (filter === 'all'
      || (filter === 'board' && Boolean(room.board_id))
      || (filter === 'noBoard' && !room.board_id)
      || (filter === 'noScreens' && !(room.screens ?? []).length)));
  if (sort === 'floor') return sortBy(kept, (room) => room.floor ?? '', (room) => room.name);
  if (sort === 'screens') return sortBy(kept, (room) => (room.screens ?? []).length, (room) => room.name, true);
  return sortBy(kept, (room) => room.name, (room) => room.name);
}

type Feedback = { tone: 'ok' | 'error'; message: string } | null;

function RoomRow({
  room,
  boards,
  library,
  onLibrary,
  onSaved,
  onDeleted,
  onStatus,
  showTiles,
  startTemplate,
}: {
  room: RoomInfo;
  /** Window boards, for the room's board picker. */
  boards: DashboardSummary[];
  /** The themes and who wears what, for the room's theme. */
  library: ThemeLibrary | null;
  onLibrary: (next: ThemeLibrary) => void;
  onSaved: (next: RoomInfo) => void;
  onDeleted: (id: string) => void;
  onStatus: (status: Feedback) => void;
  /** Opened at its tiles from the board editor's button (`#/rooms/<id>/tiles`, #332). */
  showTiles?: boolean;
  /** A template to start the tiles from (`#/rooms/<id>/tiles/<template>`, from Templates, #393). */
  startTemplate?: string;
}) {
  const [open, setOpen] = useState(false);
  const [windowOpen, setWindowOpen] = useState(Boolean(showTiles));
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showTiles) return;
    setWindowOpen(true);
    rowRef.current?.scrollIntoView?.({ block: 'start' });
  }, [showTiles]);
  const [windowDirty, setWindowDirty] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  // A room with no board: its starter board, offered from Home Assistant.
  const [starterOpen, setStarterOpen] = useState(false);
  const ownTheme = library?.assignments.rooms[room.id] ?? null;
  const [boardSaved, savedBoard] = useSavedTick();

  async function save(name: string, occupancy_sources: string[]): Promise<boolean> {
    try {
      onSaved(await api.saveRoom(room.id, { name, occupancy_sources }, room.revision));
      return true;
    } catch (error) {
      onStatus({ tone: 'error', message: (error as ApiError).message });
      return false;
    }
  }

  async function rename(name: string): Promise<boolean> {
    const saved = await save(name, room.occupancy_sources);
    if (saved) onStatus({ tone: 'ok', message: t('admin.rooms.renamed', { name }) });
    return saved;
  }

  const count = room.occupancy_sources.length;
  // Occupancy only matters with Where is everyone on: otherwise "no sensors" is noise.
  const presenceOn = featureById(useFeatures(), 'room_presence')?.enabled === true;

  /** The room's board: what its screens show unless one picks its own. */
  async function pickBoard(boardId: string | null) {
    try {
      onSaved(await api.saveRoom(room.id, { name: room.name, occupancy_sources: room.occupancy_sources, board_id: boardId }, room.revision));
      savedBoard();
      onStatus({
        tone: 'ok',
        message: boardId
          ? t('admin.rooms.boardSaved', { room: room.name, board: boards.find((board) => board.id === boardId)?.name ?? boardId })
          : t('admin.rooms.boardCleared', { room: room.name }),
      });
    } catch (error) {
      onStatus({ tone: 'error', message: (error as ApiError).message });
    }
  }

  return (
    <NamedRow
      id={room.id}
      rowId={rowId('room', room.id)}
      name={room.name}
      onRename={rename}
      holds={<>
          <Select
            className="w-auto min-w-44"
            aria-label={t('admin.rooms.boardFor', { room: room.name })}
            value={room.board_id ?? ''}
            onChange={(event) => void pickBoard(event.target.value || null)}
          >
            <option value="">{t('admin.rooms.noBoard')}</option>
            {boards.map((board) => (
              <option key={board.id} value={board.id} disabled={!board.published}>
                {board.published ? board.name : t('admin.rooms.notPublished', { board: board.name })}
              </option>
            ))}
          </Select>
          <SavedTick show={boardSaved} />
          <ShownId id={room.id} />
          {room.floor ? <Chip tone="plain">{t('admin.starter.floor', { floor: room.floor })}</Chip> : null}
          {ownTheme && library ? <Chip tone="plain">{t('admin.starter.wears', { theme: themeName(library.themes, ownTheme) })}</Chip> : null}
          {count === 0 ? (
            presenceOn ? <span className="hda-dim hda-small">{t('admin.rooms.noSensors')}</span> : null
          ) : (
            room.occupancy_sources.map((entityId) => (
              <Chip key={entityId} tone="idle"><EntityName id={entityId} /></Chip>
            ))
          )}
      </>}
      actions={<>
          {!room.board_id || starterOpen || room.board_id === `${room.id.replace(/_/g, '')}-window` ? (
            <Button
              size="tiny"
              aria-expanded={starterOpen}
              aria-pressed={starterOpen}
              onClick={() => setStarterOpen((current) => !current)}
            >
              {starterOpen ? t('admin.starter.close') : t('admin.starter.open')}
            </Button>
          ) : null}
          {/* A room with a board picks its tiles in that board's editor, with its look
              and Arrange, in one place (#356); one without picks its first ones here. */}
          {room.board_id && !windowOpen ? (
            <a className="hda-btn hda-btn--tiny" href={boardModeHash(room.board_id, 'tiles')} data-room-tiles="">
              {t('admin.rooms.tiles')}
            </a>
          ) : <Button
            size="tiny"
            aria-expanded={windowOpen}
            aria-pressed={windowOpen}
            onClick={async () => {
              if (windowOpen && windowDirty && !(await confirmDialog({
                title: t('admin.rooms.closeTiles.title', { room: room.name }),
                body: t('admin.rooms.closeTiles.body'),
                action: t('admin.rooms.closeTiles.action'),
              }))) return;
              setWindowOpen((current) => !current);
              setWindowDirty(false);
            }}
          >
            {windowOpen ? t('admin.rooms.closeTiles') : t('admin.rooms.tiles')}
          </Button>}
          <Button
            size="tiny"
            aria-expanded={themeOpen}
            aria-pressed={themeOpen}
            disabled={!library}
            onClick={() => setThemeOpen((current) => !current)}
          >
            {themeOpen ? t('admin.rooms.closeTheme') : t('admin.rooms.theme')}
          </Button>
          <Button
            size="tiny"
            aria-expanded={open}
            aria-pressed={open}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? t('admin.rooms.close') : t('admin.rooms.sensors')}
          </Button>
          {/* Delete is kept apart from the everyday buttons, behind More… as
              on the other pages' rows, so it is never pressed for Sensors. */}
          <RowMenu name={room.name} actions={[{
            label: t('admin.roomWindow.deleteRoom'),
            danger: true,
            onSelect: async () => {
              if (!(await confirmDialog({
                title: t('admin.rooms.delete.title', { room: room.name }),
                body: t('admin.rooms.delete.body', { room: room.name }),
                action: t('admin.rooms.delete.action'),
              }))) return;
              try {
                const { undo } = await api.deleteRoom(room.id);
                onDeleted(room.id);
                showUndo(t('admin.rooms.deleted', { room: room.name }), undo);
              } catch (error) {
                // Leaving the row is the error message: a room that failed to
                // delete must not vanish from the list anyway.
                onStatus({ tone: 'error', message: (error as ApiError).message });
              }
            },
          }]} />
      </>}
    >

      {starterOpen && (
        <RowDrawer>
          <StarterBoard
            scope={room.id}
            onMade={() => {
              api.listRooms().then(({ rooms }) => {
                const next = rooms.find((entry) => entry.id === room.id);
                if (next) onSaved(next);
              }).catch(() => undefined);
            }}
          />
        </RowDrawer>
      )}

      {windowOpen && (
        <RowDrawer>
          <div ref={rowRef} className="scroll-mt-md">
            <RoomWindow roomId={room.id} onDirty={setWindowDirty} startTemplate={startTemplate} />
          </div>
        </RowDrawer>
      )}

      {themeOpen && library && (
        <RowDrawer>
          <RoomTheme room={room} library={library} onLibrary={onLibrary} onStatus={onStatus} />
        </RowDrawer>
      )}

      {open && (
        <RowDrawer>
          {count > 0 && (
            <Table>
              <thead>
                <tr>
                  <th scope="col">{t('admin.rooms.sensorColumn')}</th>
                  <th scope="col"><span className="hda-sr-only">{t('admin.rooms.actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {room.occupancy_sources.map((entityId, index) => (
                  <tr key={`${entityId}-${index}`}>
                    <td><EntityName id={entityId} /></td>
                    <td>
                      <div className="hda-table__actions">
                        <Button
                          size="tiny"
                          variant="quiet"
                          onClick={() =>
                            save(
                              room.name,
                              room.occupancy_sources.filter((_, at) => at !== index),
                            )
                          }
                        >
                          {t('admin.rooms.remove')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          <RoomWhere room={room} onSaved={onSaved} onStatus={onStatus} />
          <RoomMainScreen room={room} onSaved={onSaved} onStatus={onStatus} />
          <RoomPhotosEditor room={room} onSaved={onSaved} />
          <div className="hda-fields hda-fields--pair">
            <EntityPicker
              label={t('admin.rooms.addSensor')}
              value={null}
              domains={['binary_sensor']}
              onChange={(entityId) => {
                if (entityId && !room.occupancy_sources.includes(entityId)) {
                  save(room.name, [...room.occupancy_sources, entityId]);
                }
              }}
            />
          </div>
        </RowDrawer>
      )}
    </NamedRow>
  );
}

/**
 * A room's theme: its own, or the house's, with the room's board wearing it
 * in a wall frame beside the picker, at any stage.
 */
function RoomTheme({ room, library, onLibrary, onStatus }: {
  room: RoomInfo;
  library: ThemeLibrary;
  onLibrary: (next: ThemeLibrary) => void;
  onStatus: (status: Feedback) => void;
}) {
  const [stage, setStage] = useState<Stage>('day');
  const worn = library.assignments.rooms[room.id] ?? library.assignments.house;
  return (
    <div className="hda-roomtheme">
      <div className="hda-roomtheme__pick">
        <label className="hda-frow__label" htmlFor={`room-theme-${room.id}`}>{t('admin.rooms.theme')}</label>
        <ThemePick
          id={`room-theme-${room.id}`}
          scope="room"
          target={room.id}
          name={room.name}
          themes={library.themes}
          assignments={library.assignments}
          onChanged={(next) => onLibrary({ ...library, assignments: next })}
          onError={(message) => onStatus({ tone: 'error', message })}
        />
      </div>
      {room.board_id ? (
        <div className="hda-roomtheme__preview">
          <DevicePreview
            boardId={room.board_id}
            kind="tablet"
            stage={stage}
            theme={worn}
            title={t('admin.rooms.preview', { room: room.name, theme: themeName(library.themes, worn) })}
          />
          <StageStrip value={stage} onChange={setStage} label={t('admin.rooms.showAt', { room: room.name })} resting />
        </div>
      ) : (
        <p className="hda-field__hint">{t('admin.starter.pickBoard', { name: room.name })}</p>
      )}
    </div>
  );
}

/**
 * The room's main screen for voice (#241): with several screens in the room,
 * "show the weather" said there with no screen named goes to this one. Shown
 * only for a room with two or more screens; saves as it is picked.
 */
function RoomMainScreen({ room, onSaved, onStatus }: {
  room: RoomInfo;
  onSaved: (next: RoomInfo) => void;
  onStatus: (status: Feedback) => void;
}) {
  const [saved, savedTick] = useSavedTick();
  const screens = room.screens ?? [];
  if (screens.length < 2) return null;
  const current = screens.some((screen) => screen.id === room.main_screen) ? room.main_screen! : '';

  async function pick(next: string) {
    try {
      onSaved(await api.saveRoom(room.id, { name: room.name, occupancy_sources: room.occupancy_sources, main_screen: next || null }, room.revision));
      savedTick();
      const name = screens.find((screen) => screen.id === next)?.name;
      onStatus({ tone: 'ok', message: name ? t('admin.voice.main.saved', { room: room.name, screen: name }) : t('admin.voice.main.cleared', { room: room.name }) });
    } catch (error) {
      onStatus({ tone: 'error', message: (error as ApiError).message });
    }
  }

  return (
    <div className="hda-fields hda-fields--pair">
      <Field label={t('admin.voice.main.label')} hint={t('admin.voice.main.hint')}>
        <Select value={current} onChange={(event) => void pick(event.target.value)}>
          <option value="">{t('admin.voice.main.none')}</option>
          {screens.map((screen) => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
        </Select>
      </Field>
      <SavedTick show={saved} />
    </div>
  );
}

/** Frigate's own rule for a camera name. */
const CAMERA_NAME = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Where is everyone, for one room: its floor and the Frigate cameras that
 * look into it. Both save as you leave the field.
 */
function RoomWhere({
  room,
  onSaved,
  onStatus,
}: {
  room: RoomInfo;
  onSaved: (next: RoomInfo) => void;
  onStatus: (status: Feedback) => void;
}) {
  const [floor, setFloor] = useState(room.floor ?? '');
  const [cameras, setCameras] = useState((room.cameras ?? []).join(', '));
  const names = cameras.split(/[,\s]+/).filter(Boolean);
  const camerasOk = names.every((name) => CAMERA_NAME.test(name));

  async function save(patch: { floor?: string | null; cameras?: string[] }, message: string) {
    try {
      onSaved(await api.saveRoom(room.id, { name: room.name, occupancy_sources: room.occupancy_sources, ...patch }, room.revision));
      onStatus({ tone: 'ok', message });
    } catch (error) {
      onStatus({ tone: 'error', message: (error as ApiError).message });
    }
  }

  return (
    <div className="hda-fields hda-fields--pair" aria-label={t('admin.rooms.where', { room: room.name })}>
      <Field label={t('admin.rooms.floor')} hint={t('admin.rooms.floor.hint')}>
        <Input
          size="sm"
          value={floor}
          placeholder={t('admin.rooms.floor.none')}
          onChange={(event) => setFloor(event.target.value)}
          onBlur={() => {
            const next = floor.trim();
            if (next === (room.floor ?? '')) return;
            void save({ floor: next || null },
              next ? t('admin.rooms.floor.saved', { room: room.name, floor: next }) : t('admin.rooms.floor.cleared', { room: room.name }));
          }}
        />
      </Field>
      <Field
        label={t('admin.rooms.cameras')}
        hint={t('admin.rooms.cameras.hint')}
        error={camerasOk ? undefined : t('admin.rooms.cameras.error')}
      >
        <Input
          mono
          size="sm"
          value={cameras}
          placeholder="living_room, hall"
          onChange={(event) => setCameras(event.target.value)}
          onBlur={() => {
            if (!camerasOk || names.join(',') === (room.cameras ?? []).join(',')) return;
            void save({ cameras: names },
              names.length ? t('admin.rooms.cameras.saved', { room: room.name, cameras: names.map(isolate).join(', ') }) : t('admin.rooms.cameras.cleared', { room: room.name }));
          }}
        />
      </Field>
    </div>
  );
}

export function Rooms({ focus, drawer, template }: {
  /** A room to open (`#/rooms/<id>/tiles`): the board editor's button over to its tiles (#332). */
  focus?: string;
  drawer?: string;
  /** With `tiles`: the template to start them from (Design → Templates → Use, #393). */
  template?: string;
} = {}) {
  // What this page showed last, at once; its reads bring it up to date (api/http.ts peekRead).
  const [rooms, setRooms] = useState<RoomInfo[] | null>(() => peekRead<{ rooms: RoomInfo[] }>('/api/rooms')?.rooms ?? null);
  const [boards, setBoards] = useState<DashboardSummary[]>(
    () => (peekRead<{ dashboards: DashboardSummary[] }>('/api/dashboards')?.dashboards ?? []).filter(isWindowBoard),
  );
  const [status, setStatus] = useState<Feedback>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const { library, setLibrary } = useThemes();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [sort, setSort] = useState<RoomSort>('name');

  const refresh = useCallback(async () => {
    try {
      const { rooms: stored } = await api.listRooms();
      setRooms(stored);
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
      setRooms([]);
    }
  }, []);

  useEffect(() => {
    refresh();
    api.listDashboards().then(({ dashboards }) => setBoards(dashboards.filter(isWindowBoard))).catch(() => undefined);
    // A room put back from Activity or the undo toast.
    const again = () => refresh();
    window.addEventListener(RESTORED_EVENT, again);
    return () => window.removeEventListener(RESTORED_EVENT, again);
  }, [refresh]);

  async function createRoom() {
    const name = newName.trim();
    if (!name) return;
    const id = slugify(name, 'room');
    // Saving by id replaces: a second "Kitchen" would wipe the first one's sensors.
    const existing = (rooms ?? []).find((room) => room.id === id);
    if (existing) {
      setStatus({ tone: 'error', message: t('admin.rooms.exists', { room: existing.name }) });
      return;
    }
    setCreating(true);
    try {
      await api.saveRoom(id, { name, occupancy_sources: [] });
      setNewName('');
      setStatus({ tone: 'ok', message: t('admin.rooms.added', { room: name }) });
      await refresh();
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setCreating(false);
    }
  }

  return (
    // The page's own heading already says "Rooms" and what they are for: the
    // list is headed as itself, not with the same words again.
    <Section id="rooms" title={t('admin.rooms.list.title')}>
      {rooms === null && <Skeleton label={t('admin.rooms.loading')} />}
      {rooms !== null && rooms.length === 0 && (
        <EmptyState
          title={t('admin.rooms.empty.title')}
          action={<Button variant="primary" onClick={() => goTo('rooms-new-name')}>{t('admin.rooms.empty.action')}</Button>}
        >
          {t('admin.rooms.empty.body')}
        </EmptyState>
      )}

      {rooms !== null && rooms.length > MANY && (
        <ListTools<RoomFilter, RoomSort>
          id="rooms"
          query={query}
          onQuery={setQuery}
          placeholder={t('admin.list.rooms.find')}
          filters={[
            { value: 'all', label: t('admin.list.rooms.all') },
            { value: 'board', label: t('admin.list.rooms.board') },
            { value: 'noBoard', label: t('admin.list.rooms.noBoard') },
            { value: 'noScreens', label: t('admin.list.rooms.noScreens') },
          ]}
          filter={filter}
          onFilter={setFilter}
          sorts={[
            { value: 'name', label: t('admin.list.sort.name') },
            { value: 'floor', label: t('admin.list.sort.floor') },
            { value: 'screens', label: t('admin.list.sort.screens') },
          ]}
          sort={sort}
          onSort={setSort}
          shown={shownRooms(rooms, boards, query, filter, sort).length}
          total={rooms.length}
        />
      )}
      {rooms !== null && rooms.length > MANY && shownRooms(rooms, boards, query, filter, sort).length === 0 && (
        <Empty nothingToDo>{t('admin.list.none')}</Empty>
      )}

      {rooms !== null && rooms.length > 0 && (
        <NamedList>
          {(rooms.length > MANY ? shownRooms(rooms, boards, query, filter, sort) : rooms).map((room) => (
            <RoomRow
              key={room.id}
              room={room}
              boards={boards}
              library={library}
              onLibrary={setLibrary}
              onSaved={(next) =>
                setRooms((current) =>
                  (current ?? []).map((item) => (item.id === next.id ? next : item)),
                )
              }
              onDeleted={(id) =>
                setRooms((current) => (current ?? []).filter((item) => item.id !== id))
              }
              onStatus={setStatus}
              showTiles={drawer === 'tiles' && focus === room.id}
              startTemplate={drawer === 'tiles' && focus === room.id ? template : undefined}
            />
          ))}
        </NamedList>
      )}

      <AddRow>
        <Field label={t('admin.rooms.new')}>
          <Input
            id="rooms-new-name"
            value={newName}
            placeholder={t('admin.rooms.new.placeholder')}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') createRoom();
            }}
          />
        </Field>
        <Button
          onClick={createRoom}
          state={creating ? 'loading' : 'idle'}
          disabled={!/[a-z0-9]/i.test(newName) || creating}
        >
          {creating ? t('admin.rooms.adding') : t('admin.rooms.add')}
        </Button>
      </AddRow>

      <Status status={status} />
    </Section>
  );
}
