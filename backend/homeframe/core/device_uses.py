"""Where a device is used (#359): the boards, rules, alerts and screens that
name a Home Assistant entity, for the admin's Jump to and device picker.

A house with 25 screens and 12 rooms renames a light in Home Assistant and
wants to know what it breaks, or retires a sensor and wants to know what still
reads it. Every place a device can be named is read here, by the same rules
the rest of the server reads it with:

- a board: each window tile by its label and each of the window's other
  settings, then any other widget (core/board_devices.py `_places`, the same
  walk that finds a device Home Assistant no longer has); the draft, because
  that is the board somebody will publish next;
- a rule: its trigger, its conditions and its action's service call;
- an alert: its own list, and a kind-match (`domain`, device classes), the
  way the alert engine itself decides (models/alert.py `matches`);
- a screen: what its night follows, what wakes it, what its brightness follows.

Nothing here is saved; it is read on each ask. At 25 boards, 40 rules and a
few thousand entities it is a few milliseconds.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from homeframe.core.board_devices import _places
from homeframe.core.logging import get_logger
from homeframe.models.dashboard import _collect_from_value

log = get_logger(__name__)


def _use(kind: str, thing_id: str, name: str, where: str, href: str) -> dict[str, str]:
    return {"kind": kind, "id": thing_id, "name": name, "where": where, "href": href}


def _board_uses(ctx: Any) -> dict[str, list[dict[str, str]]]:
    out: dict[str, list[dict[str, str]]] = {}
    for board in sorted(ctx.dashboards.list_drafts(), key=lambda b: (b.name or b.id).lower()):
        href = f"#/design/board/{quote(board.id, safe='')}"
        seen: set[tuple[str, str]] = set()
        for place, label, entities, _key in _places(board):
            # A tile by its label; a setting or another widget as "settings".
            where = label if place == "tile" and label else "settings"
            for entity_id in sorted(entities):
                if (entity_id, where) in seen:
                    continue
                seen.add((entity_id, where))
                out.setdefault(entity_id, []).append(
                    _use("board", board.id, board.name or board.id, where, href)
                )
    return out


def _rule_uses(ctx: Any) -> dict[str, list[dict[str, str]]]:
    out: dict[str, list[dict[str, str]]] = {}
    for rule in sorted(ctx.rules.list(), key=lambda r: (r.name or r.id).lower()):
        parts = {
            "trigger": rule.trigger.model_dump(),
            "conditions": [condition.model_dump() for condition in rule.conditions],
            "action": rule.action.model_dump(),
        }
        for where, value in parts.items():
            found: set[str] = set()
            _collect_from_value({"value": value}, found)
            for entity_id in sorted(found):
                out.setdefault(entity_id, []).append(
                    _use("rule", rule.id, rule.name or rule.id, where, "#/automations/rules")
                )
    return out


def _alert_uses(ctx: Any, entity_ids: set[str]) -> dict[str, list[dict[str, str]]]:
    registry = getattr(ctx, "registry", None)

    def device_class(entity_id: str) -> str | None:
        entity = registry.get_entity(entity_id) if registry is not None else None
        return getattr(entity, "device_class", None)

    out: dict[str, list[dict[str, str]]] = {}
    for alert in sorted(ctx.alerts.list(), key=lambda a: a.name.lower()):
        # Its own list always; the kind-match over every device the house has.
        candidates = set(alert.entity_ids) | (
            {entity_id for entity_id in entity_ids if entity_id.split(".", 1)[0] == alert.domain}
            if alert.domain
            else set()
        )
        for entity_id in sorted(candidates):
            if not alert.matches(entity_id, device_class(entity_id)):
                continue
            where = "listed" if entity_id in alert.entity_ids else "kind"
            out.setdefault(entity_id, []).append(
                _use("alert", alert.id, alert.name, where, "#/automations")
            )
    return out


def _screen_uses(ctx: Any) -> dict[str, list[dict[str, str]]]:
    out: dict[str, list[dict[str, str]]] = {}
    for panel in sorted(ctx.panels.list(), key=lambda p: (p.name or p.id).lower()):
        screen = getattr(panel, "screen", None)
        if screen is None:
            continue
        named = [
            ("night", getattr(screen, "night_follows", None)),
            ("brightness", getattr(screen, "brightness_follows", None)),
            *[("wake", entity_id) for entity_id in getattr(screen, "wake_on", None) or []],
        ]
        href = f"#/screens/panel/{quote(panel.id, safe='')}"
        for where, entity_id in named:
            if isinstance(entity_id, str) and entity_id:
                out.setdefault(entity_id, []).append(
                    _use("screen", panel.id, panel.name or panel.id, where, href)
                )
    return out


def _known_entities(ctx: Any) -> set[str]:
    registry = getattr(ctx, "registry", None)
    if registry is None:
        return set()
    try:
        return {entity.entity_id for entity in registry.search(include_hidden=True)}
    except Exception:  # noqa: BLE001 - no registry: the alerts' own lists still count
        return set()


def all_uses(ctx: Any) -> dict[str, list[dict[str, str]]]:
    """Every entity something here names, and what names it: boards, then
    rules, alerts and screens, each in name order."""
    found: dict[str, list[dict[str, str]]] = {}
    readers = (
        lambda: _board_uses(ctx),
        lambda: _rule_uses(ctx),
        lambda: _screen_uses(ctx),
    )
    for read in readers:
        try:
            part = read()
        except Exception:  # noqa: BLE001 - one unreadable store leaves its part out
            log.exception("device_uses_part_failed")
            continue
        for entity_id, uses in part.items():
            found.setdefault(entity_id, []).extend(uses)
    try:
        alerts = _alert_uses(ctx, _known_entities(ctx) | set(found))
    except Exception:  # noqa: BLE001
        log.exception("device_uses_alerts_failed")
        alerts = {}
    for entity_id, uses in alerts.items():
        found.setdefault(entity_id, []).extend(uses)
    order = {"board": 0, "rule": 1, "alert": 2, "screen": 3}
    return {
        entity_id: sorted(uses, key=lambda use: order.get(use["kind"], 9))
        for entity_id, uses in sorted(found.items())
    }


def uses_of(ctx: Any, entity_id: str) -> list[dict[str, str]]:
    """What names one entity; [] for nothing."""
    return all_uses(ctx).get(entity_id, [])
