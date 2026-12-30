"""`FailureLockout`: wrong PINs counted over several windows (core/ratelimit.py)."""

from __future__ import annotations

from homeframe.core.ratelimit import FailureLockout


def test_locks_at_the_count_and_says_until_when() -> None:
    lockout = FailureLockout(((3, 600.0), (5, 86400.0)))
    assert lockout.locked_for("k", now=0.0) == 0
    assert [lockout.failed("k", now=float(t)) for t in (0, 10, 20)] == [0, 0, 581]
    assert lockout.locked_for("k", now=300.0) == 301
    # The oldest ages out: one more try.
    assert lockout.locked_for("k", now=601.0) == 0
    # Other keys are not touched.
    assert lockout.locked_for("other", now=20.0) == 0


def test_the_longer_window_holds_after_the_short_one_clears() -> None:
    lockout = FailureLockout(((3, 600.0), (5, 86400.0)))
    for t in (0, 1, 2000, 2001, 4000):
        lockout.failed("k", now=float(t))
    wait = lockout.locked_for("k", now=4001.0)
    assert wait == 86400 - 4001 + 1


def test_reset_clears_every_window() -> None:
    lockout = FailureLockout(((1, 600.0), (2, 86400.0)))
    assert lockout.failed("k", now=0.0) > 0
    lockout.reset("k")
    assert lockout.locked_for("k", now=1.0) == 0
