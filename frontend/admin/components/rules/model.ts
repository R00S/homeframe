/** The rule editor's vocabulary: the plain choices it offers and the helpers that map them to the wire model. */

import type { CameraWatch, ContextRule, RuleAction, RuleScopeKind, RuleTriggerType } from '../../api';
import { t } from '../../../src/core/i18n.js';

/** A choice the editor offers: its wire value, said in the admin's language when it is asked for. */
type Choice<V> = { value: V; label: string };

export type ScreenStatus = { tone: 'ok' | 'error' | 'busy'; message: string } | null;

/**
 * The trigger kinds the engine actually fires on (`rules/engine.py`,
 * `_trigger_matches`): all three are an entity landing on a value. `time` and
 * `event` exist in the model but no code path fires them yet, so offering them
 * here would be a rule that never runs — a rule loaded with one is shown as
 * such rather than silently edited into something else.
 */
const TRIGGERS: RuleTriggerType[] = ['entity_state', 'presence', 'occupancy'];
/** A console's game starting or stopping (#342, backend consoles/playing.py): offered
 *  while Game mode and playing now is on; a rule that has one is still run either way. */
export const GAME_TRIGGERS: RuleTriggerType[] = ['game_started', 'game_stopped'];
export const isGameTrigger = (type: RuleTriggerType) => GAME_TRIGGERS.includes(type);
export const triggerChoices = (games = false): Choice<RuleTriggerType>[] =>
  [...TRIGGERS, ...(games ? GAME_TRIGGERS : [])].map((value) => ({ value, label: t(`admin.ruleWords.trigger.${value}`) }));
export const FIRES: ReadonlySet<RuleTriggerType> = new Set([...TRIGGERS, ...GAME_TRIGGERS]);

/**
 * The action, said as a plain verb rather than as its wire type. Two of these
 * map to the same `set_screensaver` action differing only by mode, which is why
 * the editor keys off this synthetic kind and not off `action.type` directly.
 */
export type ActionKind =
  | 'popup_camera'
  | 'wake'
  | 'switch_board'
  | 'night_screen'
  | 'go_dark'
  | 'message'
  | 'alert'
  | 'note'
  | 'morning';

// An alert goes once to the rooms in scope, on the walls and the TVs alike (rules/outputs.py).
const ACTIONS: ActionKind[] = [
  'popup_camera', 'wake', 'switch_board', 'night_screen', 'go_dark', 'message', 'alert', 'note', 'morning',
];
export const actionChoices = (): Choice<ActionKind>[] =>
  ACTIONS.map((value) => ({ value, label: t(`admin.ruleWords.action.${value}`) }));

const SCOPES: RuleScopeKind[] = ['global', 'occupied-room', 'room', 'panel'];
export const scopeChoices = (): Choice<RuleScopeKind>[] =>
  SCOPES.map((value) => ({ value, label: t(`admin.ruleWords.scope.${value === 'occupied-room' ? 'occupied' : value}`) }));

/** What the plain action select currently reads as, derived from the action. */
export function kindOf(action: RuleAction): ActionKind {
  switch (action.type) {
    case 'popup_widget':
    case 'show_button':
      return 'popup_camera';
    case 'switch_dashboard':
    case 'switch_page':
      return 'switch_board';
    case 'set_screensaver':
      return action.label === 'night' ? 'night_screen' : 'go_dark';
    case 'toast':
      return 'message';
    case 'house_alert':
      return 'alert';
    case 'note':
      return 'note';
    case 'morning_brief':
      return 'morning';
    default:
      return 'wake';
  }
}

