"""Visitors on the Wi-Fi start as Guests, and a TV only ever secures (#331).

A first-time user review turned the guest board on, put a lock on it, and
unlocked the front door from a phone that was not signed in: the visitors were
Adult until somebody chose otherwise. Now they are Guest until somebody does,
a house that never chose reads as Guest too, and the admin is told when the
guest board holds a lock, the alarm or a garage door.

The Permissions page also said "Yes" for locks on a TV. A TV's app has only
ever locked and closed; the server now holds every TV to that, and the page
says "Lock and close only".
"""

from __future__ import annotations

import asyncio
import time

import pytest
from fastapi.testclient import TestClient

from homeframe.app import create_app
from homeframe.core.settings import Settings
from homeframe.ha.service import NotPermitted
from tests.conftest import ADMIN_PASSWORD, ADMIN_USER, AdminClient, setup_code_of
from tests.doubles.boards import window_pages
from tests.doubles.mock_ha import VALID_TOKEN, MockHA, threaded_mock_ha


@pytest.fixture
def ha() -> MockHA:
    with threaded_mock_ha() as runner:
        yield runner.mock


def guest_board() -> dict:
    """A guest board with a light, the front door's lock and the garage door on it."""
    return {
        "id": "guest", "name": "Guest", "profile_id": "pi-15in-1080p",
        "pages": window_pages(
            [{"kind": "light", "entity": "light.kitchen_main"},
             {"kind": "entity", "entity": "lock.front_door"},
             {"kind": "entity", "entity": "cover.garage_door"}],
            {"locks": {"entities": ["lock.front_door"]}},
        ),
    }


def wait_for_registry(client: AdminClient) -> None:
    for _ in range(200):
        if client.get("/api/ha/status").json().get("registry_synced"):
            return
        time.sleep(0.05)
    raise AssertionError("registry never synced")


def call_service(ws, msg_id: int, **kwargs) -> dict:
    ws.send_json({"type": "call_service", "id": msg_id, **kwargs})
    for _ in range(20):
        message = ws.receive_json()
        if message.get("type") == "result" and message.get("id") == msg_id:
            return message
    raise AssertionError("no result frame")


@pytest.fixture
def lan(tmp_path, ha: MockHA):
    """A house on 127.0.0.1's trusted LAN with the guest board on, and an admin."""
    app = create_app(Settings(data_dir=tmp_path, trusted_local_cidrs="127.0.0.1/32"))
    with TestClient(app, client=("127.0.0.1", 40000)) as client:
        response = client.post(
            "/api/setup/admin",
            json={
                "setup_code": setup_code_of(client),
                "username": ADMIN_USER, "display_name": "Admin", "password": ADMIN_PASSWORD},
        )
        admin = AdminClient(client, response.json()["csrf_token"])
        admin.post("/api/setup/ha", json={"base_url": ha.http_url, "token": VALID_TOKEN})
        assert admin.put("/api/dashboards/guest", json=guest_board()).status_code in (200, 201)
        published = admin.post("/api/dashboards/guest/publish", params={"force": True})
        assert published.status_code == 200, published.text
        assert admin.put("/api/access", json={"guest_dashboard_id": "guest"}).status_code == 200
        wait_for_registry(admin)
        yield client, admin


def visitor_calls(client: TestClient) -> list[dict]:
    """A phone on the Wi-Fi, not signed in, presses the board's light, then
    tries to unlock the front door and open the garage."""
    cookies = dict(client.cookies)
    client.cookies.clear()
    try:
        with client.websocket_connect("/ws/panel?dashboard_id=guest") as ws:
            ws.receive_json()  # hello
            ws.receive_json()  # states
            return [
                call_service(ws, 1, domain="light", service="toggle",
                             target={"entity_id": "light.kitchen_main"}),
                call_service(ws, 2, domain="lock", service="unlock",
                             target={"entity_id": "lock.front_door"}),
                call_service(ws, 3, domain="cover", service="open_cover",
                             target={"entity_id": "cover.garage_door"}),
            ]
    finally:
        client.cookies.update(cookies)


def assign(admin: AdminClient, **body) -> dict:
    current = admin.get("/api/permissions").json()["config"]
    response = admin.put("/api/permissions", json={**current, **body})
    assert response.status_code == 200, response.text
    return response.json()["config"]


