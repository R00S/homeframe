"""Allowance money (#346) over HTTP (api/chores.py): the switch, a chore that
pays, a savings goal, and a grown-up marking money paid out from a wall with
their PIN, from their own phone, never from a child's. A made-up family.
"""

from __future__ import annotations

import pytest

from tests.conftest import AdminClient, without_session
from tests.integration.test_chores_rewards_api import as_panel, robin, sign_in

PIN = "4826"


@pytest.fixture
def ctx(admin_client: AdminClient):
    return admin_client.raw.app.state.ctx


@pytest.fixture
def saver(admin_client: AdminClient, ctx, monkeypatch) -> str:
    """Robin, a kid profile with a wallet saving $20 for a bike, and dishes
    that pay 75 cents; the admin has a PIN; Allowance money is on."""
    ctx.users.set_pin(ctx.users.get("admin"), PIN)
    kid = admin_client.post("/api/chores/profiles", json={"name": "Robin"}).json()["id"]
    assert admin_client.put("/api/chores/setup/chores/dishes", json={
        "id": "dishes", "name": "Dishes", "assignee": kid, "points": 1, "pays": 75,
        "schedule": {"kind": "daily"}, "window": {"end": "23:59"},
    }).status_code == 200
    assert admin_client.put(f"/api/chores/setup/wallets/{kid}", json={
        "person": kid, "goal_name": "Bike", "goal_amount": 2000}).status_code == 200
    assert admin_client.get("/api/chores/setup").json()["money"] == {"on": False, "currency": "USD"}
    switched = admin_client.put("/api/features/allowance_money", json={"enabled": True})
    assert switched.status_code == 200, switched.text
    return kid


@pytest.fixture
def panel_token(admin_client: AdminClient) -> str:
    admin_client.post("/api/panels", json={"id": "kitchen", "name": "Kitchen"})
    return admin_client.post("/api/panels/kitchen/token").json()["token"]


def test_a_chore_pays_and_the_wallet_shows_the_goal(admin_client, saver) -> None:
    setup = admin_client.get("/api/chores/setup").json()
    assert setup["money"] == {"on": True, "currency": "USD"}
    assert setup["chores"][0]["pays"] == 75
    assert admin_client.put("/api/chores/setup/chores/dishes", json={
        "id": "dishes", "name": "Dishes", "assignee": saver, "pays": 2.5,
    }).status_code == 422
    view = admin_client.post("/api/chores/dishes/done", json={"done": True}).json()
    assert robin(view, saver)["chores"][0]["pays"] == 75 and view["money"] is True
    wallet = admin_client.get("/api/chores/wallets").json()["wallets"][saver]
    assert wallet["balance"] == 75 and wallet["week"] == 75
    assert wallet["goal"] == {"name": "Bike", "amount": 2000, "have": 75, "reached": False}
    assert wallet["recent"][0]["name"] == "Dishes"


def test_the_admin_pays_out_part_by_transfer(admin_client, ctx, saver) -> None:
    admin_client.post(f"/api/chores/wallets/{saver}/adjust", json={"amount": 900, "note": "Start"})
    paid = admin_client.post(f"/api/chores/wallets/{saver}/payout",
                             json={"amount": 300, "method": "transfer"})
    assert paid.status_code == 200, paid.text
    assert (paid.json()["amount"], paid.json()["method"]) == (-300, "transfer")
    assert admin_client.post(f"/api/chores/wallets/{saver}/payout",
                             json={"amount": 601}).json()["detail"]["code"] == "more_than_owed"
    assert admin_client.post(f"/api/chores/wallets/{saver}/payout",
                             json={"method": "cheque"}).status_code == 422
    assert admin_client.get("/api/chores/wallets/ledger").json()["owed"] == {saver: 600}
    audit = [e for e in ctx.audit.tail(50) if e["action"] == "chores.wallet.payout"]
    assert audit[0]["detail"] == {"amount": 300, "method": "transfer"}


