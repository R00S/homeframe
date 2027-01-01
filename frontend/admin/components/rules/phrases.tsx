import type { ReactNode } from 'react';

import { Id } from '../ui/ad';
import type { ContextRule, DashboardSummary, PanelInfo, RoomInfo, RuleCondition } from '../../api';
import { FIRES, cameraOf, isCameraRule, isGameTrigger, kindOf, labelInSentence } from './model';
import { formatTime, isolate } from '../../../src/core/format.js';
import { formatList, t } from '../../../src/core/i18n.js';
import { sentence } from '../../lib/sentence';

// --- plain-language read-out -------------------------------------------------
//
// Each phrase is one catalog sentence with its names and values as
// placeholders (admin.ruleWords.*), so a language puts them in its own order:
// "drops below 5" reads "unter 5 fällt" in German. They stand alone in the
// list's columns, and inside the assistant's "when …, …, on …" (automation).

export function actionPhrase(rule: ContextRule, boards: DashboardSummary[]): string {
  const action = rule.action;
  if (isCameraRule(rule)) return t('admin.ruleWords.do.cameraWherePeople');
  switch (kindOf(action)) {
    case 'popup_camera': {
      const camera = cameraOf(action);
      return camera ? t('admin.ruleWords.do.camera', { camera }) : t('admin.ruleWords.do.aCamera');
    }
    case 'wake':
      return t('admin.ruleWords.do.wake');
    case 'switch_board': {
      const name = boards.find((b) => b.id === action.dashboard_id)?.name ?? action.dashboard_id;
      return name ? t('admin.ruleWords.do.switchTo', { board: name }) : t('admin.ruleWords.do.switch');
    }
    case 'night_screen':
      return t('admin.ruleWords.do.night');
    case 'go_dark':
      return t('admin.ruleWords.do.dark');
    case 'message':
      return action.message ? t('admin.ruleWords.do.say', { message: action.message }) : t('admin.ruleWords.do.message');
    case 'alert':
      return action.title || action.message
        ? t('admin.ruleWords.do.alertSaying', { title: action.title || action.message })
        : t('admin.ruleWords.do.alert');
    case 'note':
      return action.message ? t('admin.ruleWords.do.noteSaying', { message: action.message }) : t('admin.ruleWords.do.note');
    case 'morning':
      return t('admin.ruleWords.do.morning');
    default:
      return action.type;
  }
}

export function scopePhrase(rule: ContextRule, rooms: RoomInfo[], panels: PanelInfo[]): string {
  const scope = rule.scope;
  if (isCameraRule(rule)) return t('admin.ruleWords.on.roomsInUse');
  if (scope.kind === 'global') return t('admin.ruleWords.on.every');
  if (scope.kind === 'occupied-room') return t('admin.ruleWords.on.roomInUse');
  if (scope.kind === 'room') {
    const room = rooms.find((r) => r.id === scope.room_id)?.name ?? scope.room_id;
    return room ? t('admin.ruleWords.on.room', { room }) : t('admin.ruleWords.on.aRoom');
  }
  const ids = screensOf(rule);
  if (!ids.length) return t('admin.ruleWords.on.aScreen');
  return formatList(ids.map((id) => isolate(panels.find((p) => p.id === id)?.name ?? id)));
}

/** Every screen a `panel` scope names: `panel_id`, then the ticked `panel_ids`. */
export function screensOf(rule: Pick<ContextRule, 'scope'>): string[] {
  const scope = rule.scope;
  return [...new Set([...(scope.panel_id ? [scope.panel_id] : []), ...(scope.panel_ids ?? [])])];
}

/** "22:00" in the house's clock: 10:00 PM, or 22:00. */
export function clockWords(value: string): string {
  const [hours, minutes] = value.split(':').map(Number);
  const when = new Date();
  when.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  return formatTime(when, { house: true });
}

/** The sun's two states, said as the household would ("after dark"). */
const SUN: Record<string, string> = { below_horizon: 'dark', above_horizon: 'daylight' };

