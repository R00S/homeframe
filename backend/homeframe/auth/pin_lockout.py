"""How long a screen waits after too many wrong PINs (a setting).

A wall's PIN pad guards the door, the garage and the alarm. Wrong PINs are
counted for each screen (its caller key, `panel:<id>`), on the wall's socket
(api/panel_ws/services.py) and on the basic page (panels/basic_face.py) alike,
so one count covers both. After `tries` wrong PINs in a row the screen's
guarded controls wait `minutes`; a right PIN starts the count over. Off: no
wait (the funnel's own call limit still holds, ha/service.py).

The default is five tries, then fifteen minutes. The longest wait is a day: a
kid's taps should not leave a wall without its door for longer, and the admin
can unlock a screen at once from its page (api/panels.py).

Counts live in process memory, like the other limits (core/ratelimit.py): a
restart clears them. The setting itself is stored (`pin_lockout` collection).
"""

from __future__ import annotations

import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from pydantic import BaseModel, Field

COLLECTION = "pin_lockout"
RECORD_ID = "settings"
#: Wrong PINs older than this no longer count toward a lockout, however long
#: the lockout itself is: a few slips a week apart are not a guess.
COUNT_WINDOW_S = 3600.0
MAX_TRACKED_KEYS = 4096


class PinLockoutSettings(BaseModel):
    enabled: bool = True
    #: Wrong PINs in a row before the screen waits.
    tries: int = Field(default=5, ge=3, le=50)
    #: How long it waits, in minutes (a day at most).
    minutes: int = Field(default=15, ge=1, le=24 * 60)


class PinLockoutStore:
    def __init__(self, store: Any) -> None:
        self._col = store.collection(COLLECTION, revisions=False)

    def get(self) -> PinLockoutSettings:
        try:
            return PinLockoutSettings.model_validate(self._col.get(RECORD_ID))
        except Exception:  # noqa: BLE001 - never set: the defaults
            return PinLockoutSettings()

    def save(self, value: PinLockoutSettings) -> PinLockoutSettings:
        self._col.put(RECORD_ID, value.model_dump())
        return value


class PinLockout:
    """Wrong PINs per screen, and the wait after too many.

    `settings` is read at each call, so a change in the admin applies to the
    next wrong PIN (a screen already waiting keeps the wait it was given,
    unless the setting is switched off or the admin unlocks it)."""

    def __init__(
        self,
        settings: Callable[[], PinLockoutSettings] = PinLockoutSettings,
        *,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.settings = settings
        self._clock = clock
        self._failures: OrderedDict[str, list[float]] = OrderedDict()
        self._until: dict[str, float] = {}
        self._lock = threading.Lock()

    def _now(self, now: float | None) -> float:
        return self._clock() if now is None else now

    def locked_for(self, key: str, *, now: float | None = None) -> int:
        """Whole seconds until the screen may try again; 0 when it may now."""
        if not self.settings().enabled:
            return 0
        now = self._now(now)
        with self._lock:
            until = self._until.get(key)
            if until is None:
                return 0
            if until <= now:
                self._until.pop(key, None)
                return 0
            return max(1, int(until - now + 0.999))

    def failed(self, key: str, *, now: float | None = None) -> int:
        """Count one wrong PIN; how long the screen now waits (0: not)."""
        settings = self.settings()
        if not settings.enabled:
            return 0
        now = self._now(now)
        with self._lock:
            seen = [at for at in self._failures.get(key, []) if at > now - COUNT_WINDOW_S]
            seen.append(now)
            if len(seen) >= settings.tries:
                self._failures.pop(key, None)
                self._until[key] = now + settings.minutes * 60
            else:
                self._failures[key] = seen
                self._failures.move_to_end(key)
                while len(self._failures) > MAX_TRACKED_KEYS:
                    self._failures.popitem(last=False)
        return self.locked_for(key, now=now)

    def reset(self, key: str) -> None:
        """A right PIN, or the admin's Unlock: the count and any wait end."""
        with self._lock:
            self._failures.pop(key, None)
            self._until.pop(key, None)


def panel_key(panel_id: str) -> str:
    """The count's key for a paired screen: its socket's caller."""
    return f"panel:{panel_id}"
