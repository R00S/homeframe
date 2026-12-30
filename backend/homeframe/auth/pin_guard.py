"""Wrong PINs, counted for each screen and for the whole house.

Every place a screen takes an adult's PIN asks this one guard: the wall's
controls (api/panel_ws/services.py), the basic page (panels/basic_face.py),
chores and rewards (api/chores.py), the inbox on a wall (api/inbox_wall.py) and
a TV's kid time (tv/kid_time.py). So a screen has one count whichever page it
shows, and the house has one count over all its screens: several screens used
in turn reach the house's limit as one screen reaches its own.

  locked_for(key)  seconds until `key` may try again (0: now). Asked before a
                   PIN is checked, so a locked screen's PIN is never checked.
  failed(key)      one wrong PIN; the wait it now has (0: none yet). The try
                   that locks a screen or the house is written to Activity.
  reset(key)       a right PIN: that screen's count starts over.
  unlock(key)      the admin's: that screen's count and the house's end.

The limits are here, in one place (`SCREEN_TRIES`, `HOUSE_TRIES`): how many
wrong PINs within how many seconds. Counts live in process memory, like the
other limits (core/ratelimit.py): a restart clears them.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.core.ratelimit import FailureLockout

log = get_logger(__name__)

#: One screen: five wrong PINs in ten minutes, twenty in a day.
SCREEN_TRIES: tuple[tuple[int, float], ...] = ((5, 600.0), (20, 86400.0))
#: The house, every screen together: ten in ten minutes, forty in a day.
HOUSE_TRIES: tuple[tuple[int, float], ...] = ((10, 600.0), (40, 86400.0))
#: The house's own key in the count.
HOUSE_KEY = "house"

#: `audit(key, seconds, scope)`: told when a screen (`scope="screen"`) or the
#: house (`"house"`) has just been locked out.
Audit = Callable[[str, int, str], Any]


def screen_key(panel_id: str) -> str:
    """A paired screen's key: its socket's caller (auth/deps.py `caller_of`)."""
    return f"panel:{panel_id}"


class PinGuard:
    def __init__(
        self,
        screen: Any = None,
        house: Any = None,
        *,
        audit: Audit | None = None,
    ) -> None:
        # Anything with `locked_for`, `failed` and `reset` per key will do
        # for either count (a setting's own lockout, for one).
        self.screen = screen if screen is not None else FailureLockout(SCREEN_TRIES)
        self.house = house if house is not None else FailureLockout(HOUSE_TRIES)
        self.audit = audit

    def locked_for(self, key: str, *, now: float | None = None) -> int:
        return max(self.screen.locked_for(key, now=now),
                   self.house.locked_for(HOUSE_KEY, now=now))

    def failed(self, key: str, *, now: float | None = None) -> int:
        screen_was = self.screen.locked_for(key, now=now)
        house_was = self.house.locked_for(HOUSE_KEY, now=now)
        screen_wait = self.screen.failed(key, now=now)
        house_wait = self.house.failed(HOUSE_KEY, now=now)
        if screen_wait and not screen_was:
            self._tell(key, screen_wait, "screen")
        if house_wait and not house_was:
            self._tell(key, house_wait, "house")
        return max(screen_wait, house_wait)

    def reset(self, key: str) -> None:
        self.screen.reset(key)

    def unlock(self, key: str | None = None) -> None:
        """The admin's Unlock: that screen's count and the house's end, so
        the screen may try again at once."""
        if key is not None:
            self.screen.reset(key)
        self.house.reset(HOUSE_KEY)

    def _tell(self, key: str, seconds: int, scope: str) -> None:
        log.warning("pin_locked_out", caller=key, scope=scope, seconds=seconds)
        if self.audit is None:
            return
        try:
            self.audit(key, seconds, scope)
        except Exception:  # noqa: BLE001 - the trail is never worth a refused PIN
            log.exception("pin_locked_out_unrecorded", caller=key)


def wait_words(seconds: int) -> str:
    """How long to wait, in a sentence a wall can show as it is."""
    minutes = max(1, -(-(int(seconds) - 1) // 60))
    if minutes < 120:
        span = "1 minute" if minutes == 1 else f"{minutes} minutes"
    else:
        span = f"{-(-minutes // 60)} hours"
    return f"Too many wrong PINs. Try again in {span}"


def locked_detail(seconds: int) -> dict[str, Any]:
    """An HTTP route's refusal while locked: the words, the code it always
    had (`rate_limited`) and `retry_after` in seconds."""
    return {"error": wait_words(seconds), "code": "rate_limited", "retry_after": int(seconds)}


def guard_of(ctx: Any) -> PinGuard:
    """The house's guard: the service funnel's (ha/service.py), so every path
    shares it. A context whose funnel has none (a stand-in) gets one of its
    own, kept on it, never none at all."""
    tries = getattr(getattr(ctx, "services", None), "pin_tries", None)
    if tries is not None:
        return tries
    tries = getattr(ctx, "_pin_guard", None)
    if tries is None:
        tries = PinGuard()
        try:
            ctx._pin_guard = tries  # noqa: SLF001
        except AttributeError:
            pass
    return tries
