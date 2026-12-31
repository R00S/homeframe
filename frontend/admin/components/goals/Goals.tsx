/**
 * "What do you want your home to do?" (outside review, Dec 29): seven
 * outcomes instead of a list of 95 features. Each says what it needs before
 * anybody says yes, turns on the features behind it, walks through only what
 * is still missing (features/TurnOn.tsx, the same forms as Settings →
 * Connections) and ends with a try that puts something real on the open
 * screens now (the doorbell rings; the others: api/admin_test.py `test_goal`).
 * "See everything" is the whole
 * list (Features).
 *
 * Nothing here holds a list of its own beyond which features an outcome is
 * made of: their names, needs and states are the registry's
 * (backend/homeframe/features/registry.yaml, through /api/features), as the
 * Features page reads them. The goals follow docs/INSTALL-PATHS.md "By goal".
 */

import { useCallback, useEffect, useState } from 'react';

import { api, type ApiError } from '../../api';
import type { FeatureCatalog, FeatureInfo } from '../../api/features';
import type { MomentsOverview } from '../../api/moments';
import { Button, Chip, Status } from '../ui/ad';
import { TurnOn } from '../features/TurnOn';
import { featureById, isStandalone, refreshFeatures, useFeatures } from '../features/useFeatures';
import { formatList, t } from '../../../src/core/i18n.js';

export type GoalId = 'door' | 'kids' | 'calendar' | 'photos' | 'music' | 'cameras' | 'tv';

export interface Goal {
  id: GoalId;
  /** The features it turns on, those it builds on first; the last is the one walked through. */
  features: string[];
  /** Where it is set up, beside its try (the try itself puts something on the screens: api/admin_test.py `test_goal`). */
  tryHref?: string;
  /** Needs Home Assistant: left out of a house without it. */
  needsHa?: boolean;
}

/** The seven, in the order they are asked. */
export const GOALS: Goal[] = [
  { id: 'door', features: [], needsHa: true },
  { id: 'kids', features: ['chores', 'kids'], tryHref: '#/household/chores' },
  { id: 'calendar', features: ['calendar'], tryHref: '#/screens' },
  { id: 'photos', features: ['photos'], tryHref: '#/design/pictures' },
  { id: 'music', features: ['music'], tryHref: '#/screens' },
  { id: 'cameras', features: ['cameras'], tryHref: '#/design' },
  { id: 'tv', features: ['tv_app'], tryHref: '#/screens/add' },
];

/** What a goal's state is read from: the feature catalog and, for the door, the doorbells found. */
export interface GoalFacts {
  catalog: FeatureCatalog | null;
  /** /api/moments: the doorbells Home Assistant has, and whether the doorbell moment is on. */
  moments?: MomentsOverview | null;
}

/** Working: everything it is made of is on and has what it needs. */
export function goalWorking(goal: Goal, { catalog, moments }: GoalFacts): boolean {
  if (goal.id === 'door') return Boolean(moments?.settings.doorbell && moments.doorbells.length > 0);
  if (goal.id === 'photos') {
    // Photos are always on; working once the house's own are there (Immich), not the samples.
    return Boolean(catalog?.dependencies.some((dep) => dep.id === 'immich' && dep.state === 'working'));
  }
  const parts = goal.features.map((id) => featureById(catalog, id));
  return parts.length > 0 && parts.every((feature) => feature?.enabled && feature.state === 'ready');
}

/** The goals this house can have: not one that needs Home Assistant in a house without it. */
export function goalsFor(catalog: FeatureCatalog | null): Goal[] {
  const standalone = isStandalone(catalog);
  return GOALS.filter((goal) => !(standalone && goal.needsHa)
    && goal.features.every((id) => !catalog || featureById(catalog, id)));
}

/** The doorbells found, read once per card list. */
export function useMoments(): [MomentsOverview | null | undefined, () => void] {
  const [moments, setMoments] = useState<MomentsOverview | null | undefined>(undefined);
  const load = useCallback(() => {
    Promise.resolve().then(() => api.moments()).then(setMoments, () => setMoments(null));
  }, []);
  useEffect(load, [load]);
  return [moments, load];
}

type Feedback = { tone: 'ok' | 'error' | 'busy'; message: string } | null;

