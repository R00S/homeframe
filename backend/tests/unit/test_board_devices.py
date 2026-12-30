"""Published boards that use a device Home Assistant no longer has (#357,
core/board_devices.py): which board, where on it, which device; and nothing
said while Home Assistant cannot be asked."""

from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any

from homeframe.core.board_devices import BoardDevices, find
from homeframe.models.dashboard import Dashboard
from tests.doubles.boards import window_board


class _Registry:
    def __init__(self, entities: set[str], synced: bool = True) -> None:
        self.entities = entities
        self.is_synced = synced
        self.snapshot = object()

    def get_entity(self, entity_id: str) -> object | None:
        return object() if entity_id in self.entities else None


class _Boards:
    def __init__(self, *boards: Dashboard) -> None:
        self.boards = list(boards)

    def list_published(self) -> list[Dashboard]:
        return self.boards

    def published_mark(self) -> tuple:
        return tuple((b.id, b.version) for b in self.boards)


def _ctx(entities: set[str], *boards: Dashboard, connected: bool = True,
         live: list[str] | None = None, synced: bool = True) -> Any:
    async def send_command(_kind: str) -> list[dict[str, Any]]:
        return [{"entity_id": e} for e in (live or [])]

    return SimpleNamespace(
        registry=_Registry(entities, synced),
        ha=SimpleNamespace(is_connected=connected, send_command=send_command),
        states=SimpleNamespace(get=lambda _e: None),
        dashboards=_Boards(*boards),
    )


KITCHEN = Dashboard.model_validate(window_board(
    "kitchen", name="Kitchen",
    tiles=[
        {"kind": "light", "label": "Lights", "entity": "light.kitchen",
         "entities": ["light.kitchen"]},
        {"kind": "switch", "label": "Coffee", "entity": "switch.old_coffee"},
    ],
    config={"locks": {"entities": ["lock.back_door", "lock.gone_gate"]}},
))


def test_names_the_board_the_tile_or_setting_and_the_device() -> None:
    rows = find(_ctx({"light.kitchen", "lock.back_door"}, KITCHEN))
    assert rows == [
        {"board_id": "kitchen", "board_name": "Kitchen", "place": "tile", "label": "Coffee",
         "entity_id": "switch.old_coffee", "tile_key": "switch:switch.old_coffee"},
        {"board_id": "kitchen", "board_name": "Kitchen", "place": "setting", "label": "locks",
         "entity_id": "lock.gone_gate"},
    ]


def test_the_boards_own_light_sensor_is_named_when_it_is_gone() -> None:
    """The light sensor under the board's Settings is on the board, not in a
    widget: it was skipped, and a gone one was never said."""
    board = Dashboard.model_validate({
        **window_board("hall", name="Hall"), "ambient_light_entity": "sensor.hall_lux"})
    assert board.ambient_light_entity == "sensor.hall_lux"
    assert find(_ctx(set(), board)) == [
        {"board_id": "hall", "board_name": "Hall", "place": "setting", "label": "ambient_light",
         "entity_id": "sensor.hall_lux"},
    ]
    assert find(_ctx({"sensor.hall_lux"}, board)) == []


def test_a_device_home_assistant_has_a_state_for_is_there() -> None:
    """A YAML entity without a unique id is in no registry, and still there."""
    ctx = _ctx({"light.kitchen", "lock.back_door"}, KITCHEN)
    assert find(ctx, live={"switch.old_coffee", "lock.gone_gate"}) == []


def test_says_nothing_while_home_assistant_cannot_be_asked() -> None:
    assert find(_ctx(set(), KITCHEN, connected=False)) == []
    assert find(_ctx(set(), KITCHEN, synced=False)) == []


def test_is_checked_again_when_the_registry_or_the_boards_change() -> None:
    ctx = _ctx({"light.kitchen", "lock.back_door", "lock.gone_gate"}, KITCHEN, live=[])
    checker = BoardDevices(ctx)
    rows = asyncio.run(checker.check())
    assert [r["entity_id"] for r in rows] == ["switch.old_coffee"]
    assert checker.rows() == rows
    # Put back in Home Assistant: the next check, after the registry is read again, is clear.
    ctx.registry.entities.add("switch.old_coffee")
    ctx.registry.snapshot = object()
    assert checker._checked != checker._mark(), "the status asks for a check"
    assert asyncio.run(checker.check()) == []
