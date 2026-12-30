"""Which boards a signed-in person may open, and what a Guest is not shown.

An admin's or an adult's session opens any board, as before. An account whose
profile is Guest or Kid (docs/PERMISSIONS.md) opens only:

  - the guest board, and the boards its rules lead to (`guest_reach`);
  - their own board: the one an admin gave them under People or Accounts
    (`dashboard_id`), their away board (`away_dashboard_id`), and the boards
    those boards' rules lead to.

Anything else is "This board isn't yours to open" (api/runtime.py) and the
socket refuses it (api/panel_ws), with nothing of the board in either.

A Guest is also never shown the state of a lock, the alarm, a garage door, a
gate or a door (`is_sensitive`), on any board: not in the socket's states, not
in the board it is handed, not from the read routes (auth/deps.py
`entity_scope`). Cameras were already kept from them.
"""

from __future__ import annotations

from typing import Any

from homeframe.core.logging import get_logger
from homeframe.permissions.policy import is_sensitive

log = get_logger(__name__)

#: The profiles held to their own boards.
HELD_TO_OWN: frozenset[str] = frozenset({"guest", "kid"})


def _policies(ctx: Any, caller: str) -> list:
    permissions = getattr(ctx, "permissions", None)
    if permissions is None:
        return []
    try:
        return permissions.policies_for(caller)
    except Exception:  # noqa: BLE001 - unreadable: held, never widened
        log.exception("board_access_policies_unread", caller=caller)
        return [_Held()]


class _Held:
    """A profile that could not be read: treated as a Guest's."""

    profile = "guest"


def profiles_of(ctx: Any, caller: str) -> set[str]:
    return {str(getattr(policy, "profile", "")) for policy in _policies(ctx, caller)}


def is_guest(ctx: Any, caller: str) -> bool:
    """Whether this caller is held to a Guest's view (a Guest screen, a Guest
    account, the visitors on the Wi-Fi, an admin's Preview as Guest)."""
    return "guest" in profiles_of(ctx, caller)


def _reach(dashboards: Any, board_id: str | None) -> set[str]:
    if not board_id:
        return set()
    out = {board_id}
    board = dashboards.get_published(board_id)
    if board is not None:
        out |= {rule.dashboard_id for rule in board.presence_rules
                if rule.enabled and rule.dashboard_id}
    return out


def boards_open_to(ctx: Any, user: Any) -> set[str] | None:
    """The boards this account may open; None for any board (an admin, an
    adult, a house with no profiles)."""
    if user is None:
        return set()
    if getattr(user, "role", None) == "admin":
        return None
    if not profiles_of(ctx, f"user:{user.id}") & HELD_TO_OWN:
        return None
    from homeframe.rules.presence import guest_reach

    dashboards = ctx.dashboards
    allowed = set(guest_reach(ctx.access, dashboards))
    allowed |= _reach(dashboards, getattr(user, "dashboard_id", None))
    allowed |= _reach(dashboards, getattr(user, "away_dashboard_id", None))
    return allowed


def may_open(ctx: Any, user: Any, board_id: str) -> bool:
    allowed = boards_open_to(ctx, user)
    return allowed is None or board_id in allowed


def doors_granted(policies: list) -> set[str]:
    """The doors a live, confirmed grant names (#126): a Guest given the front
    door for the sitter's stay sees and uses that one."""
    return {entity for policy in policies for rule in getattr(policy, "grants", ())
            if rule.sensitive for entity in rule.entities}


def hidden_from(ctx: Any, caller: str):
    """`hidden(entity_id) -> bool` for this caller: a Guest's locks, alarm,
    garage doors, gates and doors, but for one a grant names; None when
    nothing is hidden."""
    policies = _policies(ctx, caller)
    if not any(getattr(policy, "profile", "") == "guest" for policy in policies):
        return None
    granted = doors_granted(policies)
    permissions = getattr(ctx, "permissions", None)
    facts = permissions.facts if permissions is not None else (lambda _entity: None)

    def hidden(entity_id: Any) -> bool:
        return (isinstance(entity_id, str) and "." in entity_id and entity_id not in granted
                and is_sensitive(entity_id, facts(entity_id)))

    return hidden


def entity_scope_for_user(ctx: Any, user: Any) -> set[str] | None:
    """The entities a Guest's or a Kid's session may read about: their boards'
    and the chrome's, a Guest's without the doors. None for anyone else (a
    session may ask about anything, as before)."""
    allowed = boards_open_to(ctx, user)
    caller = f"user:{user.id}"
    hidden = hidden_from(ctx, caller)
    if allowed is None and hidden is None:
        return None
    from homeframe.api.panel_ws.scope import _chrome_ids
    from homeframe.models.dashboard import collect_entity_ids

    scope = set(_chrome_ids(ctx))
    if allowed is None:
        # An Adult account whose profile is Guest's in some other way: every
        # board, as before, less what a Guest is never shown.
        boards = [b.id for b in ctx.dashboards.list_published()]
    else:
        boards = sorted(allowed)
    for board_id in boards:
        board = ctx.groups.expand_dashboard(ctx.dashboards.get_published(board_id))
        if board is not None:
            scope |= collect_entity_ids(board)
    if hidden is not None:
        scope = {entity_id for entity_id in scope if not hidden(entity_id)}
    return scope