/** One outcome: what it needs, Set it up, the walk-through, and its try. */
export function GoalCard({ goal, moments, onMoments }: {
  goal: Goal;
  moments: MomentsOverview | null | undefined;
  /** Read the doorbells again (Check again). */
  onMoments: () => void;
}) {
  const catalog = useFeatures();
  const [walking, setWalking] = useState(false);
  const [status, setStatus] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const working = goalWorking(goal, { catalog, moments });
  const main: FeatureInfo | undefined = featureById(catalog, goal.features.at(-1) ?? '');
  const off = goal.features.map((id) => featureById(catalog, id)).filter((feature): feature is FeatureInfo => Boolean(feature && !feature.enabled));
  const title = t(`admin.goals.${goal.id}.title`);

  async function setUp() {
    if (!off.length) { setWalking(true); return; }
    setBusy(true);
    setStatus({ tone: 'busy', message: t('admin.goals.turningOn', { name: title }) });
    try {
      for (const feature of off) await api.switchFeature(feature.id, true);
      await refreshFeatures();
      setWalking(true);
      setStatus(null);
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  /** The goal's own try: its sheet, camera, photo or chip on the open screens, now. */
  async function tryOnScreens() {
    if (goal.id === 'door') return;
    setBusy(true);
    setStatus({ tone: 'busy', message: t('admin.goals.trying') });
    try {
      const result = await api.tryGoal(goal.id);
      const reached = result.screens.length + result.tvs.length;
      setStatus({ tone: 'ok', message: reached ? t('admin.goals.tried', { count: reached }) : t('admin.goals.triedNobody') });
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  async function ring() {
    setBusy(true);
    setStatus({ tone: 'busy', message: t('admin.goals.door.ringing') });
    try {
      const result = await api.testDoorbell({ silent: false, tvs: false });
      const reached = result.rang + (result.tvs?.length ?? 0);
      setStatus({ tone: 'ok', message: reached ? t('admin.goals.door.rang', { count: reached }) : t('admin.goals.door.rangNobody') });
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  const doorbells = moments?.doorbells ?? [];
  const tryIt = (
    <div className="grid gap-xs" data-goal-try="">
      <p className="m-0 text-sm"><strong>{t('admin.goals.tryLabel')}</strong>{' '}{t(`admin.goals.${goal.id}.try`)}</p>
      <div className="flex flex-wrap gap-xs">
        {goal.id === 'door' ? (
          <Button size="sm" variant="primary" state={busy ? 'loading' : 'idle'} disabled={busy} onClick={() => void ring()}>
            {t('admin.goals.door.tryAction')}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="primary" state={busy ? 'loading' : 'idle'} disabled={busy} onClick={() => void tryOnScreens()}
              data-goal-try-now="">
              {t(`admin.goals.${goal.id}.tryAction`)}
            </Button>
            {goal.tryHref ? <a className="hda-btn hda-btn--sm hda-btn--quiet" href={goal.tryHref}>{t('admin.goals.tryPage')}</a> : null}
          </>
        )}
      </div>
    </div>
  );

  return (
    <li className="grid gap-sm border-b border-rule py-sm last:border-b-0" aria-label={title} data-goal={goal.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        <span className="font-semibold">{title}</span>
        <Chip tone={working ? 'ok' : 'idle'}>{t(working ? 'admin.goals.state.working' : 'admin.goals.state.notYet')}</Chip>
      </div>
      {/* What it needs, said before anybody says yes. */}
      <p className="m-0 text-sm text-ink-2">{t(`admin.goals.${goal.id}.needs`)}</p>
      {working ? tryIt : goal.id === 'door' ? (
        <div className="grid gap-xs">
          <p className="m-0 text-sm">
            {moments === undefined ? t('admin.goals.door.looking')
              : doorbells.length === 0 ? t('admin.goals.door.none')
                : t('admin.goals.door.off', { names: formatList(doorbells.map((bell) => bell.name)) })}
          </p>
          <div className="flex flex-wrap gap-xs">
            {doorbells.length > 0 ? (
              <a className="hda-btn hda-btn--sm hda-btn--primary" href="#/automations/moments">{t('admin.goals.door.turnOn')}</a>
            ) : (
              <Button size="sm" onClick={onMoments}>{t('admin.goals.checkAgain')}</Button>
            )}
          </div>
        </div>
      ) : goal.id === 'photos' ? tryIt : walking && main ? (
        <TurnOn feature={main} onClose={() => setWalking(false)} />
      ) : (
        <div className="flex flex-wrap gap-xs">
          <Button size="sm" variant="primary" state={busy ? 'loading' : 'idle'} disabled={busy || !main} onClick={() => void setUp()}>
            {t('admin.goals.setUp')}
          </Button>
        </div>
      )}
      <Status status={status} />
    </li>
  );
}

/** The seven, and "See everything". */
export function Goals({ onSeeEverything }: { onSeeEverything?: () => void }) {
  const catalog = useFeatures();
  const [moments, reload] = useMoments();
  const goals = goalsFor(catalog);
  return (
    <section className="hda-surface hda-surface--inset grid gap-sm" aria-labelledby="goals-title" data-goals="">
      <div className="grid gap-3xs">
        <h2 className="hda-h3 m-0" id="goals-title">{t('admin.goals.ask')}</h2>
        <p className="m-0 text-sm text-ink-2">{t('admin.goals.hint')}</p>
      </div>
      <ul className="m-0 grid list-none p-0">
        {goals.map((goal) => <GoalCard key={goal.id} goal={goal} moments={moments} onMoments={reload} />)}
      </ul>
      <div>
        {onSeeEverything ? (
          <Button size="sm" variant="quiet" onClick={onSeeEverything}>{t('admin.goals.seeEverything')}</Button>
        ) : (
          <a className="hda-btn hda-btn--sm hda-btn--quiet" href="#/features">{t('admin.goals.seeEverything')}</a>
        )}
      </div>
    </section>
  );
}
