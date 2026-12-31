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
  unlock(key)      the admin's Unlock on a screen's page: that screen's count
                   and the house's end.

Both counts follow the admin's one setting, Settings → Network & sign-in →
Wrong PINs on screens (auth/pin_lockout.py): on or off, how many tries, how
long the wait. A screen waits after `tries` wrong PINs in a row; the house,
every screen together, after `HOUSE_FACTOR` × `tries` (ten, by default), for
the same wait. So several screens used in turn cannot get more guesses than
two screens' worth. A right PIN starts that screen's count over, not the
house's: the house's wrong PINs fall out of its count after an hour
(`COUNT_WINDOW_S`). Counts live in process memory: a restart clears them.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from homeframe.auth.pin_lockout import PinLockout, PinLockoutSettings, panel_key
from homeframe.core.logging import get_logger

log = get_logger(__name__)

#: The house waits after this many times a screen's tries, every screen together.
HOUSE_FACTOR = 2
#: The house's own key in its count.
HOUSE_KEY = "house"

#: `audit(key, seconds, scope)`: told when a screen (`scope="screen"`) or the
#: house (`"house"`) has just been locked out.
Audit = Callable[[str, int, str], Any]

Settings = Callable[[], PinLockoutSettings]


def screen_key(panel_id: str) -> str:
    """A paired screen's key: its socket's caller (auth/deps.py `caller_of`)."""
    return panel_key(panel_id)


def house_settings(settings: PinLockoutSettings) -> PinLockoutSettings:
    """The house's limit, from the screens' setting: the same switch and wait,
    `HOUSE_FACTOR` times the tries (past the setting's own top, so built as is)."""
    return PinLockoutSettings.model_construct(
        enabled=settings.enabled,
        tries=settings.tries * HOUSE_FACTOR,
        minutes=settings.minutes,
    )


class PinGuard:
    def __init__(
        self,
        settings: Settings = PinLockoutSettings,
        *,
        audit: Audit | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        extra = {} if clock is None else {"clock": clock}
        self.screen = PinLockout(settings, **extra)
        self.house = PinLockout(lambda: house_settings(self.screen.settings()), **extra)
        self.audit = audit

    @property
    def settings(self) -> Settings:
        """The admin's setting, read at each call (auth/pin_lockout.py)."""
        return self.screen.settings

    @settings.setter
    def settings(self, value: Settings) -> None:
        self.screen.settings = value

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
        """A right PIN: that screen's count and any wait of its own end."""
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
