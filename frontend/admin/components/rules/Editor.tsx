import { useEffect, useState, type ReactNode } from 'react';

import { Button, Check, Field, FieldGroup, Id, Input, Note, Segmented, Select } from '../ui/ad';
import type { ContextRule, DashboardSummary, PanelInfo, RoomInfo, RuleAction, RuleScopeKind } from '../../api';
import type { FrigateCamera } from '../../types';
import { isWindowBoard } from '../../lib/boards';
import { EntityPicker } from '../EntityPicker';
import { isOn, useFeatures } from '../features/useFeatures';
import { playingApi, type PlayingConsole } from '../../api/playing';
import { CameraEditor } from './CameraEditor';
import { ConditionRows } from './ConditionRows';
import { RuleHistory } from './RuleHistory';
import { screensOf } from './phrases';
import {
  FIRES,
  actionChoices,
  actionForKind,
  cameraOf,
  emptyCameraWatch,
  isCameraRule,
  isGameTrigger,
  kindOf,
  scopeChoices,
  triggerChoices,
  withCamera,
  type ActionKind,
} from './model';
import { t } from '../../../src/core/i18n.js';
import { sentence } from '../../lib/sentence';

/** The chip icons a house alert can carry (the TVs' and the walls' own set). */
const ALERT_KINDS = ['info', 'camera', 'package', 'laundry', 'dogs', 'timer', 'reminder', 'alarm', 'weather'];

/** What the server accepts as a notify action: blank, or `notify.<name>`. */
const NOTIFY = /^notify\.[a-z0-9_]+$/;

// --- editor ------------------------------------------------------------------

