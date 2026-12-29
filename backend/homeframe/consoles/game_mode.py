"""Game mode for one TV (#342): when a console in its room turns on, a scene;
when it stops, the room as it was.

The setting is the TV's config's `game_mode` (edited on the admin's TV page),
off until a person turns it on:

    game_mode: {
      enabled: bool,
      consoles: [],        # console ids (console time's, consoles/model.py); []: any
                           # console in this TV's room
      lights: [],          # light.* dimmed while a game is on
      brightness: 20,      # percent they are dimmed to; 0 turns them off
      input: "",           # an HDMI switch: select.* / input_select.* (its option),
                           # or media_player.* (its source)
      input_option: "",    # the option or source to set
      hold_alerts: true,   # non-urgent alerts wait off this TV until the game stops
    }

**What was there before** (`take`): each light that is on, with its
brightness and color as Home Assistant says them, and the switch's option. A
light that is off is left off; game mode never turns one on.

**Undone** (`restore_calls`): each thing is put back only when it is still as
game mode left it. A lamp somebody turned up mid-game, or a switch somebody
moved to the cable box, is theirs: left as it is. Nothing is guessed: a light
whose brightness was not known is turned back on as it was, no more.

This module only decides; consoles/playing.py calls Home Assistant.
"""

from __future__ import annotations

from typing import Any

from homeframe.core.errors import Invalid
from homeframe.ha.entity_ids import valid_entity_id

KEY = "game_mode"
INPUT_DOMAINS = ("select", "input_select", "media_player")
#: A light's brightness counts as "as game mode left it" within this much (0-255):
#: a dimmer rounds what it was told.
BRIGHTNESS_SLACK = 6
_MAX_LIST = 16
_MAX_TEXT = 120
#: The color a light was in, by its color mode, as `light.turn_on` takes it back.
_COLOR_FIELDS = {
    "color_temp": ("color_temp_kelvin",),
    "hs": ("hs_color",),
    "rgb": ("rgb_color",),
    "rgbw": ("rgbw_color",),
    "rgbww": ("rgbww_color",),
    "xy": ("xy_color",),
}

DEFAULT: dict[str, Any] = {
    "enabled": False,
    "consoles": [],
    "lights": [],
    "brightness": 20,
    "input": "",
    "input_option": "",
    "hold_alerts": True,
}


# --- the setting ---------------------------------------------------------------------


