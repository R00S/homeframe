"""Wrong PINs on a screen and the wait after too many (auth/pin_lockout.py)."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from homeframe.auth.pin_lockout import PinLockout, PinLockoutSettings


def lockout(**settings) -> PinLockout:
    chosen = PinLockoutSettings(**settings)
    return PinLockout(lambda: chosen)


def test_the_default_is_five_tries_then_fifteen_minutes() -> None:
    tries = lockout()
    assert [tries.failed("panel:hall", now=0.0) for _ in range(4)] == [0, 0, 0, 0]
    assert tries.failed("panel:hall", now=0.0) == 15 * 60
    assert tries.locked_for("panel:hall", now=600.0) == 300
    assert tries.locked_for("panel:hall", now=900.0) == 0
    # Counted per screen: the kitchen was never touched.
    assert tries.locked_for("panel:kitchen", now=0.0) == 0


def test_the_wait_and_the_count_follow_the_setting() -> None:
    tries = lockout(tries=3, minutes=60)
    for _ in range(2):
        assert tries.failed("k", now=0.0) == 0
    assert tries.failed("k", now=0.0) == 3600
    # After the wait the count starts over: one more slip is not a lockout.
    assert tries.failed("k", now=3601.0) == 0


def test_a_right_pin_or_unlock_starts_over_and_old_slips_are_forgotten() -> None:
    tries = lockout(tries=3)
    tries.failed("k", now=0.0)
    tries.failed("k", now=0.0)
    tries.reset("k")
    assert tries.failed("k", now=1.0) == 0
    # Slips more than an hour apart never add up to a lockout.
    tries = lockout(tries=3)
    assert [tries.failed("k", now=at) for at in (0.0, 4000.0, 8000.0)] == [0, 0, 0]
    tries.failed("k", now=8001.0)
    assert tries.failed("k", now=8002.0) > 0
    tries.reset("k")
    assert tries.locked_for("k", now=8003.0) == 0


def test_off_never_waits_even_for_a_screen_already_waiting() -> None:
    chosen = PinLockoutSettings(tries=3)
    tries = PinLockout(lambda: chosen)
    for _ in range(3):
        tries.failed("k", now=0.0)
    assert tries.locked_for("k", now=1.0) > 0
    chosen = PinLockoutSettings(enabled=False)
    assert tries.locked_for("k", now=1.0) == 0
    assert [tries.failed("k", now=2.0) for _ in range(10)] == [0] * 10


@pytest.mark.parametrize(
    "bad", [{"tries": 2}, {"tries": 51}, {"minutes": 0}, {"minutes": 24 * 60 + 1}])
def test_the_setting_has_limits(bad: dict) -> None:
    with pytest.raises(ValidationError):
        PinLockoutSettings(**bad)
