/**
 * The TVs' parts of the Screens section: a TV's row in the one list,
 * updating the TV app and announcing on the TVs (adding one is TvSetup). A TV's own page is
 * TvEditor; the section and its tabs are Screens.tsx.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, api, type RoomInfo } from '../api';
import { ROW_ORDERS, roomLabel, rowOrderName, rowOrderOf, tvHub, type TvInfo } from '../tvhub';
import { confirmDialog, promptDialog } from './ui/confirm';
import { Button, Chip, Empty, Field, FileButton, Id, Input, Segmented, Select, Status } from './ui/ad';
import { ACTIONS, NAME_CELL, NUMBERS, STATUS_CELL, STATUS_SENTENCE } from './screenCells';
import { Section } from './Shell';
import { useAction } from './action';
import { TvRemote } from './TvRemote';
import type { Issued } from './TokenReveal';
import { RowMenu } from './RowMenu';
import { ScreenStatusCell } from './ScreenStatus';
import { isolate } from '../../src/core/format.js';
import { formatList, t } from '../../src/core/i18n.js';
import { statusText } from '../lib/statusWords';
import { sentence } from '../lib/sentence';

/** One TV as a row of the Screens list: the same columns as a wall, its own actions. */
export function TvRow({ tv, rooms, roomName, columns, onChanged, onIssued }: {
  tv: TvInfo;
  rooms: RoomInfo[];
  roomName: (id: string | null | undefined) => string;
  columns: number;
  onChanged: () => void;
  onIssued: (issued: Issued) => void;
}) {
  const [remote, setRemote] = useState(false);
  const { status, run, busy } = useAction();
  const offline = !tv.connected;

  const send = (action: string, data: Record<string, unknown> = {}) =>
    run(t('admin.tvs.sending'), async () => {
      const result = await tvHub.command(tv.id, action, data);
      return result.sent?.length ? t('admin.tvs.sent') : t('admin.tvs.notConnected');
    });
  const message = async () => {
    const text = await promptDialog({
      title: t('admin.tvs.message.title', { name: tv.name }),
      body: t('admin.tvs.message.body'),
      action: t('admin.tvs.message.show'),
    });
    if (text) send('show_message', { title: t('admin.tvs.message.card'), message: text, seconds: 15 });
  };

  return (
    <>
      <tr data-tv={tv.id}>
        <td className={NAME_CELL}>
          <a
            className="hda-table__name block text-base"
            href={`#/screens/tv/${tv.id}`}
          >
            <bdi>{tv.name}</bdi>
          </a>
          <span className="hda-table__meta">{t('admin.tvs.kind')}</span>
          <span className={NUMBERS}>
            {tv.app_version ? (
              <>
                {sentence('admin.tvs.version', { version: <Id>{tv.app_version}</Id> })}
                {tv.legacy_app ? ` · ${t('admin.tvs.legacy')}` : ''}
              </>
            ) : (
              // Its page carries on the setup guide where it was left.
              sentence('admin.tvs.notInstalled', { finish: <a href={`#/screens/tv/${tv.id}`}>{t('admin.tvs.finish')}</a> })
            )}
          </span>
        </td>
        <td data-label={t('admin.tvs.column.room')}>
          <Select
            aria-label={t('admin.tvs.roomOf', { name: tv.name })}
            value={tv.room}
            disabled={busy}
            onChange={(event) => {
              // Read now: the select is controlled, so it shows the old room again until the list reloads.
              const room = event.target.value;
              run(t('admin.tvs.moving'), async () => {
                await tvHub.updateTv(tv.id, { room });
                onChanged();
                return t('admin.tvs.moved', { name: tv.name, room: roomName(room) });
              });
            }}
          >
            {!rooms.some((room) => room.id === tv.room) && <option value={tv.room}>{roomName(tv.room)}</option>}
            {rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
        </td>
        <td data-label={t('admin.tvs.column.status')} className={STATUS_CELL}>
          <ScreenStatusCell source="tv" id={tv.id} sentenceClassName={STATUS_SENTENCE} />
        </td>
        <td data-label={t('admin.tvs.column.shows')}>{t('admin.tvs.homeScreen', { layout: tv.config.layout })}</td>
        <td>
          <div className={ACTIONS}>
            <a className="hda-btn hda-btn--sm" href={`#/screens/tv/${tv.id}`} aria-label={t('admin.tvs.openName', { name: tv.name })}>{t('admin.tvs.open')}</a>
            {/* The remote is ADB, not the TV's socket: it needs an address, not a
                running app — which is exactly when it is most useful. */}
            <Button size="tiny" disabled={!tv.last_ip} aria-expanded={remote} onClick={() => setRemote((open) => !open)}>{t('admin.tvs.remote')}</Button>
            <RowMenu
              name={tv.name}
              actions={[
                { label: t('admin.tvs.action.message'), disabled: offline, onSelect: message },
                { label: t('admin.tvs.action.slideshow'), disabled: offline, onSelect: () => send('start_screensaver') },
                { label: t('admin.tvs.action.home'), disabled: offline, onSelect: () => send('go_home') },
                {
                  label: t('admin.tvs.action.token'),
                  disabled: busy,
                  onSelect: async () => {
                    if (!(await confirmDialog({
                      title: t('admin.tvs.token.title', { name: tv.name }),
                      body: t('admin.tvs.token.body'),
                      action: t('admin.tvs.token.action'),
                    }))) return;
                    run(t('admin.tvs.token.issuing'), async () => {
                      const result = await tvHub.rotateTvToken(tv.id);
                      onIssued({ id: tv.id, token: result.token });
                      return t('admin.tvs.token.issued', { name: tv.name });
                    });
                  },
                },
                {
                  label: t('admin.tvs.remove'),
                  danger: true,
                  disabled: busy,
                  onSelect: async () => {
                    if (!(await confirmDialog({
                      title: t('admin.tvs.remove.title', { name: tv.name }),
                      body: t('admin.tvs.remove.body'),
                      action: t('admin.tvs.remove.action'),
                    }))) return;
                    run(t('admin.tvs.removing'), async () => {
                      await tvHub.deleteTv(tv.id);
                      onChanged();
                      return t('admin.tvs.removed', { name: tv.name });
                    });
                  },
                },
              ]}
            />
          </div>
          <Status status={status} />
        </td>
      </tr>
      {remote && (
        <tr className="hda-table__drawer">
          <td colSpan={columns}><TvRemote tv={tv} onClose={() => setRemote(false)} /></td>
        </tr>
      )}
    </>
  );
}

/**
 * Builds: upload one, then install it — now on every TV (interrupting
 * whatever is on), or on each TV the next time it is idle.
 */
export function Updates({ tvs, onChanged }: { tvs: TvInfo[]; onChanged: () => void }) {
  const { status, run, busy } = useAction();
  const [queued, setQueued] = useState<string[]>([]);

  // Bumped by every action that sets the queue: a first read still in flight
  // when "Update when idle" lands is stale, and used to wipe the fresh queue.
  const queueVersion = useRef(0);

  useEffect(() => {
    const asked = queueVersion.current;
    tvHub.idleQueue()
      .then((body) => { if (queueVersion.current === asked) setQueued(body.queued); })
      .catch(() => undefined);
  }, []);

  const versions = [...new Set(tvs.filter((tv) => tv.app_version).map((tv) => tv.app_version))];
  // The TV app's id changed once: an update moves these TVs to the new app (old one removed).
  const moving = tvs.filter((tv) => tv.legacy_app).map((tv) => tv.name);

  const updateAll = async () => {
    const set = tvs.filter((tv) => tv.app_version).map((tv) => tv.name);
    // Now means now: whatever is playing on each one stops while it installs.
    if (!(await confirmDialog({
      title: t('admin.tvs.updateAll.title'),
      body: t('admin.tvs.updateAll.body', { count: set.length, tvs: formatList(set.map(isolate)) }),
      action: t('admin.tvs.updateAll.action'),
      tone: 'default',
    }))) return;
    void run(t('admin.tvs.updateAll.busy'), async () => {
      const result = await tvHub.deployAll();
      onChanged();
      // Each room's outcome in the admin's language; the server's English for one it has no words for.
      const lines = Object.entries(result.results ?? {}).map(([room, english]) => {
        const word = result.outcomes?.[room];
        return t('admin.tvs.result.line', { room: isolate(roomLabel(room)), outcome: statusText(word?.id, word?.params, english) });
      });
      return lines.join(' · ') || t('admin.tvs.none');
    });
  };
  const updateIdle = () =>
    run(t('admin.tvs.queueing'), async () => {
      const result = await tvHub.deployWhenIdle();
      queueVersion.current += 1;
      setQueued(result.queued ?? []);
      const rooms = (result.queued ?? []).map((room) => isolate(roomLabel(room)));
      return rooms.length ? t('admin.tvs.queued', { rooms: formatList(rooms) }) : t('admin.tvs.queuedNone');
    });
  const upload = (file: File | undefined) => {
    if (!file) return;
    run(t('admin.tvs.uploading', { file: file.name }), async () => {
      const result = await tvHub.uploadApk(file);
      return t('admin.tvs.uploaded', { apk: result.apk });
    });
  };

  return (
    <Section
      id="tv-updates"
      title={t('admin.tvs.app')}
      hint={[
        t('admin.tvs.app.hint', { versions: versions.join(', ') || '–' }),
        moving.length ? t('admin.tvs.app.moving', { count: moving.length, tvs: formatList(moving.map(isolate)) }) : '',
      ].filter(Boolean).join(' ')}
      actions={
        <>
          <Button
            disabled={busy}
            title={t('admin.tvs.idle.title')}
            onClick={updateIdle}
          >
            {t('admin.tvs.idle')}
          </Button>
          <Button disabled={busy} onClick={updateAll}>{t('admin.tvs.updateAll')}</Button>
          <FileButton disabled={busy} accept=".apk,application/vnd.android.package-archive" label={t('admin.tvs.apkFile')} onFile={upload}>
            {t('admin.tvs.upload')}
          </FileButton>
        </>
      }
    >
      {queued.length > 0 && (
        <p className="hda-dim hda-small">{t('admin.tvs.waitingToUpdate', { rooms: formatList(queued.map((room) => isolate(roomLabel(room)))) })}</p>
      )}
      <Status status={status} />
    </Section>
  );
}

/**
 * The house's order of the home screen's rows (#315): every TV that has not set its own
 * (on its page, Extras; or on the TV) uses it. Saved as soon as it is picked.
 */
export function HouseRows() {
  const [rows, setRows] = useState<string[] | null>(null);
  const { status, run, busy } = useAction();
  useEffect(() => {
    tvHub.homeRows().then(({ home_rows: loaded }) => setRows(loaded)).catch(() => undefined);
  }, []);
  const pick = (order: string) =>
    run(t('admin.tv.houseRows.saving'), async () => {
      const saved = await tvHub.saveHomeRows(order.split(','));
      setRows(saved.home_rows);
      return t('admin.tv.houseRows.saved');
    });

  return (
    <Section id="tv-home-rows" title={t('admin.tv.houseRows.title')} hint={t('admin.tv.houseRows.hint')}>
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.tv.rows.label')}>
          <Select disabled={busy || !rows} value={rowOrderOf(rows)} onChange={(event) => pick(event.target.value)}>
            {ROW_ORDERS.map((order) => <option key={order} value={order}>{rowOrderName(order)}</option>)}
          </Select>
        </Field>
      </div>
      <Status status={status} />
    </Section>
  );
}

/** What the household says most, said on the screens in the admin's language. */
const PRESETS = ['dinner', 'bedtime', 'leaving', 'kitchen'];

/** A big card with a soft chime on every TV at once (also: script.homeframe_announce in HA, or voice). */
export function Announce({ tvs: _tvs }: { tvs: TvInfo[] }) {
  const [text, setText] = useState('');
  const [room, setRoom] = useState('all');
  const [rooms, setRooms] = useState<RoomInfo[]>([]);
  const { status, run, busy } = useAction();
  // Every screen in a room hears it, walls and TVs alike (backend tv/notes.py).
  useEffect(() => {
    api.listRooms().then(({ rooms: list }) => setRooms(list)).catch(() => undefined);
  }, []);

  const send = (words: string) =>
    run(t('admin.tvs.announcing'), async () => {
      const result = await tvHub.announce(words, [room]);
      setText('');
      // A wall with no screen connected missed it: said, not counted (#393).
      const offline = result.offline?.length ?? 0;
      const count = (result.sent?.length ?? 0) + (result.walls?.length ?? 0) - offline;
      const shown = count ? t('admin.tvs.shownOn', { count }) : t('admin.tvs.noScreen');
      return offline ? `${shown}. ${t('admin.tvs.offlineMissed', { count: offline })}` : shown;
    });

  return (
    <Section
      id="tv-announce"
      title={t('admin.tvs.announce.title')}
      hint={t('admin.tvs.announce.hint')}
    >
      <div className="hda-chips">
        {PRESETS.map((preset) => (
          <Button key={preset} size="tiny" disabled={busy} onClick={() => send(t(`admin.tvs.preset.${preset}`))}>
            {t(`admin.tvs.preset.${preset}`)}
          </Button>
        ))}
      </div>
      <form
        className="hda-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) send(text.trim());
        }}
      >
        <Input
          className="hda-grow w-auto flex-[1_1_14rem]"
          value={text}
          placeholder={t('admin.tvs.announce.placeholder')}
          aria-label={t('admin.tvs.announce.label')}
          onChange={(event) => setText(event.target.value)}
        />
        <Select className="w-auto min-w-36" aria-label={t('admin.tvs.announce.where')} value={room} onChange={(event) => setRoom(event.target.value)}>
          <option value="all">{t('admin.tvs.announce.every')}</option>
          {rooms.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.name}</option>
          ))}
        </Select>
        <Button type="submit" variant="primary" disabled={!text.trim() || busy}>{t('admin.tvs.announce')}</Button>
      </form>
      <Status status={status} />
    </Section>
  );
}

