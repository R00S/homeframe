"""One guard for every PIN a screen takes (auth/pin_guard.py): counted per
screen and per house, the locking try written down, the right PIN good again
once the wait is over."""

from __future__ import annotations

from homeframe.auth.pin_guard import (
    HOUSE_FACTOR,
    PinGuard,
    guard_of,
    locked_detail,
    wait_words,
)
from homeframe.auth.pin_lockout import PinLockoutSettings

TRIES = PinLockoutSettings().tries
WAIT = PinLockoutSettings().minutes * 60
HOUSE = TRIES * HOUSE_FACTOR


def guard(settings=PinLockoutSettings) -> tuple[PinGuard, list[tuple]]:
    told: list[tuple] = []
    return PinGuard(settings,
                    audit=lambda key, seconds, scope: told.append((key, seconds, scope))), told


def test_a_screen_waits_after_its_fifth_wrong_pin_and_says_so_once() -> None:
    tries, told = guard()
    allowed = TRIES
    waits = [tries.failed("panel:hall", now=100.0) for _ in range(allowed)]
    assert waits[:-1] == [0] * (allowed - 1) and waits[-1] > 0
    assert tries.locked_for("panel:hall", now=101.0) > 0
    # Another screen is not locked by it.
    assert tries.locked_for("panel:den", now=101.0) == 0
    assert told == [("panel:hall", waits[-1], "screen")]
    # Asked again while locked: nothing more is written.
    tries.failed("panel:hall", now=102.0)
    assert len(told) == 1


def test_screens_used_in_turn_reach_the_houses_limit() -> None:
    tries, told = guard()
    per_screen = TRIES - 1
    house = HOUSE
    screens = [f"panel:s{n}" for n in range(house)]
    spent = 0
    for screen in screens:
        for _ in range(per_screen):
            if spent == house:
                break
            tries.failed(screen, now=10.0)
            spent += 1
    # No one screen reached its own limit, yet every screen now waits,
    # one that never typed a PIN too.
    assert all(tries.screen.locked_for(s, now=11.0) == 0 for s in screens)
    assert tries.locked_for("panel:new", now=11.0) > 0
    assert [scope for _key, _s, scope in told] == ["house"]


def test_the_right_pin_counts_again_after_the_wait() -> None:
    tries, _ = guard()
    for _ in range(TRIES):
        tries.failed("panel:hall", now=0.0)
    assert tries.locked_for("panel:hall", now=WAIT - 5) > 0
    assert tries.locked_for("panel:hall", now=WAIT + 1) == 0
    tries.reset("panel:hall")
    assert tries.failed("panel:hall", now=WAIT + 2) == 0


def test_unlock_clears_the_screen_and_the_house() -> None:
    tries, _ = guard()
    for n in range(HOUSE):
        tries.failed(f"panel:s{n}", now=0.0)
    assert tries.locked_for("panel:s0", now=1.0) > 0
    tries.unlock("panel:s0")
    assert tries.locked_for("panel:s0", now=1.0) == 0


def test_a_broken_trail_never_refuses_the_count() -> None:
    def broken(*_args):
        raise RuntimeError("disk full")

    tries = PinGuard(audit=broken)
    for _ in range(TRIES):
        tries.failed("panel:hall", now=0.0)
    assert tries.locked_for("panel:hall", now=1.0) > 0


def test_the_house_follows_the_admins_setting() -> None:
    """The house's limit is the screens' tries times `HOUSE_FACTOR`, with the
    same wait, and switching the setting off lets every PIN be checked."""
    chosen = PinLockoutSettings(tries=3, minutes=60)
    tries, told = guard(lambda: chosen)
    for n in range(3 * HOUSE_FACTOR):
        tries.failed(f"panel:s{n}", now=0.0)
    assert 3500 < tries.locked_for("panel:new", now=1.0) <= 3600
    assert [scope for _k, _s, scope in told] == ["house"]
    chosen = PinLockoutSettings(enabled=False)
    assert tries.locked_for("panel:new", now=2.0) == 0
    assert tries.failed("panel:new", now=3.0) == 0


def test_the_words_say_how_long() -> None:
    assert wait_words(30) == "Too many wrong PINs. Try again in 1 minute"
    assert wait_words(581) == "Too many wrong PINs. Try again in 10 minutes"
    assert wait_words(900) == "Too many wrong PINs. Try again in 15 minutes"
    assert wait_words(7200 + 60) == "Too many wrong PINs. Try again in 3 hours"
    assert locked_detail(90) == {"error": wait_words(90), "code": "rate_limited",
                                 "retry_after": 90}


def test_a_stand_in_context_still_has_one_guard() -> None:
    from types import SimpleNamespace

    ctx = SimpleNamespace(services=SimpleNamespace())
    assert guard_of(ctx) is guard_of(ctx)
    real = PinGuard()
    assert guard_of(SimpleNamespace(services=SimpleNamespace(pin_tries=real))) is real