/** One "only when" gate in words (#390: "after dark" was invisible in the list). */
export function conditionPhrase(
  condition: RuleCondition, rooms: RoomInfo[] = [], names: Record<string, string> = {},
): string {
  const roomName = (id?: string | null) => rooms.find((r) => r.id === id)?.name ?? id ?? '';
  const entity = (id?: string | null) => names[id ?? ''] ?? id ?? '';
  switch (condition.type) {
    case 'time_window':
      return t('admin.ruleWords.if.between', {
        from: clockWords(condition.after || '00:00'), until: clockWords(condition.before || '00:00'),
      });
    case 'panel_awake':
      return t('admin.ruleWords.if.awake');
    case 'room_occupied':
      return condition.room_id
        ? t('admin.ruleWords.if.roomInUse', { room: roomName(condition.room_id) })
        : t('admin.ruleWords.if.aRoomInUse');
    case 'person_in_room':
      return condition.room_id === 'away'
        ? t('admin.ruleWords.if.away', { person: entity(condition.entity_id) })
        : t('admin.ruleWords.if.inRoom', { person: entity(condition.entity_id), room: roomName(condition.room_id) });
    default: {
      if (!condition.entity_id) return t('admin.ruleWords.if.nothing');
      const not = condition.state_not !== undefined && condition.state_not !== null;
      const value = (not ? condition.state_not : condition.state) ?? '';
      if (condition.entity_id === 'sun.sun' && SUN[value]) {
        const dark = SUN[value] === 'dark';
        return t(dark !== not ? 'admin.ruleWords.if.dark' : 'admin.ruleWords.if.daylight');
      }
      return t(not ? 'admin.ruleWords.if.isNot' : 'admin.ruleWords.if.is', {
        entity: entity(condition.entity_id), value,
      });
    }
  }
}

/** A rule's gates as one line, "only when after dark and …", or null when it has none. */
export function conditionsPhrase(
  rule: Pick<ContextRule, 'conditions'>, rooms: RoomInfo[] = [], names: Record<string, string> = {},
  skip: (condition: RuleCondition) => boolean = () => false,
): string | null {
  const shown = (rule.conditions ?? []).filter((c) => !skip(c));
  if (!shown.length) return null;
  return t('admin.ruleWords.if.onlyWhen', { gates: formatList(shown.map((c) => conditionPhrase(c, rooms, names))) });
}

/** The trigger as the row reads it — the entity as an identifier, the value in ink. */
export function triggerPhrase(rule: ContextRule): ReactNode {
  const trigger = rule.trigger;
  if (isCameraRule(rule)) {
    const cameras = rule.camera?.cameras ?? [];
    const labels = (rule.camera?.labels ?? []).map(labelInSentence);
    const what = labels.length
      ? formatList(labels, { type: 'disjunction' })
      : t('admin.ruleWords.when.something');
    return cameras.length ? (
      sentence('admin.ruleWords.when.cameraSees', { what, cameras: <Id>{cameras.map(isolate).join(', ')}</Id> })
    ) : (
      <span className="hda-dim">{t('admin.ruleWords.when.noCamera')}</span>
    );
  }
  if (isGameTrigger(trigger.type)) {
    // A console's game (#342): "Minecraft starts on ps5", "a game stops on any console".
    const where = trigger.console ? <Id>{isolate(trigger.console)}</Id> : t('admin.ruleWords.when.anyConsole');
    const stops = trigger.type === 'game_stopped';
    return trigger.game
      ? sentence(stops ? 'admin.ruleWords.when.gameNamedStops' : 'admin.ruleWords.when.gameNamedStarts', { game: <b>{trigger.game}</b>, console: where })
      : sentence(stops ? 'admin.ruleWords.when.gameStops' : 'admin.ruleWords.when.gameStarts', { console: where });
  }
  if (!FIRES.has(trigger.type)) {
    return <span className="hda-dim">{t('admin.ruleWords.when.notRun', { type: trigger.type })}</span>;
  }
  if (!trigger.entity_id) {
    return <span className="hda-dim">{t('admin.ruleWords.when.nothing')}</span>;
  }
  const entity = <Id>{trigger.entity_id}</Id>;
  const below = trigger.below !== undefined && trigger.below !== null;
  const above = trigger.above !== undefined && trigger.above !== null;
  const lands = below
    ? sentence('admin.ruleWords.when.below', { entity, value: <b>{trigger.below}</b> })
    : above
    ? sentence('admin.ruleWords.when.above', { entity, value: <b>{trigger.above}</b> })
    : trigger.to
      ? sentence(trigger.type === 'entity_state' ? 'admin.ruleWords.when.becomes' : 'admin.ruleWords.when.is', {
        entity, value: <b>{trigger.to}</b>,
      })
      : sentence('admin.ruleWords.when.changes', { entity });
  if (!trigger.for_seconds) return lands;
  return sentence('admin.ruleWords.when.held', {
    trigger: <>{lands}</>,
    held: <span className="hda-dim">{t('admin.ruleWords.when.forSeconds', { seconds: trigger.for_seconds })}</span>,
  });
}

/** A summary column: one line while the table has room, wrapping when narrow. */
export const PHRASE = 'min-[1101px]:whitespace-nowrap';
