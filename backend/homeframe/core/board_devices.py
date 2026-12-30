"""Published boards that use a device Home Assistant no longer has (#357).

The builder's Check for problems and Publish name a dead device
(api/dashboards.py `_validate`), but only while somebody is looking at that
board: after "publish anyway", or a device removed or renamed in Home Assistant
later, every board stayed green. This checks every published board against
Home Assistant's registry again whenever Home Assistant connects, its registry
changes, or a board is published or taken down, and the house's status
(api/status.py) carries what it found, for Home to say: which board, where on
it (a tile, by its label, or one of the board's settings) and which device.

A device counts as there when the registry has it, or when Home Assistant
has a state for it (a YAML entity without a unique id is in no registry). Until
the registry has been read, and while Home Assistant is away, nothing is said:
"gone" would only mean "not asked".
"""

from __future__ import annotations

import asyncio
from typing import Any

from homeframe.core import arrange
from homeframe.core.logging import get_logger
from homeframe.models.dashboard import _collect_from_value

log = get_logger(__name__)

def _places(dashboard: Any) -> list[tuple[str, str, set[str], str]]:
    """(place, label, entities, key) for each part of a board that names
    devices: a window tile by its label (and its key in the arrangement,
    core/arrange.py `tile_keys`, so Home's link lands on that very tile), a
    setting of the window by its key, any other widget by its type."""
    out: list[tuple[str, str, set[str], str]] = []
    for page in dashboard.pages:
        for widget in page.widgets:
            config = widget.config or {}
            if widget.type != "window":
                found: set[str] = set()
                _collect_from_value(config, found)
                out.append(("widget", widget.type, found, ""))
                continue
            for key, value in config.items():
                if key == "tiles" and isinstance(value, list):
                    # Keyed as the admin's Arrange mode keys them (BoardArrange.tsx `windowTiles`).
                    keys = iter(arrange.tile_keys([t for t in value if isinstance(t, dict)]))
                    for tile in value:
                        tile_key = next(keys, "") if isinstance(tile, dict) else ""
                        found = set()
                        _collect_from_value(tile, found)
                        label = str(tile.get("label") or "") if isinstance(tile, dict) else ""
                        out.append(("tile", label, found, tile_key))
                    continue
                found = set()
                _collect_from_value({key: value}, found)
                out.append(("setting", key, found, ""))
    # The board's own light sensor (its Settings), which no widget names: the
    # board is dimmed by it, so a gone one is as much the board's as a tile's.
    light = getattr(dashboard, "ambient_light_entity", None)
    if light:
        out.append(("setting", "ambient_light", {light}, ""))
    return out


def find(ctx: Any, live: set[str] | None = None) -> list[dict[str, Any]]:
    """Every (board, place, device) where a published board names a device Home
    Assistant does not have, in board order; [] when that cannot be said.
    `live`: every entity Home Assistant has a state for, when it was asked."""
    registry = getattr(ctx, "registry", None)
    if registry is None or not getattr(registry, "is_synced", False):
        return []
    if not getattr(getattr(ctx, "ha", None), "is_connected", False):
        return []
    states = getattr(ctx, "states", None)

    def there(entity_id: str) -> bool:
        if registry.get_entity(entity_id) is not None:
            return True
        if live is not None:
            return entity_id in live
        return bool(states is not None and states.get(entity_id) is not None)

    rows: list[dict[str, Any]] = []
    for board in sorted(ctx.dashboards.list_published(), key=lambda b: (b.name or b.id).lower()):
        seen: set[tuple[str, str, str]] = set()
        for place, label, entities, tile_key in _places(board):
            for entity_id in sorted(entities):
                key = (place, label, entity_id)
                if key in seen or there(entity_id):
                    continue
                seen.add(key)
                rows.append({
                    "board_id": board.id,
                    "board_name": board.name or board.id,
                    "place": place,
                    "label": label,
                    "entity_id": entity_id,
                    **({"tile_key": tile_key} if tile_key else {}),
                })
    return rows


#: A burst of registry changes (an integration reloading) is one check.
RECHECK_DELAY_S = 1.0


class BoardDevices:
    """`find`, kept: worked out again when Home Assistant connects, when its
    registry changes, and when the house's status sees the registry read again
    or a board published or taken down since the last check. Reading it
    (`rows`, from api/status.py every few seconds) never checks anything."""

    def __init__(self, ctx: Any) -> None:
        self._ctx = ctx
        self._rows: list[dict[str, Any]] = []
        self._checked: tuple[object, object] | None = None
        self._task: asyncio.Task | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def _mark(self) -> tuple[object, object]:
        ctx = self._ctx
        connected = getattr(getattr(ctx, "ha", None), "is_connected", False)
        return (
            getattr(getattr(ctx, "registry", None), "snapshot", None),
            (ctx.dashboards.published_mark(), connected),
        )

    def schedule(self, *_args: Any) -> None:
        """Check again soon. From the event loop, or from a thread (the status
        is read in one), once the loop is known."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            if self._loop is not None and not self._loop.is_closed():
                self._loop.call_soon_threadsafe(self.schedule)
            return
        self._loop = loop
        if self._task is not None and not self._task.done():
            return
        self._task = loop.create_task(self._later())

    async def _later(self) -> None:
        await asyncio.sleep(RECHECK_DELAY_S)
        try:
            await self.check()
        except Exception:  # noqa: BLE001 - a failed check leaves the last answer
            log.exception("board_devices_check_failed")

    async def check(self) -> list[dict[str, Any]]:
        ctx = self._ctx
        mark = self._mark()
        rows = await asyncio.to_thread(find, ctx)
        if rows:
            # Only then asked for every state: one not in the registry may be a
            # YAML entity no screen shows, which the server holds no state for.
            try:
                states = await ctx.ha.send_command("get_states")
            except Exception:  # noqa: BLE001 - HA away: the registry and the states held
                states = None
            if isinstance(states, list):
                live = {s.get("entity_id") for s in states if isinstance(s, dict)}
                rows = await asyncio.to_thread(find, ctx, live)
        if rows != self._rows and rows:
            log.info("boards_use_gone_devices", count=len(rows))
        self._rows = rows
        self._checked = mark
        return rows

    def rows(self) -> list[dict[str, Any]]:
        """The last answer; asks for another when it is older than the registry
        or the published boards."""
        try:
            if self._checked != self._mark():
                self.schedule()
        except Exception:  # noqa: BLE001 - the status never fails for this
            log.exception("board_devices_mark_failed")
        return self._rows