@pytest.mark.adversarial
def test_a_visitor_cannot_unlock_the_door_on_the_guest_board_by_default(lan, ha) -> None:
    client, admin = lan
    config = admin.get("/api/permissions").json()["config"]
    assert config["screens"]["visitors"]["profile"] == "guest"

    light, unlock, garage = visitor_calls(client)

    # The board's light still works for them: their reach is the board itself.
    assert light["success"] is True, light
    assert unlock["success"] is False and unlock["code"] == "not_permitted", unlock
    assert garage["success"] is False and garage["code"] == "not_permitted", garage
    assert [(c.domain, c.service) for c in ha.service_calls] == [("light", "toggle")]


@pytest.mark.adversarial
def test_a_record_from_before_reads_the_visitors_as_guests(lan, ha) -> None:
    """An install that saved permissions before #331 never stored a choice for
    the visitors (Adult was not stored): it reads as Guest, not Adult."""
    client, admin = lan
    permissions = client.app.state.ctx.permissions
    permissions._col.put("permissions", {
        "id": "permissions", "screens": {"panel:kitchen": {"profile": "kid"}},
        "people": {}, "options": {}, "revision": 3, "schema_version": 1,
    })
    permissions._cached = None
    assert permissions.get().screens["visitors"].profile == "guest"
    assert permissions.get().screens["panel:kitchen"].profile == "kid"

    _light, unlock, _garage = visitor_calls(client)
    assert unlock["code"] == "not_permitted"
    assert ("lock", "unlock") not in [(c.domain, c.service) for c in ha.service_calls]


def test_an_admin_who_picks_adult_for_the_visitors_keeps_it_and_is_warned(lan, ha) -> None:
    client, admin = lan
    access = admin.get("/api/access").json()
    assert {thing["id"] for thing in access["guarded"]} >= {"lock.front_door", "cover.garage_door"}
    assert access["guarded_open"] is False
    assert access["visitors_profile"] == "guest"
    visitors = next(s for s in admin.get("/api/permissions").json()["screens"]
                    if s["key"] == "visitors")
    assert any(thing["id"] == "lock.front_door" for thing in visitors["guarded"])

    saved = assign(admin, screens={"visitors": {"profile": "adult"}})
    assert saved["screens"]["visitors"]["profile"] == "adult"
    stored = admin.get("/api/permissions").json()["config"]["screens"]
    assert stored["visitors"]["profile"] == "adult"
    assert admin.get("/api/access").json()["guarded_open"] is True

    # A page that sends no choice for them at all leaves them Guest, not Adult.
    saved = assign(admin, screens={})
    assert saved["screens"]["visitors"]["profile"] == "guest"


@pytest.mark.adversarial
@pytest.mark.parametrize("profile", ["adult", "admin", "simple"])
def test_a_tv_only_ever_secures(lan, ha, profile) -> None:
    client, admin = lan
    assign(admin, screens={"tv:den": {"profile": profile}}, simple_locks=True)
    services = client.app.state.ctx.services
    opening = [
        ("lock", "unlock", {"entity_id": "lock.front_door"}),
        ("lock", "open", {"entity_id": "lock.front_door"}),
        ("cover", "open_cover", {"entity_id": "cover.garage_door"}),
        ("cover", "toggle", {"entity_id": "cover.garage_door"}),
        ("cover", "open_cover", {"area_id": "garage"}),
        ("homeassistant", "toggle", {"entity_id": "lock.front_door"}),
        ("alarm_control_panel", "alarm_disarm", {"entity_id": "alarm_control_panel.home"}),
    ]
    for domain, service, target in opening:
        with pytest.raises(NotPermitted):
            asyncio.run(services.call(domain, service, target=target, caller="tv:den"))
    assert ha.service_calls == []
    # Lock up and Close the garage, the TV's own buttons, still work.
    for domain, service, target in [("lock", "lock", {"entity_id": "lock.front_door"}),
                                    ("cover", "close_cover", {"entity_id": "cover.garage_door"})]:
        asyncio.run(services.call(domain, service, target=target, caller="tv:den"))
    assert [(c.domain, c.service) for c in ha.service_calls] == [
        ("lock", "lock"), ("cover", "close_cover")]


def test_the_matrix_says_a_tv_locks_and_closes_only(lan) -> None:
    client, _admin = lan
    rows = client.app.state.ctx.permissions.matrix(
        [], [{"key": "tv:den", "kind": "tv", "name": "Den TV"},
             {"key": "visitors", "kind": "visitors", "name": "Visitors"}])
    tv, visitors = rows
    assert tv["cells"]["locks"]["level"] == "secure"
    assert tv["cells"]["alarm"]["level"] == "secure"
    assert visitors["profile"] == "guest"
    assert visitors["cells"]["locks"]["level"] == "none"
    assert visitors["cells"]["lights"]["level"] == "all"
