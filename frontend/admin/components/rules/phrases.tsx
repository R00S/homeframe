import type { ReactNode } from 'react';

import { Id } from '../ui/ad';
import type { ContextRule, DashboardSummary, PanelInfo, RoomInfo } from '../../api';
import { FIRES, cameraOf, isCameraRule, isGameTrigger, kindOf, labelInSentence } from './model';
import { isolate } from '../../../src/core/format.js';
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
  const panel = panels.find((p) => p.id === scope.panel_id)?.name ?? scope.panel_id;
  return panel ? isolate(panel) : t('admin.ruleWords.on.aScreen');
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
  const lands = below
    ? sentence('admin.ruleWords.when.below', { entity, value: <b>{trigger.below}</b> })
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