/** Rebuild the action for a chosen kind, keeping the sub-fields that carry over. */
export function actionForKind(kind: ActionKind, previous: RuleAction): RuleAction {
  switch (kind) {
    case 'popup_camera':
      return {
        type: 'popup_widget',
        // A whole widget instance, which the panel renders as the popup. The
        // camera key is empty until picked; the shell is enough for the model,
        // which only refuses an empty widget.
        widget: previous.widget ?? { type: 'camera', config: {} },
        duration: previous.duration ?? 45,
        dismiss_on: previous.dismiss_on ?? 'tap',
      };
    case 'wake':
      return { type: 'wake_screen' };
    case 'switch_board':
      return { type: 'switch_dashboard', dashboard_id: previous.dashboard_id ?? null };
    case 'night_screen':
      return { type: 'set_screensaver', label: 'night' };
    case 'go_dark':
      return { type: 'set_screensaver', label: 'black' };
    case 'message':
      return { type: 'toast', message: previous.message ?? '' };
    case 'alert':
      return {
        type: 'house_alert',
        title: previous.title ?? '',
        message: previous.message ?? '',
        kind: previous.kind ?? 'info',
        seconds: previous.seconds ?? 0,
      };
    case 'note':
      return { type: 'note', message: previous.message ?? '', hours: previous.hours ?? 4 };
    case 'morning':
      return { type: 'morning_brief' };
    default:
      return { type: 'wake_screen' };
  }
}

/** The camera name a popup widget points at, wherever it is stored. */
export function cameraOf(action: RuleAction): string {
  const config = (action.widget?.config ?? {}) as Record<string, unknown>;
  return typeof config.camera === 'string' ? config.camera : '';
}

export function withCamera(action: RuleAction, camera: string): RuleAction {
  const widget = (action.widget ?? { type: 'camera', config: {} }) as Record<string, unknown>;
  const config = { ...((widget.config as Record<string, unknown>) ?? {}), camera };
  return { ...action, widget: { ...widget, type: 'camera', config } };
}

/** A blank rule: reacts to nothing until a trigger is pointed at something. */
export function emptyRule(): ContextRule {
  return {
    id: '',
    name: '',
    enabled: true,
    trigger: { type: 'entity_state', entity_id: null, to: null },
    conditions: [],
    action: { type: 'wake_screen' },
    scope: { kind: 'global' },
    priority: 0,
    cooldown: 5,
    quiet_hours: null,
  };
}

/** The camera rule: a Frigate trigger, its own action, and its settings. */
export function isCameraRule(rule: ContextRule): boolean {
  return rule.trigger.type === 'frigate';
}

/** The camera rule's settings as a new one starts: every extra off. */
export function emptyCameraWatch(): CameraWatch {
  return {
    cameras: [],
    labels: ['person', 'package'],
    min_score: 0.8,
    require_zone: true,
    verify: 'frigate',
    ai_provider: null,
    strict_score: 0.85,
    pause_while: null,
    pause_state: 'on',
    show_instead: {},
    skip_known_faces: true,
    face_window_seconds: 90,
    seconds: 120,
    announce_script: null,
    // Said through the house, so in the admin's language; {place} is the server's to
    // fill, quoted in the catalog so `t` keeps it as text.
    announce_message: t('admin.ruleWords.announce'),
    notify_service: null,
    popup_on_walls: false,
  };
}

/** The labels the camera rule offers; Frigate has more, these are the door's. */
export const CAMERA_LABELS = ['person', 'package', 'car', 'dog', 'cat'];
export const cameraLabels = (): Choice<string>[] =>
  CAMERA_LABELS.map((value) => ({ value, label: t(`admin.ruleWords.label.${value}`) }));

/** A Frigate label inside a sentence ("a person"): one it knows by name, or the label as it is. */
export const labelInSentence = (label: string): string =>
  CAMERA_LABELS.includes(label) ? t(`admin.ruleWords.label.${label}.inSentence`) : label;

const VERIFY: CameraWatch['verify'][] = ['off', 'frigate', 'ai'];
export const verifyChoices = (): Choice<CameraWatch['verify']>[] =>
  VERIFY.map((value) => ({ value, label: t(`admin.ruleWords.verify.${value}`) }));
