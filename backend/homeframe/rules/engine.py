"""Reactive context engine — FR-R-1..7.

§6½ puts rule evaluation on the backend, not the panel: "the backend evaluates
rules and pushes directives to the relevant panel(s) over WS; the panel just
executes". That placement is what lets a rule target *"whichever panel is in the
occupied room"* — a panel cannot know that about itself.

The engine subscribes to exactly the entities its rules watch, evaluates on
change, and emits directives. Four behaviors carry the weight, and each exists
because of a specific failure §6½ or the requirements call out:

- **Cooldown** (FR-R-4). A motion sensor that chatters is normal hardware.
  Without a cooldown, "motion → show camera" becomes a strobe.
- **Quiet hours with per-rule override** (FR-R-4). A doorbell at 3am is worth
  waking for; motion is not. That asymmetry is why the override is per-rule
  rather than a global switch.
- **Priority** (FR-R-4). Two rules wanting the same panel at the same instant
  must resolve deterministically, not by evaluation order.
- **Never trapping the panel** (FR-R-5). Every popup directive carries a
  duration and a dismissal contract, constructed here rather than left to the
  panel to remember. The engine emits nothing that can disable input, and
  nothing that suppresses the screensaver.

Rules fire on *transitions*, not on state. Evaluating "is the door open" on
every tick would re-fire for as long as the door stayed open; the engine tracks
the previous value and acts on the edge. A numeric trigger (`below`, `above`) is an
edge too: the washer's power *dropping* under the line, not every reading under it.

Three actions are the house's rather than a panel's — an alert, a note, the
morning brief (rules/outputs.py) — and go once to the scope's rooms. Every
decision, fired or held back, is kept with its reason (rules/history.py) for
the admin. The camera rule (rules/camera.py) is not run here: its trigger is a
Frigate object, not an entity, and it has gates of its own.
"""

from __future__ import annotations

import asyncio
import functools
import time
from datetime import datetime
from typing import Any

from homeframe.core.directives import DirectiveBus
from homeframe.core.logging import get_logger
from homeframe.core.said import Said, and_list
from homeframe.ha.states import StateStore
from homeframe.models.panel import Panel
from homeframe.models.rules import GAME_TRIGGERS, Condition, ContextRule, Trigger
from homeframe.rules.history import RuleHistory
from homeframe.storage.panels import PanelStore

log = get_logger(__name__)

#: The word ids of the reasons a rule fired or held back (rules/history.py).
R = "admin.engine.reason."

# What a `set_screensaver` rule may ask for. Anything else falls back to black,
# which is the safe answer for a typo — a dark panel is never wrong, where a
# lit one at 2am is.
# `photos` joined when the picture-frame mode did — the comment at the
# `set_screensaver` branch tells the story of what happens to a mode that
# exists everywhere but here.
#
# `night` is the same story a third time, and it was the most expensive
# omission of the three. The runtime has rendered the night face since the
# phase system landed — near-black, warm ink, the board's own outlined errand
# buttons — the model has validated `night_buttons` since, and the stylesheet
# carries the whole treatment. A rule asking for it got black: a rule saying
# "after 11pm, show the night screen" produced a dead panel, and the authored
# night face was reachable from nowhere at all. The board-phase night and this
# one are now the same night.
SCREENSAVER_MODES = ("black", "clock", "ambient", "photos", "night")

# Actions that go once to the scope's rooms, not to each panel (rules/outputs.py).
HOUSE_ACTIONS = ("house_alert", "note", "morning_brief")

# How long a room stays "occupied" after its last occupancy signal went off.
# Without this, someone standing still trips the sensor off and a rule aimed at
# the occupied room lands somewhere else mid-interaction.
OCCUPANCY_GRACE_SECONDS = 120.0