@pytest.mark.adversarial
def test_a_wall_marks_a_payout_only_with_a_grown_up_s_pin(
    admin_client, ctx, saver, panel_token
) -> None:
    admin_client.post(f"/api/chores/wallets/{saver}/adjust", json={"amount": 500, "note": "Start"})
    url = f"/api/chores/wallets/{saver}/paid"
    with without_session(admin_client) as raw:
        headers = as_panel(raw, panel_token)
        # A wall that may not see the wallets may not settle them either.
        hidden = raw.post(url, json={"pin": PIN}, headers=headers)
        assert hidden.status_code == 403 and hidden.json()["detail"]["code"] == "wallets_hidden"
    admin_client.put("/api/chores/setup/options", json={"wallets_on_walls": True})
    with without_session(admin_client) as raw:
        headers = as_panel(raw, panel_token)
        asked = raw.post(url, json={}, headers=headers)
        assert asked.status_code == 403 and asked.json()["detail"]["code"] == "pin_required"
        wrong = raw.post(url, json={"pin": "0000"}, headers=headers)
        assert wrong.status_code == 403 and wrong.json()["detail"]["code"] == "pin_wrong"
        done = raw.post(url, json={"pin": PIN, "amount": 200, "method": "cash"}, headers=headers)
        assert done.status_code == 200, done.text
        assert done.json()["paid"]["amount"] == -200 and "people" in done.json()
        assert raw.get("/api/chores/wallets", headers=headers).json()["wallets"][saver][
            "balance"] == 300
    line = admin_client.get("/api/chores/wallets/ledger").json()["entries"][0]
    assert (line["kind"], line["method"], line["by"], line["approved_by"]) == (
        "payout", "cash", "panel:kitchen", "admin")
    audit = [e for e in ctx.audit.tail(50) if e["action"] == "chores.wallet.payout"]
    assert audit[0]["actor"] == "admin" and audit[0]["detail"]["by"] == "panel:kitchen"


@pytest.mark.adversarial
def test_a_child_s_own_phone_never_marks_a_payout(admin_client, ctx, saver) -> None:
    admin_client.patch("/api/people/person_sam", json={"entity_id": "person.sam", "kid": True})
    admin_client.post(f"/api/chores/wallets/{saver}/adjust", json={"amount": 500, "note": "x"})
    with without_session(admin_client) as raw:
        headers = sign_in(raw, ctx, "sam", person="person.sam")
        for whose in ("person_sam", saver):
            refused = raw.post(f"/api/chores/wallets/{whose}/paid", json={"pin": PIN},
                               headers=headers)
            assert refused.status_code == 403
            assert refused.json()["detail"]["code"] == "grown_up_only"
    assert admin_client.get("/api/chores/wallets/ledger").json()["owed"] == {saver: 500}


def test_a_grown_up_s_phone_marks_a_payout_without_a_pin(admin_client, ctx, saver) -> None:
    admin_client.post(f"/api/chores/wallets/{saver}/adjust", json={"amount": 500, "note": "Start"})
    with without_session(admin_client) as raw:
        headers = sign_in(raw, ctx, "alex", person="person.alex")
        done = raw.post(f"/api/chores/wallets/{saver}/paid", json={"method": "transfer"},
                        headers=headers)
        assert done.status_code == 200, done.text
        assert done.json()["paid"]["amount"] == -500
    line = admin_client.get("/api/chores/wallets/ledger").json()["entries"][0]
    assert (line["by"], line["approved_by"], line["method"]) == ("user:alex", None, "transfer")


def test_with_the_feature_off_a_wall_cannot_mark_a_payout(admin_client, saver, panel_token) -> None:
    admin_client.put("/api/features/allowance_money", json={"enabled": False})
    admin_client.put("/api/chores/setup/options", json={"wallets_on_walls": True})
    with without_session(admin_client) as raw:
        headers = as_panel(raw, panel_token)
        off = raw.post(f"/api/chores/wallets/{saver}/paid", json={"pin": PIN}, headers=headers)
        assert off.status_code == 404 and off.json()["detail"]["code"] == "money_off"
        view = raw.get("/api/chores/today", headers=headers).json()
        assert "money" not in view and "pays" not in robin(view, saver)["chores"][0]
