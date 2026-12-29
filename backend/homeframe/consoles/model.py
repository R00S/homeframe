"""A console the admin set up for console time (#341): what tells it is on,
who plays it, and what happens when their time is up.

Stock consoles only, read through whatever Home Assistant already has for
them: a PlayStation or Xbox `media_player`, or a smart plug's switch or its
power sensor. Nothing here talks to a console itself.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from homeframe.chores.model import ITEM_ID_PATTERN
from homeframe.ha.entity_ids import valid_entity_id

#: The ledger's kind for console minutes (allowance/model.py KINDS).
KIND = "console"

#: What "on" can be read from.
WATCH_DOMAINS = frozenset({"media_player", "switch", "binary_sensor", "sensor", "input_boolean"})
#: What the end-of-time action may turn off: a plug, the console's own player
#: (an Xbox goes to sleep through `media_player.turn_off`), or its remote (the
#: Xbox integration's `remote`, whose `turn_off` is the console's own).
OFF_DOMAINS = frozenset({"switch", "media_player", "remote"})

#: A media player in one of these is not being played.
NOT_PLAYING = frozenset({"off", "standby", "unavailable", "unknown", ""})
#: A power sensor at or above this many watts is a console that is on, unless
#: the admin says otherwise (a console in rest mode draws a few watts).
DEFAULT_WATTS = 20.0

#: "limit": the console's own parental controls (#367), through their Home
#: Assistant integration: a Nintendo Switch's "Max screentime today" number
#: (Nintendo Switch Parental Controls) set to 0, which with its "Suspend
#: software" switch on puts the game to rest the console's own way.
Action = Literal["none", "turn_off", "script", "limit"]
#: What each action may name.
ACTION_DOMAINS: dict[str, frozenset[str]] = {
    "turn_off": OFF_DOMAINS, "script": frozenset({"script"}), "limit": frozenset({"number"}),
}
ACTION_ERRORS = {
    "turn_off": "pick a plug or player to turn off",
    "script": "pick a script to run",
    "limit": "pick the console's screen-time limit (a number)",
}


class Console(BaseModel):
    id: str = Field(pattern=ITEM_ID_PATTERN)
    name: str = Field(min_length=1, max_length=40)
    # What says it is in use: a media player (on), a switch (on), or a power
    # sensor (at or above `watts`).
    entity_id: str
    watts: float | None = Field(default=None, ge=0.5, le=2000)
    # The room whose walls and TVs get the heads-up; "" is only the phone.
    room: str = Field(default="", max_length=64)
    # Who plays it unless someone says otherwise on the chart ("" nobody:
    # nothing counts until a kid is picked).
    player: str = Field(default="", pattern=r"^(|[a-z0-9][a-z0-9_]{0,96})$")
    # When the time is up: nothing more than the heads-up (the default), turn
    # off `action_entity` (a plug, the console's player or remote), run a
    # script, or set the console's own screen-time limit to 0 ("limit").
    action: Action = "none"
    action_entity: str = ""
    active: bool = True
    # Where the game's name is read (game mode and playing now, #342): ""
    # the console's own entity (a PlayStation or Xbox media player's
    # `media_title`), or another one, such as Steam's sensor (its `game`).
    game_entity: str = ""

    @field_validator("game_entity")
    @classmethod
    def _game_from(cls, value: str) -> str:
        value = (value or "").strip()
        if value and not valid_entity_id(value):
            raise ValueError("pick the entity that names the game")
        return value

    @field_validator("entity_id")
    @classmethod
    def _watched(cls, value: str) -> str:
        if not valid_entity_id(value) or value.split(".", 1)[0] not in WATCH_DOMAINS:
            raise ValueError("pick a media player, switch or power sensor")
        return value

    @model_validator(mode="after")
    def _action(self) -> Console:
        if self.action == "none":
            self.action_entity = ""
            return self
        entity = self.action_entity
        domain = entity.split(".", 1)[0] if "." in entity else ""
        if not valid_entity_id(entity) or domain not in ACTION_DOMAINS[self.action]:
            raise ValueError(ACTION_ERRORS[self.action])
        return self

    def in_use(self, state: str | None) -> bool:
        """Whether its entity's state says somebody is playing."""
        value = (state or "").strip().lower()
        if self.entity_id.startswith("media_player."):
            return value not in NOT_PLAYING
        if self.entity_id.startswith("sensor."):
            try:
                return float(value) >= (self.watts or DEFAULT_WATTS)
            except ValueError:
                return False
        return value == "on"


#: A game's name, in the attributes integrations use for it, first found first:
#: a media player's (the PlayStation and Xbox ones), Steam's, the PS5 MQTT bridge's.
GAME_ATTRIBUTES = ("media_title", "game", "title_name")
#: States that are a console's, not a game's (a sensor whose state is the game).
NOT_A_GAME = NOT_PLAYING | {"on", "off", "idle", "playing", "paused", "online", "offline",
                            "away", "busy", "snooze", "home", "none", "rest", "standby"}


def game_of(state: dict | None) -> str:
    """The game an entity's state names, or "": an attribute that names it,
    else the state itself when it is not a console's own word or a number."""
    if not isinstance(state, dict):
        return ""
    attributes = state.get("attributes") or {}
    for name in GAME_ATTRIBUTES:
        value = attributes.get(name)
        if isinstance(value, str) and value.strip():
            return value.strip()[:120]
    entity = str(state.get("entity_id") or "")
    value = str(state.get("state") or "").strip()
    if entity.startswith("media_player.") or value.lower() in NOT_A_GAME:
        return ""
    try:
        float(value)
        return ""
    except ValueError:
        return value[:120]


class ConsoleSetup(BaseModel):
    consoles: list[Console] = Field(default_factory=list, max_length=16)

    @field_validator("consoles")
    @classmethod
    def _one_each(cls, value: list[Console]) -> list[Console]:
        ids = [c.id for c in value]
        if len(set(ids)) != len(ids):
            raise ValueError("each console needs its own id")
        return value
