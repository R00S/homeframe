"""The house-wide rule actions, the numeric trigger, the decision history, and
the camera rule through the API — what the admin's newer presets are built on.

Each preset shape is checked end to end here: the rule the admin saves fires
on the edge it names and reaches the screens it says, through the same
outputs a real house uses (house alerts, notes, the morning brief).
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from homeframe.models.panel import Panel, Room
from homeframe.models.rules import ContextRule
from homeframe.rules.engine import RuleEngine
from homeframe.storage.json_store import JsonStore
from homeframe.storage.panels import PanelStore
from tests.doubles.icu_en import says_its_english
from tests.integration.test_rules import FakeStates, RecordingBus


class Outputs:
    def __init__(self) -> None:
        self.alerts: list[tuple[str, dict]] = []
        self.notes: list[tuple[str, list[str], float]] = []
        self.mornings: list[list[str]] = []

    def alert(self, key, **fields):
        self.alerts.append((key, fields))
        return fields["rooms"]

    def note(self, text, rooms, hours):
        self.notes.append((text, rooms, hours))
        return rooms

    def morning(self, rooms):
        self.mornings.append(rooms)
        return []


@pytest.fixture
def panels(tmp_path) -> PanelStore:
    store = PanelStore(JsonStore(tmp_path / "store"))
    store.save(Panel(id="hall-wall", name="Hall", room_id="hall"))
    store.save_room(Room(id="hall", name="Hall", occupancy_sources=["binary_sensor.hall_motion"]))
    store.save_room(Room(id="loft", name="Loft", occupancy_sources=["binary_sensor.loft_motion"]))
    return store


async def engine_for(states, panels, rules):
    engine = RuleEngine(states, panels, RecordingBus())
    outputs = Outputs()
    engine.attach_outputs(outputs)
    await engine.start(rules)
    return engine, outputs


def shape(**fields) -> ContextRule:
    base = {"id": "shape", "name": "Shape", "scope": {"kind": "global"}, "cooldown": 0}
    return ContextRule.model_validate({**base, **fields})


# --- door or garage open after dark -> an alert --------------------------------------


async def test_a_door_open_after_dark_raises_an_alert(panels) -> None:
    states = FakeStates({"cover.garage": "closed", "sun.sun": "below_horizon"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "cover.garage", "to": "open"},
        conditions=[{"type": "entity_state", "entity_id": "sun.sun", "state": "below_horizon"}],
        action={"type": "house_alert", "title": "Left open after dark", "kind": "info",
                "seconds": 900},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("cover.garage", "open")
    key, fields = outputs.alerts[-1]
    assert key == "rule-shape"
    assert (fields["title"], fields["rooms"], fields["seconds"]) == (
        "Left open after dark", ["all"], 900)
    entry = engine.history.recent("shape")[0]
    assert entry["reason"] == "alert raised: every screen"
    # Its words for the admin's language say the same (#332).
    assert entry["reason_id"] == "admin.engine.reason.house"
    says_its_english("engine", entry["reason"], entry["reason_id"], entry["params"])
    await engine.stop()


async def test_in_daylight_it_holds_back_and_says_why(panels) -> None:
    states = FakeStates({"cover.garage": "closed", "sun.sun": "above_horizon"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "cover.garage", "to": "open"},
        conditions=[{"type": "entity_state", "entity_id": "sun.sun", "state": "below_horizon"}],
        action={"type": "house_alert", "title": "Left open after dark"},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("cover.garage", "open")
    assert outputs.alerts == []
    latest = engine.history.recent("shape")[0]
    assert (latest["outcome"], latest["reason"]) == ("skipped", "a condition was not met")
    await engine.stop()


# --- pet outside too long -> an alert, after it has held ----------------------------------


async def test_on_for_minutes_raises_an_alert_only_if_it_held(panels) -> None:
    states = FakeStates({"binary_sensor.pet_outside": "off"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "binary_sensor.pet_outside", "to": "on",
                 "for_seconds": 0.05},
        action={"type": "house_alert", "title": "Still outside", "kind": "dogs"},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("binary_sensor.pet_outside", "on")
    states.change("binary_sensor.pet_outside", "off")
    await asyncio.sleep(0.1)
    assert outputs.alerts == [], "in again before the time was up"
    states.change("binary_sensor.pet_outside", "on")
    await asyncio.sleep(0.1)
    assert outputs.alerts[-1][1]["kind"] == "dogs"
    await engine.stop()


# --- appliance finished -> a note on every screen ------------------------------------------


async def test_power_dropping_below_the_line_is_one_note(panels) -> None:
    states = FakeStates({"sensor.washer_power": "300"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "sensor.washer_power", "below": 5},
        action={"type": "note", "message": "The washer is done", "hours": 2},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("sensor.washer_power", "120")
    assert outputs.notes == []
    states.change("sensor.washer_power", "2.5")
    states.change("sensor.washer_power", "1.0")  # still under: not a second crossing
    assert outputs.notes == [("The washer is done", ["all"], 2)]
    states.change("sensor.washer_power", "unavailable")
    states.change("sensor.washer_power", "0.5")  # unknown before counts as not under
    assert len(outputs.notes) == 2
    await engine.stop()


async def test_a_value_rising_above_the_line_is_one_note(panels) -> None:
    states = FakeStates({"sensor.freezer_temperature": "-18"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "sensor.freezer_temperature", "above": -10},
        action={"type": "note", "message": "The freezer is warming", "hours": 2},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("sensor.freezer_temperature", "-12")
    assert outputs.notes == []
    states.change("sensor.freezer_temperature", "-8")
    states.change("sensor.freezer_temperature", "-5")  # still over: not a second crossing
    assert outputs.notes == [("The freezer is warming", ["all"], 2)]
    states.change("sensor.freezer_temperature", "-15")
    states.change("sensor.freezer_temperature", "-9")
    assert len(outputs.notes) == 2
    await engine.stop()


def test_a_trigger_is_below_or_above_never_both() -> None:
    with pytest.raises(ValueError):
        shape(trigger={"type": "entity_state", "entity_id": "sensor.x", "below": 1, "above": 5},
              action={"type": "morning_brief"})


async def test_several_ticked_screens_are_each_reached(panels) -> None:
    panels.save(Panel(id="loft-wall", name="Loft", room_id="loft"))
    panels.save(Panel(id="den-wall", name="Den", room_id="den"))
    states = FakeStates({"binary_sensor.door": "off"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "binary_sensor.door", "to": "on"},
        action={"type": "note", "message": "Door"},
        scope={"kind": "panel", "panel_ids": ["hall-wall", "loft-wall", "gone"]},
    )
    assert rule.scope.panels == ["hall-wall", "loft-wall", "gone"]
    engine, outputs = await engine_for(states, panels, [rule])
    assert [p.id for p in engine._resolve_targets(rule)] == ["hall-wall", "loft-wall"]
    states.change("binary_sensor.door", "on")
    assert outputs.notes == [("Door", ["hall", "loft"], 4)]
    await engine.stop()


def test_a_screen_scope_needs_a_screen() -> None:
    with pytest.raises(ValueError):
        shape(trigger={"type": "entity_state", "entity_id": "sensor.x", "to": "on"},
              action={"type": "morning_brief"}, scope={"kind": "panel", "panel_ids": []})


async def test_a_state_sensor_going_idle_is_a_note_too(panels) -> None:
    states = FakeStates({"sensor.dryer_state": "running"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "sensor.dryer_state", "to": "idle"},
        action={"type": "note", "message": "The dryer is done"},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("sensor.dryer_state", "idle")
    assert outputs.notes == [("The dryer is done", ["all"], 4)]
    await engine.stop()


# --- first person up -> the morning brief ----------------------------------------------------


async def test_the_first_one_up_brings_the_morning_brief_once(panels) -> None:
    states = FakeStates({"input_select.sleep": "asleep"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "input_select.sleep", "to": "awake"},
        action={"type": "morning_brief"},
        cooldown=12 * 3600,
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("input_select.sleep", "awake")
    states.change("input_select.sleep", "asleep")
    states.change("input_select.sleep", "awake")
    assert outputs.mornings == [["all"]]
    assert engine.history.recent("shape")[0]["reason"] == "it fired moments ago (cooldown)"
    await engine.stop()


async def test_the_room_in_use_scope_names_only_occupied_rooms(panels) -> None:
    states = FakeStates({"binary_sensor.hall_motion": "on", "binary_sensor.loft_motion": "off",
                         "input_boolean.x": "off"})
    rule = shape(
        trigger={"type": "entity_state", "entity_id": "input_boolean.x", "to": "on"},
        action={"type": "note", "message": "Hello"},
        scope={"kind": "occupied-room"},
    )
    engine, outputs = await engine_for(states, panels, [rule])
    states.change("input_boolean.x", "on")
    assert outputs.notes[-1][1] == ["hall"]
    states.change("binary_sensor.hall_motion", "off")
    states.change("input_boolean.x", "off")
    states.change("input_boolean.x", "on")
    assert engine.history.recent("shape")[0]["reason"] == "nobody is in a room it covers"
    await engine.stop()


@pytest.mark.parametrize("action", [
    {"type": "house_alert"},
    {"type": "note"},
])
def test_a_house_action_without_its_words_is_refused(action) -> None:
    with pytest.raises(ValueError):
        shape(trigger={"type": "entity_state", "entity_id": "a.b", "to": "on"}, action=action)


# --- the outputs themselves -----------------------------------------------------------------


def test_the_morning_brief_wakes_the_walls_and_asks_the_tvs(panels) -> None:
    from homeframe.rules.outputs import HouseOutputs

    sent, forced = [], []
    ctx = SimpleNamespace(
        panels=panels,
        house=SimpleNamespace(send_tvs=lambda message, rooms: sent.append((message, rooms))),
        screens=SimpleNamespace(force=lambda panel_id, target, source: forced.append(
            (panel_id, target, source))),
    )
    assert HouseOutputs(ctx).morning(["hall"]) == ["hall-wall"]
    assert sent == [({"action": "show_morning", "data": {}}, ["hall"])]
    assert forced == [("hall-wall", "awake", "rule")]
    HouseOutputs(ctx).morning(["all"])
    assert sent[-1][1] is None


# --- through the API --------------------------------------------------------------------------


def camera_body(**watch) -> dict:
    return {
        "id": "visitors", "name": "Visitors",
        "trigger": {"type": "frigate"}, "action": {"type": "camera_alert"},
        "scope": {"kind": "occupied-room"}, "cooldown": 60,
        "camera": {"cameras": ["path_cam"], "verify": "ai", "ai_provider": "vision", **watch},
    }


def test_a_camera_rule_round_trips_and_loads(admin_client, app) -> None:
    saved = admin_client.put("/api/rules/visitors", json=camera_body(
        show_instead={"gate_cam": "path_cam"}, pause_while="input_boolean.guests"))
    assert saved.status_code == 200, saved.text
    body = admin_client.get("/api/rules/visitors").json()
    assert body["camera"]["show_instead"] == {"gate_cam": "path_cam"}
    assert body["camera"]["labels"] == ["person", "package"]
    ctx = app.state.ctx
    assert [r.id for r in ctx.camera_rules._rules] == ["visitors"]  # noqa: SLF001


@pytest.mark.adversarial
def test_a_camera_rule_without_its_settings_is_refused(admin_client) -> None:
    body = camera_body()
    body.pop("camera")
    assert admin_client.put("/api/rules/visitors", json=body).status_code == 422
    bad = camera_body(notify_service="shell_command.x")
    assert admin_client.put("/api/rules/visitors", json=bad).status_code == 422


def test_the_history_explains_each_decision(admin_client, app) -> None:
    admin_client.put("/api/rules/visitors", json=camera_body())
    tested = admin_client.post("/api/rules/visitors/test").json()
    # No Frigate connected here: the Test still runs the targeting (and its
    # history), but says the rule cannot fire for real and what it needs.
    assert tested["ok"] is False and tested["panels_reached"] == 0
    assert tested["missing"] == "frigate" and tested["message"].startswith("Needs Frigate")
    history = admin_client.get("/api/rules/visitors/history").json()["history"]
    assert history[0]["reason"] == "test: nobody is in a room with a screen on"
    recent = admin_client.get("/api/rules/status").json()["recent"]
    assert recent[0]["rule_id"] == "visitors"
    assert admin_client.get("/api/rules/nope/history").status_code == 404
    admin_client.delete("/api/rules/visitors")
    assert app.state.ctx.engine.history.recent("visitors") == []
