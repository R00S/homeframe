"""Internet time (#345) over HTTP: the admin's devices and a kid's internet
minutes (api/allowance.py), the router's own devices offered, and a grown-up
pausing and resuming a kid's internet from a wall with their PIN, from their
own phone, never from a kid's own phone (api/chores.py). Nothing turns it on
but the switch. A made-up family; no router is ever called.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from tests.conftest import AdminClient, without_session
from tests.integration.test_chores_rewards_api import as_panel, sign_in

PIN = "4826"


class Calls:
    """Home Assistant's service calls, recorded: nothing reaches a router."""

    def __init__(self) -> None:
        self.calls: list[tuple] = []

    async def call(self, domain, service, *, service_data=None, target=None, caller=""):
        self.calls.append((domain, service, target, service_data, caller))
        return SimpleNamespace(ok=True, error=None)


@pytest.fixture
def ctx(admin_client: AdminClient, monkeypatch):
    found = admin_client.raw.app.state.ctx
    monkeypatch.setattr(found, "services", Calls())
    return found


@pytest.fixture
def kid(admin_client: AdminClient, ctx) -> str:
    made = admin_client.post("/api/chores/profiles", json={"name": "Robin"})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def device(kid: str, **kw) -> dict:
    return {"id": "tablet", "name": "Tablet", "person": kid,
            "online_entity": "device_tracker.kid_tablet", "block": "off",
            "block_entity": "switch.kid_tablet", "router": "unifi", **kw}


def test_saving_devices_does_not_switch_it_on(admin_client, kid) -> None:
    saved = admin_client.put("/api/allowance/internet", json={"devices": [device(kid)]})
    assert saved.status_code == 200, saved.text
    assert saved.json()["on"] is False and saved.json()["devices"][0]["router"] == "unifi"
    assert admin_client.get("/api/allowance").json()["internet"]["on"] is False
    assert admin_client.put("/api/allowance/internet", json={
        "devices": [device("nobody_here")]}).status_code == 422
    assert admin_client.put("/api/allowance/internet", json={
        "devices": [device(kid, block="script")]}).status_code == 422
    # Off: the chart has no internet line, and a pause is refused.
    view = admin_client.get("/api/chores/today").json()
    assert "internet" not in next(p for p in view["people"] if p["id"] == kid)
    off = admin_client.post(f"/api/chores/internet/{kid}/pause", json={})
    assert off.status_code == 409 and off.json()["detail"]["code"] == "off"


def test_the_admin_sets_internet_minutes_with_a_morning(admin_client, kid) -> None:
    put = admin_client.put(f"/api/allowance/rules/{kid}/internet", json={
        "person": kid, "kind": "internet", "daily_minutes": 90, "bedtime": "20:30",
        "morning": "07:00"})
    assert put.status_code == 200, put.text
    rule = next(a for a in admin_client.get("/api/allowance").json()["allowances"]
                if a["kind"] == "internet")
    assert (rule["bedtime"], rule["morning"]) == ("20:30", "07:00")


def test_the_router_s_devices_are_offered(admin_client, ctx) -> None:
    found = admin_client.get("/api/allowance/internet/found")
    assert found.status_code == 200 and isinstance(found.json()["devices"], list)


@pytest.mark.adversarial
def test_a_wall_pauses_and_resumes_only_with_a_grown_up_s_pin(admin_client, ctx, kid) -> None:
    ctx.users.set_pin(ctx.users.get("admin"), PIN)
    admin_client.put("/api/allowance/internet", json={"devices": [device(kid)]})
    assert admin_client.put("/api/features/internet_time",
                            json={"enabled": True}).status_code == 200
    admin_client.post("/api/panels", json={"id": "kitchen", "name": "Kitchen"})
    token = admin_client.post("/api/panels/kitchen/token").json()["token"]
    url = f"/api/chores/internet/{kid}"
    with without_session(admin_client) as raw:
        headers = as_panel(raw, token)
        asked = raw.post(f"{url}/pause", json={}, headers=headers)
        assert asked.status_code == 403 and asked.json()["detail"]["code"] == "pin_required"
        wrong = raw.post(f"{url}/pause", json={"pin": "0000"}, headers=headers)
        assert wrong.json()["detail"]["code"] == "pin_wrong"
        paused = raw.post(f"{url}/pause", json={"pin": PIN, "minutes": 30}, headers=headers)
        assert paused.status_code == 200, paused.text
        robin = next(p for p in paused.json()["people"] if p["id"] == kid)
        assert robin["internet"]["paused"] is True and robin["internet"]["until"]
        assert raw.post(f"{url}/stop", json={"pin": PIN}, headers=headers).status_code == 422
        resumed = raw.post(f"{url}/resume", json={"pin": PIN}, headers=headers)
        assert resumed.status_code == 200, resumed.text
        robin = next(p for p in resumed.json()["people"] if p["id"] == kid)
        assert robin["internet"]["paused"] is False
        nobody = raw.post("/api/chores/internet/local_nobody/pause", json={"pin": PIN},
                          headers=headers)
        assert nobody.status_code == 404
    audit = [e["action"] for e in ctx.audit.tail(50)]
    assert "internet_time.pause" in audit and "internet_time.resume" in audit


@pytest.mark.adversarial
def test_a_kid_s_own_phone_never_pauses_or_resumes(admin_client, ctx, kid) -> None:
    admin_client.put("/api/allowance/internet", json={"devices": [device(kid)]})
    admin_client.put("/api/features/internet_time", json={"enabled": True})
    admin_client.patch("/api/people/person_sam", json={"entity_id": "person.sam", "kid": True})
    with without_session(admin_client) as raw:
        headers = sign_in(raw, ctx, "sam", person="person.sam")
        for action in ("pause", "resume"):
            refused = raw.post(f"/api/chores/internet/{kid}/{action}", json={"pin": PIN},
                               headers=headers)
            assert refused.status_code == 403
            assert refused.json()["detail"]["code"] == "grown_up_only"


def test_a_grown_up_s_phone_pauses_with_a_tap(admin_client, ctx, kid) -> None:
    admin_client.put("/api/allowance/internet", json={"devices": [device(kid)]})
    admin_client.put("/api/features/internet_time", json={"enabled": True})
    with without_session(admin_client) as raw:
        headers = sign_in(raw, ctx, "alex", person="person.alex")
        done = raw.post(f"/api/chores/internet/{kid}/pause", json={}, headers=headers)
        assert done.status_code == 200, done.text
    assert admin_client.get("/api/allowance").json()["internet"]["now"][kid]["paused"] is True
