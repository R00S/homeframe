/**
 * Every board's and every screen's night, in one list (#332).
 *
 * Night is decided in three places by design: the house (its sleep state,
 * cameras at night, Design → Look), each board (when it goes darker and
 * whether it has a night screen) and each screen (its night hours and what
 * it does then). This is where they are read together, on the house's Night
 * section, each line in plain words with a link to where it is changed. The
 * board's line is the board editor's own summary (Appearance.tsx
 * `nightSummary`), so the two always say the same thing.
 *
 * With two screens or more each has a tick box, and the ticked ones take the
 * same night hours at once (screen/BulkScreens.tsx): one bedtime for the whole
 * house is Tick all and one set of hours (the Dec 27 review; the Screens list
 * keeps its tick boxes for past `MANY`, lib/listTools.ts).
 */

import { useEffect, useState } from 'react';

import { api, type PanelInfo } from '../api';
import type { Dashboard } from '../types';
import { isWindowBoard } from '../lib/boards';
import { formatTime } from '../../src/core/format.js';
import { t } from '../../src/core/i18n.js';
import { nightSummary } from '../lib/night';
import { EntityName } from './EntityPicker';
import { BulkScreens, TickScreen } from './screen/BulkScreens';

/** "22:00" in the house's clock: 10:00 PM, or 22:00. */
function clock(value: string): string {
  const [hours, minutes] = value.split(':').map(Number);
  const when = new Date();
  when.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return formatTime(when, { house: true });
}

const LIST = 'm-0 grid list-none gap-0 p-0';
const ROW = 'flex flex-wrap items-baseline gap-x-sm gap-y-3xs border-b border-rule py-xs last:border-b-0';

function ScreenNight({ panel }: { panel: PanelInfo }) {
  const screen = panel.screen;
  const follows = screen?.night_follows;
  const hours = screen?.night_start && screen?.night_end;
  if (!follows && !hours) return <span className="text-ink-2">{t('admin.nightHome.noHours')}</span>;
  return (
    <span className="text-ink-2">
      {follows
        ? <>{t('admin.nightHome.follows')} <EntityName id={follows} /></>
        : t('admin.nightHome.hours', { from: clock(screen!.night_start!), until: clock(screen!.night_end!) })}
      {' · '}
      {t('admin.nightHome.atNight', { what: t(`admin.screen.nightMode.${screen?.night_mode ?? 'off'}`) })}
    </span>
  );
}

export function NightOverview() {
  const [boards, setBoards] = useState<Dashboard[] | null>(null);
  const [panels, setPanels] = useState<PanelInfo[] | null>(null);
  const readPanels = (live: () => boolean = () => true) => {
    Promise.resolve().then(() => api.listPanels())
      .then(({ panels: list }) => { if (live()) setPanels(list); })
      .catch(() => { if (live()) setPanels((current) => current ?? []); });
  };

  useEffect(() => {
    let live = true;
    // Through a promise, so a read that fails says "no boards" rather than throwing.
    Promise.resolve().then(() => api.listDashboards())
      .then(({ dashboards }) => Promise.all(dashboards.filter(isWindowBoard)
        .map((board) => api.getDashboard(board.id).catch(() => null))))
      .then((list) => { if (live) setBoards(list.filter((board): board is Dashboard => board !== null)); })
      .catch(() => { if (live) setBoards([]); });
    readPanels(() => live);
    return () => { live = false; };
  }, []);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const ticking = (panels?.length ?? 0) > 1;

  return (
    <div className="grid gap-md" data-night-overview="">
      <div className="grid gap-2xs">
        <h3 className="hda-cap m-0">{t('admin.nightHome.boards')}</h3>
        <p className="m-0 text-xs text-ink-2">{t('admin.nightHome.boardsHint')}</p>
        {boards === null ? <p className="hda-empty m-0">{t('admin.nightHome.loading')}</p>
          : boards.length === 0 ? <p className="m-0 text-sm text-ink-2">{t('admin.nightHome.noBoards')}</p> : (
            <ul className={LIST}>
              {boards.map((board) => (
                <li key={board.id} className={ROW} data-night-board={board.id}>
                  <b dir="auto">{board.name}</b>
                  <span className="min-w-0 flex-[1_1_20rem] text-ink-2">{nightSummary(board.night_mode, board.phases ?? undefined)}</span>
                  <a className="hda-btn hda-btn--sm" href={`#/design/board/${encodeURIComponent(board.id)}`}
                    aria-label={t('admin.nightHome.changeBoard', { name: board.name })}>
                    {t('admin.nightHome.change')}
                  </a>
                </li>
              ))}
            </ul>
          )}
      </div>
      <div className="grid gap-2xs">
        <h3 className="hda-cap m-0">{t('admin.nightHome.screens')}</h3>
        <p className="m-0 text-xs text-ink-2">{t('admin.nightHome.screensHint')}</p>
        {panels === null ? <p className="hda-empty m-0">{t('admin.nightHome.loading')}</p>
          : panels.length === 0 ? <p className="m-0 text-sm text-ink-2">{t('admin.nightHome.noScreens')}</p> : (
            <>
            {ticking ? <BulkScreens panels={panels} ticked={ticked} onTicked={setTicked} onApplied={() => readPanels()} only="night" /> : null}
            <ul className={LIST}>
              {panels.map((panel) => (
                <li key={panel.id} className={ROW} data-night-screen={panel.id}>
                  {ticking ? <TickScreen panel={panel} ticked={ticked.has(panel.id)} onTick={(on) => setTicked((current) => {
                    const next = new Set(current);
                    if (on) next.add(panel.id);
                    else next.delete(panel.id);
                    return next;
                  })} /> : null}
                  <b dir="auto">{panel.name}</b>
                  <span className="min-w-0 flex-[1_1_20rem]"><ScreenNight panel={panel} /></span>
                  <a className="hda-btn hda-btn--sm" href={`#/screens/panel/${encodeURIComponent(panel.id)}`}
                    aria-label={t('admin.nightHome.changeScreen', { name: panel.name })}>
                    {t('admin.nightHome.change')}
                  </a>
                </li>
              ))}
            </ul>
            </>
          )}
      </div>
    </div>
  );
}
