/**
 * Features (ADMIN-UX-PLAN §16.2): everything Homeframe can do, opt in.
 *
 * The core is always on. Recommended and optional features are off until
 * somebody turns them on, and each says what it needs: every dependency with
 * its state, one plain sentence and its help article. Turning one off takes
 * it out of the admin's nav and the screens; turning it back on restores it.
 * The data is the registry (backend/homeframe/features/registry.yaml), read
 * through /api/features; this page holds no list of its own.
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react';

import { api, ApiError } from '../../api';
import type { FeatureInfo, Tier } from '../../api/features';
import { HelpLink } from '../help/HelpSheet';
import { Section } from '../Shell';
import { Button, Chip, Empty, Input, Status, Switch, Skeleton } from '../ui/ad';
import { BetaBadge, BetaNote } from './BetaBadge';
import { inSentence, NeedLine } from './DependencyBadge';
import { featureName, featureSummary, featureWhere, soloNote } from './names';
import { TurnOn } from './TurnOn';
import { hiddenStandalone, isStandalone, refreshFeatures, useFeatures } from './useFeatures';
import { hasMessage, t } from '../../../src/core/i18n.js';
import { answers } from '../../lib/wordMatch';
import { useAdminWords } from '../../hooks/useAdminWords';
import { betaShown, setShowBeta, useShowBeta } from '../../lib/showBeta';
import { Goals } from '../goals/Goals';

/** `#/features/goals`: Features with "What do you want your home to do?" open. */
export const GOALS_FOCUS = 'goals';

type Feedback = { tone: 'ok' | 'error' | 'busy'; message: string } | null;

/** The page's three groups (#332): what works, what is on and waits on
 * something, and what is off. A first-time visitor sees at once what they
 * already have and what is left to do. */
export type Group = 'working' | 'setup' | 'off';
const GROUPS: Group[] = ['working', 'setup', 'off'];

const TIER_ORDER: Record<Tier, number> = { recommended: 0, optional: 1, core: 2 };

export function groupOf(feature: Pick<FeatureInfo, 'enabled' | 'state'>): Group {
  if (!feature.enabled) return 'off';
  return feature.state === 'ready' ? 'working' : 'setup';
}

/** Within a group: a problem before a missing piece, then recommended, optional, always on. */
export function groupOrder(a: FeatureInfo, b: FeatureInfo): number {
  const broken = (feature: FeatureInfo) => (feature.state === 'problem' ? 0 : 1);
  return broken(a) - broken(b) || TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
}

/** Three answers, none of them amber for an optional extra the house does not
 * use: it works, it needs something first, or something it needs is broken. */
const STATE_WORD: Record<FeatureInfo['state'], () => { word: string; tone: string }> = {
  ready: () => ({ word: t('admin.features.state.working'), tone: 'ok' }),
  unavailable: () => ({ word: t('admin.features.state.needsSomething'), tone: 'idle' }),
  problem: () => ({ word: t('admin.features.state.problem'), tone: 'alert' }),
};
const readyOff = () => ({ word: t('admin.features.state.ready'), tone: 'ok' });
/** Off and not set up: the house chose not to use it, so nothing to fix. */
const offWord = () => ({ word: t('admin.features.off'), tone: 'idle' });