def _text(value: Any, field: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise Invalid(f"game_mode.{field} must be text")
    return value.strip()[:_MAX_TEXT]


def clean(value: Any) -> dict[str, Any] | None:
    """The `game_mode` setting as stored; None takes it away. Invalid for a wrong shape."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise Invalid("game_mode must be an object")
    for flag in ("enabled", "hold_alerts"):
        if flag in value and not isinstance(value[flag], bool):
            raise Invalid(f"game_mode.{flag} must be true or false")
    consoles = value.get("consoles") or []
    if not isinstance(consoles, list) or not all(isinstance(c, str) for c in consoles):
        raise Invalid("game_mode.consoles must be a list of console ids")
    consoles = list(dict.fromkeys(c.strip() for c in consoles if c.strip()))[:_MAX_LIST]
    lights = value.get("lights") or []
    if not isinstance(lights, list) or not all(
            isinstance(e, str) and e.startswith("light.") and valid_entity_id(e) for e in lights):
        raise Invalid("game_mode.lights must be a list of light.* entities")
    if len(lights) > _MAX_LIST:
        raise Invalid(f"game_mode.lights: at most {_MAX_LIST}")
    brightness = value.get("brightness", DEFAULT["brightness"])
    if isinstance(brightness, bool) or not isinstance(brightness, int | float) \
            or not 0 <= brightness <= 100:
        raise Invalid("game_mode.brightness must be a percent from 0 to 100")
    entity = _text(value.get("input"), "input")
    if entity and (not valid_entity_id(entity) or entity.split(".", 1)[0] not in INPUT_DOMAINS):
        raise Invalid("game_mode.input must be a select, an input_select or a media player")
    option = _text(value.get("input_option"), "input_option")
    if entity and not option:
        raise Invalid("game_mode.input_option: pick the input the console is on")
    return {
        "enabled": value.get("enabled", False),
        "consoles": consoles,
        "lights": list(dict.fromkeys(lights)),
        "brightness": int(round(brightness)),
        "input": entity,
        "input_option": option if entity else "",
        "hold_alerts": value.get("hold_alerts", True),
    }


def setting_of(cfg: dict[str, Any]) -> dict[str, Any] | None:
    """A TV config's setting when it is on, else None."""
    raw = cfg.get(KEY) if isinstance(cfg, dict) else None
    if not isinstance(raw, dict) or raw.get("enabled") is not True:
        return None
    return {**DEFAULT, **raw}


def covers(setting: dict[str, Any], tv_room: str, console: Any) -> bool:
    """Whether this TV's game mode is for `console`: one it names, or (naming
    none) any console in the TV's room."""
    named = setting.get("consoles") or []
    if named:
        return console.id in named
    return bool(tv_room) and console.room == tv_room


# --- the scene -----------------------------------------------------------------------


def _attrs(state: dict[str, Any] | None) -> dict[str, Any]:
    return (state or {}).get("attributes") or {} if isinstance(state, dict) else {}


def _input_value(entity: str, state: dict[str, Any] | None) -> str:
    if not isinstance(state, dict):
        return ""
    if entity.startswith("media_player."):
        return str(_attrs(state).get("source") or "")
    value = str(state.get("state") or "")
    return "" if value in ("unknown", "unavailable") else value


def _raw_brightness(percent: int) -> int:
    return max(1, min(255, round(percent * 255 / 100)))


def take(setting: dict[str, Any], state_of: Any) -> dict[str, Any]:
    """What is there now, before the scene: each light that is on (its
    brightness and color), and the switch's option. `state_of(entity)` is
    Home Assistant's full state, or None."""
    lights: dict[str, dict[str, Any]] = {}
    for entity in setting.get("lights") or []:
        state = state_of(entity)
        if not isinstance(state, dict) or state.get("state") != "on":
            continue
        attributes = _attrs(state)
        was: dict[str, Any] = {}
        if isinstance(attributes.get("brightness"), int | float):
            was["brightness"] = int(attributes["brightness"])
        mode = str(attributes.get("color_mode") or "")
        for field in _COLOR_FIELDS.get(mode, ()):
            if attributes.get(field) is not None:
                was[field] = attributes[field]
        lights[entity] = was
    entity = setting.get("input") or ""
    return {
        "lights": lights,
        "brightness": int(setting.get("brightness") or 0),
        "input": entity,
        "input_was": _input_value(entity, state_of(entity)) if entity else "",
        "input_set": setting.get("input_option") or "",
    }


def scene_calls(scene: dict[str, Any]) -> list[tuple[str, str, dict[str, Any], dict[str, Any]]]:
    """(domain, service, data, target) that make the scene from what `take` kept."""
    calls: list[tuple[str, str, dict[str, Any], dict[str, Any]]] = []
    percent = int(scene.get("brightness") or 0)
    for entity in scene.get("lights") or {}:
        if percent <= 0:
            calls.append(("light", "turn_off", {}, {"entity_id": entity}))
        else:
            calls.append(("light", "turn_on", {"brightness_pct": percent}, {"entity_id": entity}))
    entity, option = scene.get("input") or "", scene.get("input_set") or ""
    if entity and option and scene.get("input_was") != option:
        calls.append(_input_call(entity, option))
    return calls


def _input_call(entity: str, option: str) -> tuple[str, str, dict[str, Any], dict[str, Any]]:
    domain = entity.split(".", 1)[0]
    if domain == "media_player":
        return ("media_player", "select_source", {"source": option}, {"entity_id": entity})
    return (domain, "select_option", {"option": option}, {"entity_id": entity})


def still_ours(entity: str, scene: dict[str, Any], state: dict[str, Any] | None) -> bool:
    """Whether a light is still as the scene left it (nobody changed it since)."""
    if not isinstance(state, dict):
        return False
    percent = int(scene.get("brightness") or 0)
    if percent <= 0:
        return state.get("state") == "off"
    if state.get("state") != "on":
        return False
    now = _attrs(state).get("brightness")
    if not isinstance(now, int | float):
        return True  # a light with no brightness to read: on, as it was left
    return abs(int(now) - _raw_brightness(percent)) <= BRIGHTNESS_SLACK


def restore_calls(scene: dict[str, Any], state_of: Any) -> tuple[list[tuple], list[str]]:
    """(the calls that put back what was there, what was left as somebody set it)."""
    calls: list[tuple] = []
    left: list[str] = []
    for entity, was in (scene.get("lights") or {}).items():
        if not still_ours(entity, scene, state_of(entity)):
            left.append(entity)
            continue
        calls.append(("light", "turn_on", dict(was or {}), {"entity_id": entity}))
    entity = scene.get("input") or ""
    was, ours = scene.get("input_was") or "", scene.get("input_set") or ""
    if entity and was and was != ours:
        if _input_value(entity, state_of(entity)) == ours:
            calls.append(_input_call(entity, was))
        else:
            left.append(entity)
    return calls, left