/** A group of the editor: Trigger · Action · Scope · Schedule, each under a rule. */
function Group({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
  return <FieldGroup legend={legend} hint={hint} className="border-t border-rule pt-md">{children}</FieldGroup>;
}

export function Editor({
  rule,
  boards,
  rooms,
  panels,
  cameras,
  onSave,
  onCancel,
  onDelete,
}: {
  rule: ContextRule;
  boards: DashboardSummary[];
  rooms: RoomInfo[];
  panels: PanelInfo[];
  cameras: FrigateCamera[];
  /** Resolves when the save has settled, either way; the editor stays open on failure. */
  onSave: (rule: ContextRule) => Promise<boolean>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = useState<ContextRule>(rule);
  const [saving, setSaving] = useState(false);

  const patch = (fields: Partial<ContextRule>) =>
    setDraft((current) => ({ ...current, ...fields }));
  const patchTrigger = (fields: Partial<ContextRule['trigger']>) =>
    setDraft((current) => ({ ...current, trigger: { ...current.trigger, ...fields } }));
  const patchAction = (next: RuleAction) => setDraft((current) => ({ ...current, action: next }));
  const patchScope = (fields: Partial<ContextRule['scope']>) =>
    setDraft((current) => ({ ...current, scope: { ...current.scope, ...fields } }));

  const kind = kindOf(draft.action);
  const camera = isCameraRule(draft);
  const watch = draft.camera ?? emptyCameraWatch();
  // The shapes the server refuses: switching to a board with no board named,
  // an alert or a note with nothing to say, a notify action that is not one.
  const needsBoard = kind === 'switch_board' && !draft.action.dashboard_id;
  const needsWords =
    (kind === 'alert' && !(draft.action.title || draft.action.message)) ||
    (kind === 'note' && !draft.action.message);
  const badNotify = camera && Boolean(watch.notify_service) && !NOTIFY.test(watch.notify_service ?? '');
  const needsScreen = !camera && draft.scope.kind === 'panel' && screensOf(draft).length === 0;
  const canSave = Boolean(draft.name.trim()) && !needsBoard && !needsWords && !badNotify && !needsScreen && !saving;
  const triggerFires = FIRES.has(draft.trigger.type);
  // A console's game (#342): offered while the feature is on.
  const games = isOn(useFeatures(), 'game_mode');
  const game = isGameTrigger(draft.trigger.type);
  const [consoles, setConsoles] = useState<PlayingConsole[]>([]);
  useEffect(() => {
    if (!games && !game) return undefined;
    let live = true;
    playingApi.consoles().then((got) => live && setConsoles(got.consoles)).catch(() => live && setConsoles([]));
    return () => { live = false; };
  }, [games, game]);
  // A number crossing a line, either way, or a value landing (#390: rises above).
  const edge: 'below' | 'above' | 'becomes' = draft.trigger.below !== undefined && draft.trigger.below !== null
    ? 'below'
    : draft.trigger.above !== undefined && draft.trigger.above !== null ? 'above' : 'becomes';
  // The ticked screens of a `panel` scope (#390: several, not one).
  const ticked = screensOf(draft);
  const tick = (id: string, on: boolean) =>
    patchScope({ panel_id: null, panel_ids: on ? [...ticked.filter((p) => p !== id), id] : ticked.filter((p) => p !== id) });

  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="hda-surface hda-surface--inset grid gap-lg">
      <Field label={t('admin.ruleEditor.name')} hint={t('admin.ruleEditor.name.hint')}>
        <Input
          type="text"
          value={draft.name}
          maxLength={120}
          placeholder={t('admin.ruleEditor.name.placeholder')}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </Field>

      {camera ? (
        // The camera rule asks its own questions, in its own order.
        <CameraEditor
          watch={watch}
          cameras={cameras}
          onChange={(next) => patch({ camera: next })}
        />
      ) : (
      <>
      {/* TRIGGER — the entity and the value it lands on, plus the extra gates. */}
      <Group legend={t('admin.ruleEditor.trigger')} hint={t('admin.ruleEditor.trigger.hint')}>
        {triggerFires ? (
          <Segmented
            label={t('admin.ruleEditor.trigger.kind')}
            value={draft.trigger.type}
            options={triggerChoices(games || game)}
            onChange={(type) => patchTrigger({ type })}
          />
        ) : (
          <Note tone="alert">
            {sentence('admin.ruleEditor.trigger.notRun', { type: <Id>{draft.trigger.type}</Id> })}
          </Note>
        )}
        {game ? (
          <>
            <Field label={t('admin.ruleEditor.game.console')}>
              <Select value={draft.trigger.console ?? ''} onChange={(event) => patchTrigger({ console: event.target.value || null })}>
                <option value="">{t('admin.ruleEditor.game.anyConsole')}</option>
                {draft.trigger.console && !consoles.some((entry) => entry.id === draft.trigger.console)
                  ? <option value={draft.trigger.console}>{draft.trigger.console}</option> : null}
                {consoles.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </Select>
            </Field>
            <Field label={t('admin.ruleEditor.game.game')} hint={t('admin.ruleEditor.game.gameHint')}>
              <Input type="text" value={draft.trigger.game ?? ''} maxLength={120} placeholder={t('admin.ruleEditor.game.gamePlaceholder')}
                onChange={(event) => patchTrigger({ game: event.target.value || null })} />
            </Field>
            <p className="hda-field__hint">{t('admin.ruleEditor.game.words')}</p>
          </>
        ) : (
          <>
        <EntityPicker
          label={t('admin.ruleEditor.watch')}
          value={draft.trigger.entity_id ?? null}
          onChange={(entityId) => patchTrigger({ entity_id: entityId })}
        />
        {!draft.trigger.entity_id ? (
          <p className="hda-field__hint">
            {t('admin.ruleEditor.watch.none')}
          </p>
        ) : null}
        {draft.trigger.type === 'entity_state' ? (
          <Field label={t('admin.ruleEditor.firesWhen')} hint={t('admin.ruleEditor.firesWhenHint')}>
            <Select
              value={edge}
              onChange={(event) => {
                const next = event.target.value;
                patchTrigger(
                  next === 'below' ? { below: draft.trigger.above ?? 5, above: null, to: null }
                    : next === 'above' ? { above: draft.trigger.below ?? 5, below: null, to: null }
                      : { below: null, above: null },
                );
              }}
            >
              <option value="becomes">{t('admin.ruleEditor.firesWhen.becomes')}</option>
              <option value="below">{t('admin.ruleEditor.firesWhen.below')}</option>
              <option value="above">{t('admin.ruleEditor.firesWhen.above')}</option>
            </Select>
          </Field>
        ) : null}
        {edge !== 'becomes' ? (
          <Field
            label={edge === 'below' ? t('admin.ruleEditor.below') : t('admin.ruleEditor.above')}
            hint={edge === 'below' ? t('admin.ruleEditor.below.hint') : t('admin.ruleEditor.above.hint')}
          >
            <Input
              type="number"
              value={(edge === 'below' ? draft.trigger.below : draft.trigger.above) ?? ''}
              onChange={(event) => {
                const value = event.target.value === '' ? 0 : Number(event.target.value);
                patchTrigger(edge === 'below' ? { below: value } : { above: value });
              }}
            />
          </Field>
        ) : (
          <Field
            label={draft.trigger.type === 'entity_state' ? t('admin.ruleEditor.becomes') : t('admin.ruleEditor.is')}
            hint={t('admin.ruleEditor.value.hint')}
          >
            <Input
              type="text"
              mono
              value={draft.trigger.to ?? ''}
              placeholder="on"
              onChange={(event) => patchTrigger({ to: event.target.value || null })}
            />
          </Field>
        )}
          </>
        )}
        <ConditionRows
          conditions={draft.conditions}
          onChange={(conditions) => patch({ conditions })}
        />
      </Group>

      {/* ACTION — a plain verb with only the field it needs. */}
      <Group legend={t('admin.ruleEditor.action')} hint={t('admin.ruleEditor.action.hint')}>
        <Field label={t('admin.ruleEditor.doThis')} hint={t('admin.ruleEditor.doThisHint')}>
          <Select
            value={kind}
            onChange={(event) =>
              patchAction(actionForKind(event.target.value as ActionKind, draft.action))
            }
          >
            {actionChoices().map((choice) => (
              <option key={choice.value} value={choice.value}>{choice.label}</option>
            ))}
          </Select>
        </Field>

        {kind === 'popup_camera' ? (
          cameras.length ? (
            <Field label={t('admin.ruleEditor.whichCamera')} hint={t('admin.ruleEditor.whichCameraHint')}>
              <Select
                value={cameraOf(draft.action)}
                onChange={(event) => patchAction(withCamera(draft.action, event.target.value))}
              >
                <option value="">{t('admin.ruleEditor.pickCamera')}</option>
                {cameras.map((camera) => (
                  <option key={camera.name} value={camera.name}>{camera.name}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <Note>{t('admin.ruleEditor.noCameras')}</Note>
          )
        ) : null}

        {kind === 'switch_board' ? (
          <Field
            label={t('admin.ruleEditor.whichBoard')}
            error={needsBoard ? t('admin.ruleEditor.needsBoard') : undefined}
           hint={t('admin.ruleEditor.whichBoardHint')}>
            <Select
              value={draft.action.dashboard_id ?? ''}
              aria-invalid={needsBoard ? true : undefined}
              onChange={(event) =>
                patchAction({ ...draft.action, dashboard_id: event.target.value || null })
              }
            >
              <option value="">{t('admin.ruleEditor.pickBoard')}</option>
              {/* Window boards only: a retired grid board is one no screen can show. */}
              {boards.filter(isWindowBoard).map((board) => (
                <option key={board.id} value={board.id} disabled={!board.published}>
                  {board.published ? board.name : t('admin.ruleEditor.unpublished', { board: board.name })}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {kind === 'message' ? (
          <Field label={t('admin.ruleEditor.message')} hint={t('admin.ruleEditor.messageHint')}>
            <Input
              type="text"
              value={draft.action.message ?? ''}
              maxLength={200}
              placeholder={t('admin.ruleEditor.message.placeholder')}
              onChange={(event) => patchAction({ ...draft.action, message: event.target.value })}
            />
          </Field>
        ) : null}

        {kind === 'alert' ? (
          <>
            <Field
              label={t('admin.ruleEditor.headline')}
              error={needsWords ? t('admin.ruleEditor.headline.needed') : undefined}
             hint={t('admin.ruleEditor.headlineHint')}>
              <Input
                type="text"
                value={draft.action.title ?? ''}
                maxLength={120}
                placeholder={t('admin.ruleEditor.headline.placeholder')}
                onChange={(event) => patchAction({ ...draft.action, title: event.target.value })}
              />
            </Field>
            <div className="hda-fields hda-fields--three">
              <Field label={t('admin.ruleEditor.lineUnder')} hint={t('admin.ruleEditor.lineUnderHint')}>
                <Input
                  type="text"
                  value={draft.action.message ?? ''}
                  maxLength={200}
                  onChange={(event) => patchAction({ ...draft.action, message: event.target.value })}
                />
              </Field>
              <Field label={t('admin.ruleEditor.icon')} hint={t('admin.ruleEditor.iconHint')}>
                <Select
                  value={draft.action.kind ?? 'info'}
                  onChange={(event) => patchAction({ ...draft.action, kind: event.target.value })}
                >
                  {ALERT_KINDS.map((icon) => <option key={icon} value={icon}>{t(`admin.ruleEditor.icon.${icon}`)}</option>)}
                </Select>
              </Field>
              <Field label={t('admin.ruleEditor.onScreenFor')} hint={t('admin.ruleEditor.onScreenFor.hint')}>
                <Input
                  type="number"
                  min={0}
                  max={86400}
                  value={draft.action.seconds ?? 0}
                  onChange={(event) =>
                    patchAction({ ...draft.action, seconds: Math.max(0, Number(event.target.value) || 0) })
                  }
                />
              </Field>
            </div>
          </>
        ) : null}

        {kind === 'note' ? (
          <div className="hda-fields hda-fields--pair">
            <Field label={t('admin.ruleEditor.note')} error={needsWords ? t('admin.ruleEditor.note.needed') : undefined} hint={t('admin.ruleEditor.noteHint')}>
              <Input
                type="text"
                value={draft.action.message ?? ''}
                maxLength={200}
                placeholder={t('admin.ruleEditor.note.placeholder')}
                onChange={(event) => patchAction({ ...draft.action, message: event.target.value })}
              />
            </Field>
            <Field label={t('admin.ruleEditor.staysFor')} hint={t('admin.ruleEditor.staysFor.hint')}>
              <Input
                type="number"
                min={0}
                max={168}
                value={draft.action.hours ?? 4}
                onChange={(event) =>
                  patchAction({ ...draft.action, hours: Math.min(168, Math.max(0, Number(event.target.value) || 0)) })
                }
              />
            </Field>
          </div>
        ) : null}

        {kind === 'morning' ? (
          <p className="hda-field__hint">
            {t('admin.ruleEditor.morning.hint')}
          </p>
        ) : null}
      </Group>

      {/* SCOPE — in rooms and screens rather than in scope kinds. */}
      <Group legend={t('admin.ruleEditor.scope')} hint={t('admin.ruleEditor.scope.hint')}>
        <Field label={t('admin.ruleEditor.screens')} hint={t('admin.ruleEditor.screensHint')}>
          <Select
            value={draft.scope.kind}
            onChange={(event) =>
              patchScope({ kind: event.target.value as RuleScopeKind, room_id: null, panel_id: null, panel_ids: [] })
            }
          >
            {scopeChoices().map((choice) => (
              <option key={choice.value} value={choice.value}>{choice.label}</option>
            ))}
          </Select>
        </Field>

        {draft.scope.kind === 'room' ? (
          rooms.length ? (
            <Field label={t('admin.ruleEditor.whichRoom')} hint={t('admin.ruleEditor.whichRoomHint')}>
              <Select
                value={draft.scope.room_id ?? ''}
                onChange={(event) => patchScope({ room_id: event.target.value || null })}
              >
                <option value="">{t('admin.ruleEditor.pickRoom')}</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>{room.name}</option>
                ))}
              </Select>
            </Field>
          ) : (
            <Note>{t('admin.ruleEditor.noRooms')}</Note>
          )
        ) : null}

        {draft.scope.kind === 'occupied-room' && rooms.length === 0 ? (
          <Note>{t('admin.ruleEditor.roomInUse.none')}</Note>
        ) : null}

        {draft.scope.kind === 'panel' ? (
          panels.length ? (
            <fieldset className="m-0 grid gap-3xs border-0 p-0" data-rule-screens="">
              <legend className="hda-field__label">{t('admin.ruleEditor.whichScreens')}</legend>
              <span className="hda-field__hint">{t('admin.ruleEditor.whichScreenHint')}</span>
              {panels.map((panel) => (
                <Check
                  key={panel.id}
                  checked={ticked.includes(panel.id)}
                  label={panel.name}
                  onChange={(event) => tick(panel.id, event.target.checked)}
                />
              ))}
              {needsScreen ? <span className="hda-field__error">{t('admin.ruleEditor.needsScreen')}</span> : null}
            </fieldset>
          ) : (
            <Note>{t('admin.ruleEditor.noScreens')}</Note>
          )
        ) : null}
      </Group>
      </>
      )}

      {/* SCHEDULE — when it may fire, how often, and who wins. */}
      <Group legend={t('admin.ruleEditor.schedule')} hint={t('admin.ruleEditor.schedule.hint')}>
        <div className="hda-fields hda-fields--three">
          <Field label={t('admin.ruleEditor.cooldown')} hint={t('admin.ruleEditor.cooldown.hint')}>
            <Input
              type="number"
              min={0}
              max={86400}
              value={draft.cooldown}
              onChange={(event) => patch({ cooldown: Math.max(0, Number(event.target.value) || 0) })}
            />
          </Field>
          {camera ? null : (
            <Field label={t('admin.ruleEditor.holds')} hint={t('admin.ruleEditor.holds.hint')}>
              <Input
                type="number"
                min={0}
                max={86400}
                value={draft.trigger.for_seconds ?? ''}
                onChange={(event) =>
                  patchTrigger({
                    for_seconds: event.target.value ? Math.max(0, Number(event.target.value)) : null,
                  })
                }
              />
            </Field>
          )}
          <Field label={t('admin.ruleEditor.priority')} hint={t('admin.ruleEditor.priority.hint')}>
            <Input
              type="number"
              min={-100}
              max={100}
              value={draft.priority}
              onChange={(event) => patch({ priority: Number(event.target.value) || 0 })}
            />
          </Field>
        </div>

        <Check
          checked={draft.quiet_hours !== null}
          label={t('admin.ruleEditor.quiet')}
          onChange={(event) =>
            patch({
              quiet_hours: event.target.checked
                ? { start: '22:00', end: '07:00', override: false }
                : null,
            })
          }
        />

        {draft.quiet_hours ? (
          /* Two times, then the override on its own line under them. */
          <div className="hda-fields hda-fields--pair items-end">
            <Field label={t('admin.ruleEditor.quietFrom')} hint={t('admin.ruleEditor.quietHint')}>
              <Input
                type="time"
                value={draft.quiet_hours.start}
                onChange={(event) =>
                  patch({ quiet_hours: { ...draft.quiet_hours!, start: event.target.value } })
                }
              />
            </Field>
            <Field label={t('admin.ruleEditor.quietUntil')}>
              <Input
                type="time"
                value={draft.quiet_hours.end}
                onChange={(event) =>
                  patch({ quiet_hours: { ...draft.quiet_hours!, end: event.target.value } })
                }
              />
            </Field>
            <Check
              className="col-span-full"
              checked={draft.quiet_hours.override}
              label={t('admin.ruleEditor.override')}
              onChange={(event) =>
                patch({ quiet_hours: { ...draft.quiet_hours!, override: event.target.checked } })
              }
            />
          </div>
        ) : null}
      </Group>

      {badNotify ? (
        <Note tone="alert">{t('admin.ruleEditor.badNotify')}</Note>
      ) : null}

      {/* What it did lately, for a rule that exists: the reasons, not a log. */}
      {rule.id ? <RuleHistory ruleId={rule.id} /> : null}

      <div className="hda-row gap-xs">
        <Button
          variant="primary"
          disabled={!canSave}
          state={saving ? 'loading' : 'idle'}
          onClick={save}
        >
          {saving ? t('admin.ruleEditor.saving') : t('admin.ruleEditor.save')}
        </Button>
        <Button onClick={onCancel} disabled={saving}>{t('admin.ruleEditor.cancel')}</Button>
        {onDelete ? (
          <Button variant="danger" onClick={onDelete} disabled={saving} className="ms-auto">
            {t('admin.ruleEditor.delete')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