// Memoized, so flipping one switch or typing in the search redraws the rows that
// changed, not every row (interaction to next paint, December 2026); each row
// hears a language's words arriving itself.
const FeatureRow = memo(function FeatureRow({ feature, onStatus, onFlip, focused, standalone = false }: {
  feature: FeatureInfo; onStatus: (status: Feedback) => void; focused: boolean;
  /** Before the switch flips: the row stays where it is until the page is opened again. */
  onFlip?: (id: string) => void;
  /** A house without Home Assistant: a feature that works with less says what is left. */
  standalone?: boolean;
}) {
  useAdminWords();
  const [open, setOpen] = useState(focused);
  const panelId = `feature-${feature.id}-needs`;
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (!focused) return;
    rowRef.current?.scrollIntoView?.({ block: 'center' });
    // The needs button (its panel is what a link opens), not the Beta badge before it.
    const row = rowRef.current;
    (row?.querySelector<HTMLElement>(`[aria-controls="${panelId}"]`)
      ?? row?.querySelector<HTMLElement>('button:not(.hda-beta)'))?.focus();
  }, [focused, panelId]);
  const [busy, setBusy] = useState(false);
  /** Where the switch was flipped to, shown at once while the server is asked. */
  const [want, setWant] = useState<boolean | null>(null);
  const [betaOpen, setBetaOpen] = useState(false);
  /** Turned on with something still missing: its walk-through is open. */
  const [walking, setWalking] = useState(false);
  const required = feature.needs.filter((need) => need.required);
  const wanted = feature.needs.filter((need) => !need.required);
  const unmet = required.find((need) => !need.satisfied);
  const name = featureName(feature);
  const state = feature.enabled
    ? (STATE_WORD[feature.state] ?? STATE_WORD.unavailable)()
    : feature.state === 'ready' ? readyOff() : offWord();

  async function flip(next: boolean) {
    setBusy(true);
    setWant(next);
    onFlip?.(feature.id);
    onStatus({ tone: 'busy', message: t(next ? 'admin.features.turningOn' : 'admin.features.turningOff', { name }) });
    try {
      await api.switchFeature(feature.id, next);
      await refreshFeatures();
      if (next && unmet) { setWalking(true); setOpen(false); }
      if (!next) setWalking(false);
      onStatus({
        tone: 'ok',
        message: !next
          ? t('admin.features.isOff', { name })
          : unmet
            ? t('admin.features.isOnSetUp', { name, what: inSentence(unmet.dependency) })
            : t('admin.features.isOn', { name }),
      });
    } catch (error) {
      onStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setBusy(false);
      setWant(null);
    }
  }

  return (
    <li ref={rowRef} className="hda-feature" aria-label={name}>
      <div className="hda-feature__row">
        <div className="hda-feature__lead">
          <span className="hda-feature__title">
            <span className="hda-feature__name">{name}</span>
            <BetaBadge feature={feature} open={betaOpen} onToggle={() => setBetaOpen((current) => !current)} />
            {!feature.enabled && feature.tier === 'recommended' ? <Chip tone="accent">{t('admin.features.recommended')}</Chip> : null}
          </span>
          <span className="hda-feature__summary">{featureSummary(feature)}</span>
          {standalone && feature.standalone === 'limited' && feature.standalone_note ? (
            <span className="hda-feature__summary hda-feature__limited">
              {t('admin.solo.feature.limited', { note: soloNote(feature) })}
            </span>
          ) : null}
          <BetaNote feature={feature} open={betaOpen} />
        </div>
        {/* The group's own word ("Working" under Working, "Off" under Off) is not said again. */}
        {(feature.enabled ? feature.state !== 'ready' : feature.state === 'ready') ? (
          <span className={`hda-depstate hda-depstate--${state.tone}`}>{state.word}</span>
        ) : null}
        {feature.needs.length > 0 ? (
          <button
            type="button"
            className="hda-btn hda-btn--quiet hda-btn--sm"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((current) => !current)}
          >
            {open ? t('admin.features.hideNeeds') : t('admin.features.whatItNeeds')}
          </button>
        ) : <span />}
        {feature.tier === 'core' ? (
          <span className="hda-feature__always">{t('admin.features.alwaysOn')}</span>
        ) : (
          <Switch
            checked={want ?? feature.enabled}
            disabled={busy}
            label={t(feature.enabled ? 'admin.features.switchOn' : 'admin.features.switchOff', { name })}
            onChange={(next) => void flip(next)}
          />
        )}
      </div>
      {walking ? <TurnOn feature={feature} onClose={() => setWalking(false)} /> : null}
      {open ? (
        <div className="hda-feature__needs" id={panelId}>
          {required.length > 0 ? (
            <>
              <h3>{t('admin.features.whatYouNeed')}</h3>
              <ul>{required.map((need) => <NeedLine key={need.ids.join('|')} feature={feature.id} need={need} />)}</ul>
            </>
          ) : null}
          {wanted.length > 0 ? (
            <>
              <h3>{t('admin.features.couldAlsoUse')}</h3>
              <ul>{wanted.map((need) => <NeedLine key={need.ids.join('|')} feature={feature.id} need={need} />)}</ul>
            </>
          ) : null}
          <p className="hda-feature__where">
            {feature.where ? <>{t('admin.features.setUpIn', { where: featureWhere(feature) })}{' '}</> : null}
            {feature.help ? <HelpLink article={feature.help}>{t('admin.features.about', { name })}</HelpLink> : null}
          </p>
        </div>
      ) : null}
    </li>
  );
});

/** The everyday words a feature is found by besides its own (`admin.featureWords.<id>`), if it has any. */
function featureWords(id: string): string[] {
  const key = `admin.featureWords.${id}`;
  return hasMessage(key) ? t(key).split(',') : [];
}