class RuleEngine:
    def __init__(
        self,
        states: StateStore,
        panels: PanelStore,
        directives: DirectiveBus,
        *,
        service_caller: Any = None,
    ) -> None:
        self._states = states
        self._panels = panels
        self._directives = directives
        self._services = service_caller
        # The screen scheduler, when one is attached: a rule's screen action
        # goes *through* it so it owns the face. See `attach_screens`.
        self._screens = None
        # The boards and the presence resolver, when attached (`attach_boards`):
        # a switch is checked against the published boards, and held.
        self._dashboards: Any = None
        self._presence: Any = None

        self._rules: list[ContextRule] = []
        # What the engine has actually acquired. Recomputing "what would be
        # watched" instead would make the first load a no-op, because room
        # occupancy sources are watched regardless of rules and so already
        # appear in the recomputed "previous" set.
        self._subscribed: set[str] = set()
        self._unlisten = None
        # rule id → monotonic time it last fired, for cooldown.
        self._last_fired: dict[str, float] = {}
        # entity id → last seen state, so triggers fire on transitions.
        self._previous: dict[str, str | None] = {}
        # panel id → (priority, rule id) currently holding it.
        self._holding: dict[str, tuple[int, str]] = {}
        # rule id → task for `for_seconds` triggers awaiting confirmation.
        self._pending: dict[str, asyncio.Task] = {}
        # In-flight service calls, held so their outcome is retrieved. A
        # fire-and-forget task's exception is lost — a rule refused by the
        # rate limiter looked exactly like a rule that fired.
        self._service_tasks: set[asyncio.Task] = set()
        # Observability for tests and the admin.
        self.fired_count = 0
        self.suppressed_count = 0
        # Every decision with its reason, the camera rule's too (rules/history.py).
        self.history = RuleHistory()
        # The house-wide actions' way out (rules/outputs.py), attached with the
        # context; without it those actions reach nothing.
        self._outputs = None
        # Where is everyone (where/service.py), for the `person_in_room` condition.
        self._where = None

    def attach_outputs(self, outputs) -> None:
        self._outputs = outputs

    def attach_where(self, where) -> None:
        """Where is everyone (where/service.py), for `person_in_room`."""
        self._where = where

    def attach_boards(self, dashboards: Any, presence: Any) -> None:
        """The published boards a switch is checked against, and the resolver
        that keeps a switched wall where the rule sent it."""
        self._dashboards = dashboards
        self._presence = presence

    def attach_screens(self, screens) -> None:
        """Route screen actions through the scheduler, not around it.

        `set_screensaver` used to push `screensaver on` straight onto the bus.
        The scheduler's applied-target cache still read `awake`, so its next
        tick found nothing to do; but the runtime's `shown` echo disagreed
        with that cache, the server re-sent `awake`, and the rule's face was
        undone within a heartbeat. Through `force()` the rule's mode becomes
        the applied target and a held override — the same door the HA switch
        already uses — and the face survives ticks and echoes until a person
        or the night boundary ends it.

        The MQTT switch round trip (`switch.<id>_screensaver` turn_on via HA)
        is dropped on this path: the bridge answers that command with
        `force(idle_mode)`, which would have replaced the rule's mode with
        the panel's default face five hops later.
        """
        self._screens = screens

    # --- lifecycle ---------------------------------------------------------

    async def start(self, rules: list[ContextRule]) -> None:
        await self.set_rules(rules)
        if self._unlisten is None:
            self._unlisten = self._states.listen(self._on_states_changed)

    async def stop(self) -> None:
        if self._unlisten is not None:
            self._unlisten()
            self._unlisten = None
        for task in self._pending.values():
            task.cancel()
        self._pending.clear()
        await self._states.release(self._subscribed)
        self._subscribed = set()

    async def set_rules(self, rules: list[ContextRule]) -> None:
        """Replace the rule set, adjusting the entity subscription to match."""
        self._rules = [rule for rule in rules if rule.enabled]
        wanted = self._watched()

        if wanted - self._subscribed:
            await self._states.acquire(wanted - self._subscribed)
        if self._subscribed - wanted:
            await self._states.release(self._subscribed - wanted)
        self._subscribed = wanted

        # Seed previous values so the first change after a rule loads is a
        # transition rather than looking like one from nothing.
        for entity_id in wanted:
            state = self._states.get(entity_id)
            self._previous.setdefault(entity_id, state.get("state") if state else None)

        log.info("rules_loaded", count=len(self._rules), entities=len(wanted))

    def _watched(self) -> set[str]:
        entities: set[str] = set()
        for rule in self._rules:
            entities |= rule.watched_entities
        for room in self._panels.list_rooms():
            entities |= set(room.occupancy_sources)
        return entities

    # --- evaluation --------------------------------------------------------

    def _on_states_changed(self, changes: dict[str, Any]) -> None:
        """Called from the HA read loop — must not block."""
        for entity_id, state in changes.items():
            new_value = state.get("state") if state else None
            old_value = self._previous.get(entity_id)
            self._previous[entity_id] = new_value
            if new_value == old_value:
                continue
            for rule in self._rules:
                if self._trigger_matches(rule.trigger, entity_id, old_value, new_value):
                    self._schedule(rule)

    def _schedule(self, rule: ContextRule) -> None:
        """Fire now, or after `for_seconds` if the trigger requires it to hold."""
        hold = rule.trigger.for_seconds
        if not hold:
            self.fire(rule)
            return

        existing = self._pending.pop(rule.id, None)
        if existing:
            existing.cancel()

        async def wait_then_fire() -> None:
            try:
                await asyncio.sleep(hold)
                # Re-check: the condition must still hold, or "open for 5
                # minutes" would fire for a door opened and closed immediately.
                if self._trigger_still_true(rule.trigger):
                    self.fire(rule)
            except asyncio.CancelledError:
                pass
            finally:
                self._pending.pop(rule.id, None)

        try:
            self._pending[rule.id] = asyncio.get_running_loop().create_task(wait_then_fire())
        except RuntimeError:
            # No loop (sync test context): fire immediately rather than never.
            self.fire(rule)

    def _trigger_still_true(self, trigger: Trigger) -> bool:
        if not trigger.entity_id:
            return True
        state = self._states.get(trigger.entity_id)
        current = state.get("state") if state else None
        if trigger.below is not None:
            value = _number(current)
            return value is not None and value < trigger.below
        if trigger.above is not None:
            value = _number(current)
            return value is not None and value > trigger.above
        return trigger.to_state is None or current == trigger.to_state

    def _trigger_matches(
        self, trigger: Trigger, entity_id: str, old: str | None, new: str | None
    ) -> bool:
        if trigger.type not in ("entity_state", "presence", "occupancy"):
            return False
        if trigger.entity_id != entity_id:
            return False
        if trigger.below is not None:
            # The crossing: under the line now, and not already under it. An
            # unknown before (a restart, an unavailable plug) is not "under",
            # so the first good reading below the line still counts.
            now_value, was = _number(new), _number(old)
            return now_value is not None and now_value < trigger.below and not (
                was is not None and was < trigger.below
            )
        if trigger.above is not None:
            # The same edge, upward: over the line now, and not already over it.
            now_value, was = _number(new), _number(old)
            return now_value is not None and now_value > trigger.above and not (
                was is not None and was > trigger.above
            )
        if trigger.from_state is not None and old != trigger.from_state:
            return False
        if trigger.to_state is not None and new != trigger.to_state:
            return False
        return True

    def _conditions_met(self, rule: ContextRule) -> bool:
        for condition in rule.conditions:
            if not self._condition_met(condition):
                return False
        return True

    def _condition_met(self, condition: Condition) -> bool:
        if condition.type == "entity_state":
            if not condition.entity_id:
                return True
            state = self._states.get(condition.entity_id)
            value = state.get("state") if state else None
            if condition.state is not None:
                return value == condition.state
            if condition.state_not is not None:
                return value != condition.state_not
            return value is not None

        if condition.type == "room_occupied":
            return bool(condition.room_id) and self._room_is_occupied(condition.room_id)

        if condition.type == "person_in_room":
            # The person (a `person.*`) is where Homeframe places them: a
            # room id, or "away".
            where = self._where
            return bool(
                where is not None and condition.entity_id and condition.room_id
                and where.room_of(condition.entity_id) == condition.room_id
            )

        if condition.type == "panel_awake":
            return True  # resolved per-panel at delivery

        if condition.type == "time_window":
            now = datetime.now().time()
            from homeframe.models.rules import parse_hhmm

            after = parse_hhmm(condition.after) if condition.after else None
            before = parse_hhmm(condition.before) if condition.before else None
            if after and before:
                return after <= now < before if after <= before else (now >= after or now < before)
            if after:
                return now >= after
            if before:
                return now < before
            return True

        return True

    # --- a console's game (#342) ----------------------------------------------

    def game_event(self, kind: str, *, console: str, console_name: str = "", game: str = "",
                   person: str = "", room: str = "") -> int:
        """A game started or stopped on a console (consoles/playing.py): each
        rule with that trigger whose console and game match fires, with the
        console, the game and the player in its words (`{console}`, `{game}`,
        `{person}`) and, for a script, in its data. Returns the rules fired."""
        if kind not in GAME_TRIGGERS:
            return 0
        fields = {"console": console_name or console, "console_id": console, "game": game,
                  "person": person, "room": room}
        fired = 0
        for rule in list(self._rules):
            trigger = rule.trigger
            if trigger.type != kind:
                continue
            if trigger.console and trigger.console != console:
                continue
            if trigger.game and trigger.game.strip().casefold() not in (game or "").casefold():
                continue
            if self.fire(_with_fields(rule, fields)):
                fired += 1
        return fired

    # --- firing ------------------------------------------------------------

    def fire(self, rule: ContextRule) -> int:
        """Evaluate gates and emit directives. Returns panels reached."""
        if not self._conditions_met(rule):
            self.suppressed_count += 1
            self.history.record(
                rule.id, "skipped", Said("a condition was not met", R + "condition"))
            return 0

        now = time.monotonic()
        last = self._last_fired.get(rule.id)
        if last is not None and rule.cooldown and (now - last) < rule.cooldown:
            # FR-R-4: rapid triggers respect cooldown (no flapping).
            self.suppressed_count += 1
            log.debug("rule_cooldown", rule_id=rule.id)
            self.history.record(
                rule.id, "skipped", Said("it fired moments ago (cooldown)", R + "cooldown"))
            return 0

        if self._in_quiet_hours(rule):
            self.suppressed_count += 1
            log.info("rule_suppressed_quiet_hours", rule_id=rule.id)
            self.history.record(rule.id, "skipped", Said("quiet hours", R + "quiet"))
            return 0

        if rule.action.type in HOUSE_ACTIONS:
            return self._fire_house(rule, now)

        if rule.action.type == "switch_dashboard":
            refused = self._board_refused(rule.action)
            if refused is not None:
                # Sent there, a wall would sit on "This board isn't published".
                log.warning("rule_board_refused", rule_id=rule.id,
                            dashboard=rule.action.dashboard_id, page=rule.action.page_id)
                self.history.record(rule.id, "skipped", refused)
                return 0

        targets = self._resolve_targets(rule)
        if not targets:
            self.history.record(rule.id, "skipped", Said("no screen to show it on", R + "noScreen"))
            return 0

        delivered = 0
        for panel in targets:
            if not self._claim(panel.id, rule):
                continue
            delivered += self._emit(panel, rule)

        if delivered:
            self._last_fired[rule.id] = now
            self.fired_count += 1
            log.info(
                "rule_fired",
                rule_id=rule.id,
                action=rule.action.type,
                panels=[panel.id for panel in targets],
            )
            screens = "screen" if delivered == 1 else "screens"
            self.history.record(
                rule.id, "fired",
                Said(f"reached {delivered} {screens}", R + "reached", count=delivered),
                panels=[panel.id for panel in targets],
            )
        else:
            self.history.record(rule.id, "skipped", Said("no screen took it", R + "noneTook"))
        return delivered

    def _fire_house(self, rule: ContextRule, now: float) -> int:
        """An alert, a note or the morning brief, once, for the scope's rooms."""
        rooms = self._scope_rooms(rule)
        if rooms is None:
            self.history.record(
                rule.id, "skipped", Said("nobody is in a room it covers", R + "nobodyInScope"))
            return 0
        if self._outputs is None:
            self.history.record(
                rule.id, "skipped", Said("screens are not connected here", R + "notConnected"))
            return 0
        action = rule.action
        if action.type == "house_alert":
            self._outputs.alert(
                f"rule-{rule.id}",
                title=action.title or action.message or rule.name,
                message=action.message if action.title else "",
                kind=action.kind or "info",
                rooms=rooms,
                seconds=action.seconds or 0,
            )
            what = Said("alert raised", R + "alertRaised")
        elif action.type == "note":
            self._outputs.note(action.message or "", rooms, action.hours or 4)
            what = Said("note added", R + "noteAdded")
        else:
            self._outputs.morning(rooms)
            what = Said("morning brief shown", R + "briefShown")
        self._last_fired[rule.id] = now
        self.fired_count += 1
        where = (
            Said("every screen", R + "everyScreen") if rooms == ["all"]
            else Said(and_list(rooms), R + "rooms", rooms=list(rooms))
        )
        log.info("rule_fired", rule_id=rule.id, action=action.type, rooms=rooms)
        self.history.record(
            rule.id, "fired", Said(f"{what}: {where}", R + "house", what=what, where=where),
            rooms=rooms,
        )
        return 1

    def _scope_rooms(self, rule: ContextRule) -> list[str] | None:
        """The rooms a house-wide action is for; None when the scope is the
        room in use and no room is."""
        scope = rule.scope
        if scope.kind == "room":
            return [scope.room_id or ""]
        if scope.kind == "panel":
            panels = [self._panels.get(panel_id) for panel_id in scope.panels]
            rooms = list(dict.fromkeys(p.room_id for p in panels if p is not None and p.room_id))
            return rooms or ["all"]
        if scope.kind == "occupied-room":
            rooms = [r.id for r in self._panels.list_rooms() if self.room_is_occupied(r.id)]
            return rooms or None
        return ["all"]

    def _in_quiet_hours(self, rule: ContextRule) -> bool:
        quiet = rule.quiet_hours
        if quiet is None or quiet.override:
            return False
        return quiet.contains(datetime.now().time())

    def _claim(self, panel_id: str, rule: ContextRule) -> bool:
        """Higher priority wins a contested panel; equal priority lets the new
        rule through so the most recent event is what you see."""
        held = self._holding.get(panel_id)
        if held is not None and held[0] > rule.priority:
            self.suppressed_count += 1
            return False
        self._holding[panel_id] = (rule.priority, rule.id)
        return True

    def release_panel(self, panel_id: str) -> None:
        """Called when an overlay is dismissed, so the panel is contestable
        again — otherwise one high-priority popup would own it forever."""
        self._holding.pop(panel_id, None)

    # --- targeting (FR-R-3) ------------------------------------------------

    def _resolve_targets(self, rule: ContextRule) -> list[Panel]:
        scope = rule.scope
        if scope.kind == "panel":
            found = [self._panels.get(panel_id) for panel_id in scope.panels]
            return [panel for panel in found if panel is not None]

        if scope.kind == "room":
            return self._panels.panels_in_room(scope.room_id or "")

        if scope.kind == "occupied-room":
            # FR-R-3: with two rooms occupied, the popup appears only on the
            # occupied room's panels — resolved through the panel registry plus
            # a per-room occupancy signal, exactly as §6½ describes.
            targets: list[Panel] = []
            for room in self._panels.list_rooms():
                if self._room_is_occupied(room.id):
                    targets.extend(self._panels.panels_in_room(room.id))
            return targets

        return self._panels.list()

    def room_is_occupied(self, room_id: str) -> bool:
        """Whether any of the room's occupancy sensors says someone is there."""
        return self._room_is_occupied(room_id)

    def _room_is_occupied(self, room_id: str) -> bool:
        room = self._panels.get_room(room_id)
        if room is None or not room.occupancy_sources:
            return False
        for entity_id in room.occupancy_sources:
            state = self._states.get(entity_id)
            if state and str(state.get("state")) in ("on", "home", "detected", "occupied"):
                return True
        return False

    # --- emission ----------------------------------------------------------

    def _board_refused(self, action: Any) -> Said | None:
        """Why a rule may not send walls to this board now: it is not
        published, or has no such page (as the automation API's show_board
        refuses). None when it may, or when no boards are attached."""
        if self._dashboards is None:
            return None
        published = self._dashboards.get_published(action.dashboard_id or "")
        if published is None:
            return Said("its board is not published", R + "boardUnpublished")
        if action.page_id and not any(page.id == action.page_id for page in published.pages):
            return Said("its board has no such page", R + "pageMissing")
        return None

    def _emit(self, panel: Panel, rule: ContextRule) -> int:
        action = rule.action
        bus = self._directives

        if action.type == "switch_dashboard":
            if self._presence is not None:
                # It stays there: the page reconnecting onto it is not sent back.
                self._presence.hold(panel.id, action.dashboard_id or "")
            return bus.switch_dashboard(panel.id, action.dashboard_id or "", action.page_id)

        if action.type == "switch_page":
            return bus.send(
                panel.id, {"type": "switch_page", "page_id": action.page_id, "rule_id": rule.id}
            )

        if action.type == "popup_widget":
            # FR-R-5 is enforced at construction: a popup always carries a
            # duration and a dismissal contract.
            return bus.popup(
                panel.id,
                action.widget or {},
                duration=action.duration,
                dismiss_on=action.dismiss_on,
                rule_id=rule.id,
            )

        if action.type == "show_button":
            return bus.show_button(
                panel.id, action.label or "View", action.widget or {}, rule_id=rule.id
            )

        if action.type == "toast":
            return bus.toast(panel.id, action.message or "")

        if action.type == "dismiss_overlay":
            self.release_panel(panel.id)
            return bus.dismiss(panel.id, rule.id)

        if action.type == "wake_screen":
            if self._screens is not None:
                # A rule's wake reads as a person's: it ends any override and
                # restarts the idle clock, and the scheduler sends both
                # halves itself.
                self._screens.force(panel.id, "awake", source="rule")
                return 1
            # Two halves. The panel cannot wake its own backlight — that is the
            # screen agent's job over MQTT (FR-P-1) — but it *can* leave the
            # screensaver, and doing both means the dashboard is already drawn
            # by the time the backlight comes up rather than a moment after.
            bus.screensaver(panel.id, "off")
            return self._call_service("switch", "turn_on", f"switch.{panel.id}_screen", rule)

        if action.type == "set_screensaver":
            # `ambient` belongs on this list.
            #
            # It was written after the screensaver modes were, and leaving it
            # off meant a rule asking for the resting screen silently got a
            # black one instead — the most-designed screen in the product,
            # unreachable from the one place a user would ask for it. The
            # scheduler could reach it; a rule could not.
            #
            # `night` joined for the same reason and at greater cost: it is the
            # only face with things on it you are meant to press, and until it
            # was listed here nothing anywhere could ask for it.
            mode = action.label if action.label in SCREENSAVER_MODES else "black"
            if self._screens is not None:
                # Through the scheduler, so the face is the applied target and
                # holds against the tick and the runtime's echo.
                self._screens.force(panel.id, mode, source="rule")
                return 1
            bus.screensaver(panel.id, "on", mode=mode)
            return self._call_service(
                "switch", "turn_on", f"switch.{panel.id}_screensaver", rule
            )

        if action.type == "call_service":
            if not action.service or "." not in action.service:
                return 0
            domain, service = action.service.split(".", 1)
            return self._call_service(domain, service, None, rule, action.service_data)

        return 0

    def _call_service(
        self,
        domain: str,
        service: str,
        entity_id: str | None,
        rule: ContextRule,
        data: dict[str, Any] | None = None,
    ) -> int:
        if self._services is None:
            return 0
        target = {"entity_id": entity_id} if entity_id else {}
        coro = self._services.call(
            domain,
            service,
            target=target,
            service_data=data or {},
            caller=f"rule:{rule.id}",
        )
        try:
            task = asyncio.get_running_loop().create_task(coro)
        except RuntimeError:
            coro.close()
            return 0
        self._service_tasks.add(task)
        task.add_done_callback(functools.partial(self._service_done, rule.id))
        return 1

    def _service_done(self, rule_id: str, task: asyncio.Task) -> None:
        self._service_tasks.discard(task)
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            # A `ServiceCallError` — refused before HA, by the limiter or
            # validation. A call HA itself rejected comes back as a result,
            # and the caller has already logged that one.
            log.warning("rule_service_failed", rule=rule_id, error=str(exc))


def _with_fields(rule: ContextRule, fields: dict[str, str]) -> ContextRule:
    """The rule with a game's fields in its words, and in a script's data. A
    plain replacement, never a template: a game's name is only text."""

    def said(text: str | None) -> str | None:
        if not text:
            return text
        for name in ("console", "game", "person"):
            text = text.replace("{" + name + "}", fields.get(name) or "")
        return text

    action = rule.action
    update: dict[str, Any] = {key: said(getattr(action, key))
                              for key in ("title", "message", "label")}
    if action.type == "call_service" and (action.service or "").startswith("script."):
        update["service_data"] = {**fields, **action.service_data}
    return rule.model_copy(update={"action": action.model_copy(update=update)})


def _number(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
