"""StatusBoard.snapshot (core/dependency_status.py): inside one, the checks
run once however many statuses are asked for; outside, each read runs them,
so a status is never older than the read that asked."""

from __future__ import annotations

from homeframe.core.dependency_status import StatusBoard, status


def test_a_snapshot_runs_the_checks_once() -> None:
    board = StatusBoard()
    runs = []

    def check():
        runs.append(1)
        return status("speakers", "degraded", "Off")

    board.check("speakers", check)
    board.report("ha", "ok")
    with board.snapshot():
        for _ in range(5):
            assert board.get("speakers").state == "degraded"
            assert board.get("ha").state == "ok"
            assert board.get("nothing") is None
    assert len(runs) == 1
    board.get("speakers")
    board.get("speakers")
    assert len(runs) == 3


def test_snapshots_of_two_boards_stay_apart() -> None:
    one, two = StatusBoard(), StatusBoard()
    one.report("x", "ok")
    two.report("x", "degraded")
    with one.snapshot():
        assert one.get("x").state == "ok"
        assert two.get("x").state == "degraded"
