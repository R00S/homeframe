"""Wrong PINs from walls are counted per screen and per house (auth/pin_guard.py).

Several walls used in turn reach the house's limit, the locking try is in
Activity, a locked wall's PIN is not checked, and the right PIN opens again
once the wait is over. No real lock is touched: the house is the mock Home
Assistant.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from homeframe.auth.pin_guard import HOUSE_FACTOR
from homeframe.auth.pin_lockout import PinLockoutSettings
from tests.integration import test_permissions_enforcement as enforcement
from tests.integration.test_permissions_enforcement import ctx_of
from tests.integration.test_permissions_who_tapped import sentences, wall

ha = enforcement.ha
house = enforcement.house

PIN = "4821"
WRONG = "1357"
LOCK = "lock.front_door"
TRIES = PinLockoutSettings().tries
WAIT = PinLockoutSettings().minutes * 60
HOUSE = TRIES * HOUSE_FACTOR


def screen(admin, panel_id: str) -> str:
    made = admin.post("/api/panels", json={
        "id": panel_id, "name": panel_id.title(), "dashboard_id": "kitchen"})
    assert made.status_code == 201, made.text
    ctx = ctx_of(admin)
    ctx.panels.save(ctx.panels.get(panel_id).model_copy(update={"room_id": "kitchen"}))
    return made.json()["token"]


@pytest.fixture
def clock(house, monkeypatch):
    """The counts' clock (the screens' and the house's), moved by hand."""
    tries = ctx_of(house[0]).services.pin_tries
    now = SimpleNamespace(t=1000.0)
    for count in (tries.screen, tries.house):
        monkeypatch.setattr(count, "_clock", lambda: now.t)
    return now


@pytest.mark.adversarial
def test_walls_used_in_turn_reach_the_houses_limit(house, ha, clock) -> None:
    admin, kitchen = house
    assert admin.put("/api/auth/pin", json={"pin": PIN}).status_code in (200, 204)
    below = TRIES - 1
    tokens = [kitchen] + [screen(admin, f"wall{n}") for n in range(HOUSE // below + 1)]
    codes: list[str] = []
    for token in tokens:
        codes += [r["code"] for r in wall(admin, token, [("lock", "unlock", LOCK, {"pin": WRONG})]
                                          * below)]
    # The house's tenth wrong PIN locks every wall; none reached its own five.
    assert codes[:HOUSE - 1] == ["pin_wrong"] * (HOUSE - 1)
    assert set(codes[HOUSE - 1:]) == {"pin_locked"}
    # A wall that never typed a PIN waits too, the right PIN is not checked,
    # and it says for how long.
    [fresh] = wall(admin, screen(admin, "porch"), [("lock", "unlock", LOCK, {"pin": PIN})])
    assert fresh["code"] == "pin_locked" and 0 < fresh["retry_after"] <= WAIT + 1
    assert not ha.service_calls
    trail = [e for e in ctx_of(admin).audit.tail(400) if e["action"] == "pin.locked_out"]
    assert [e["detail"]["scope"] for e in trail] == ["house"]
    assert PIN not in str(trail) and WRONG not in str(trail)
    assert any(s.startswith("Every screen stopped taking PINs for 1") for s in sentences(admin))


@pytest.mark.adversarial
def test_a_locked_wall_is_in_activity_and_opens_again_after_the_wait(house, ha, clock) -> None:
    admin, token = house
    assert admin.put("/api/auth/pin", json={"pin": PIN}).status_code in (200, 204)
    results = wall(admin, token, [("lock", "unlock", LOCK, {"pin": WRONG})] * TRIES
                   + [("lock", "unlock", LOCK, {"pin": PIN})])
    assert [r["code"] for r in results[-2:]] == ["pin_locked", "pin_locked"]
    assert not ha.service_calls
    assert ("The screen “Kitchen” stopped taking PINs for 15 minutes after too many wrong ones."
            in sentences(admin))
    clock.t += WAIT + 2
    [right] = wall(admin, token, [("lock", "unlock", LOCK, {"pin": PIN})])
    assert right["success"] is True, right
    assert [(c.domain, c.service) for c in ha.service_calls] == [("lock", "unlock")]


@pytest.mark.adversarial
def test_a_wall_has_one_count_for_its_controls_and_its_chores(house, ha, clock) -> None:
    """Wrong PINs on the wall's controls and on its chores sheet are one count:
    switching from one to the other is no fresh start."""
    admin, token = house
    assert admin.put("/api/auth/pin", json={"pin": PIN}).status_code in (200, 204)
    wall(admin, token, [("lock", "unlock", LOCK, {"pin": WRONG})] * (TRIES - 1))
    from fastapi import HTTPException

    from homeframe.api.chores import _approver

    ctx = ctx_of(admin)
    with pytest.raises(HTTPException) as refused:
        _approver(ctx, ctx.panels.get("kitchen"), WRONG)
    assert refused.value.status_code == 429
    assert refused.value.detail["retry_after"] > 0
    # And the wall's controls wait with it.
    [locked] = wall(admin, token, [("lock", "unlock", LOCK, {"pin": PIN})])
    assert locked["code"] == "pin_locked"
    assert not ha.service_calls