/** `focus`: a feature's id from its link (`#/features/<id>`, as Home writes it). */
export function Features({ focus }: { focus?: string } = {}) {
  const catalog = useFeatures();
  const [query, setQuery] = useState('');
  // Beta features wait behind a remembered switch (lib/showBeta.ts); a search finds them anyway.
  const betaOn = useShowBeta();
  // "What do you want your home to do?" (components/goals): seven outcomes
  // instead of the whole list, open when Home's suggestion led here.
  const [goalsOpen, setGoalsOpen] = useState(focus === GOALS_FOCUS);
  const [status, setStatus] = useState<Feedback>(null);
  // A row switched on this visit keeps its group, so it does not jump away
  // from under the pointer with its walk-through open.
  const [kept, setKept] = useState<Record<string, Group>>({});
  const latest = useRef(catalog);
  latest.current = catalog;
  // The same function each draw, so the memoized rows stay as they are.
  const keep = useCallback((id: string) => setKept((current) => {
    const feature = latest.current?.features.find((entry) => entry.id === id);
    return current[id] || !feature ? current : { ...current, [id]: groupOf(feature) };
  }), []);
  const placed = (feature: FeatureInfo) => kept[feature.id] ?? groupOf(feature);

  // Not memoized: a language's words arriving redraws the page (hooks/useAdminWords.ts),
  // and a search matches what the row says as well as the English.
  // A sentence works too ("someone at the door", lib/wordMatch.ts): every
  // word it is a search for is in the row's words or the feature's own
  // (`admin.featureWords.<id>`).
  const needle = query.trim().toLowerCase();
  const offered = (catalog?.features ?? []).filter((feature) => !hiddenStandalone(catalog, feature));
  const betaWaiting = offered.filter((feature) => !betaShown(feature, { on: false, searching: false })).length;
  const shown = offered.filter((feature) => {
    if (!betaShown(feature, { on: betaOn, searching: Boolean(needle) })) return false;
    if (!needle) return true;
    const text = `${featureName(feature)} ${featureSummary(feature)} ${feature.name} ${feature.summary}`;
    return text.toLowerCase().includes(needle) || answers(needle, text, featureWords(feature.id));
  });

  return (
    <>
      {/* The page head names the page; the tools need no heading of their own. */}
      <div className="hda-feature__tools-wrap">
        {catalog === null ? <Skeleton label={t('admin.features.loading')} /> : (
          <>
            <div className="hda-feature__tools">
              <Input
                type="search"
                className="hda-feature__search"
                value={query}
                aria-label={t('admin.features.find')}
                placeholder={t('admin.features.find')}
                onChange={(event) => setQuery(event.target.value)}
              />
              <span className="flex flex-wrap items-center gap-sm">
                <Button
                  size="sm"
                  variant="quiet"
                  aria-expanded={goalsOpen}
                  aria-controls="features-goals"
                  onClick={() => setGoalsOpen((open) => !open)}
                >
                  {t('admin.goals.ask')}
                </Button>
                {betaWaiting > 0 || betaOn ? (
                  <span className="flex items-center gap-xs" data-show-beta="">
                    <span className="text-sm">{t('admin.features.showBeta', { count: betaWaiting })}</span>
                    <Switch checked={betaOn} onChange={setShowBeta} label={t('admin.features.showBeta', { count: betaWaiting })} />
                  </span>
                ) : null}
              </span>
            </div>
            {goalsOpen ? (
              <div id="features-goals">
                <Goals onSeeEverything={() => setGoalsOpen(false)} />
              </div>
            ) : null}
            <Status status={status} />
            {shown.length === 0 ? (
              <Empty nothingToDo>{t('admin.features.noMatch')}</Empty>
            ) : null}
            {!betaOn && !needle && betaWaiting > 0 ? (
              <p className="m-0 text-sm text-ink-2" data-beta-hidden="">{t('admin.features.betaHidden', { count: betaWaiting })}</p>
            ) : null}
          </>
        )}
      </div>
      {catalog !== null && GROUPS.map((group) => {
        const list = shown.filter((feature) => placed(feature) === group).sort(groupOrder);
        if (!list.length) return null;
        return (
          <Section
            key={group}
            id={`features-${group}`}
            title={t(`admin.features.group.${group}`, { count: list.length })}
            hint={t(`admin.features.group.${group}.hint`)}
          >
            <ul className="hda-features">
              {list.map((feature) => <FeatureRow key={feature.id} feature={feature} onStatus={setStatus} onFlip={keep} focused={feature.id === focus} standalone={isStandalone(catalog)} />)}
            </ul>
          </Section>
        );
      })}
    </>
  );
}
