"""The names this server answers to (core/hosts.py): filled at the end of setup
with the names used so far, so paired screens keep working, then held."""

from __future__ import annotations

import pytest
from starlette.websockets import WebSocketDisconnect

from homeframe.auth import ingress
from tests.conftest import AdminClient, without_session

EVIL = {"host": "rebound.example"}


def finish(admin: AdminClient):
    return admin.put("/api/setup/progress", json={"current_step": "done", "finished": True})


def test_empty_accepts_any_name_and_home_is_told(admin_client: AdminClient) -> None:
    assert admin_client.raw.get("/api/setup/status", headers=EVIL).status_code == 200
    assert admin_client.get("/api/setup/progress").json()["hosts"] == []


@pytest.mark.adversarial
def test_finishing_setup_fills_the_list_with_the_names_in_use(
    admin_client: AdminClient, monkeypatch
) -> None:
    monkeypatch.setattr("homeframe.announce.lan_addresses", lambda: ["192.0.2.71"])
    made = admin_client.post("/api/panels", json={"id": "hall", "name": "Hall"})
    token = made.json()["token"]
    # The hall's screen reaches the server by its own name, before setup ends.
    with without_session(admin_client) as raw:
        seen = raw.get("/api/agent/config", headers={"X-Panel-Token": token,
                                                     "host": "screens.lan:8080"})
        assert seen.status_code != 400
    done = finish(admin_client)
    assert done.status_code == 200, done.text
    assert done.json()["hosts"] == ["testserver", "screens.lan", "192.0.2.71"]
    assert admin_client.get("/api/setup/network").json()["allowed_hosts"] == (
        "testserver,screens.lan,192.0.2.71")
    trail = [e for e in admin_client.raw.app.state.ctx.audit.tail(50)
             if e["action"] == "network.hosts_filled"]
    assert trail and trail[0]["detail"]["names"] == ["testserver", "screens.lan", "192.0.2.71"]
    with without_session(admin_client) as raw:
        # The paired screen keeps working, by its name and by the address.
        for host in ("screens.lan:8080", "192.0.2.71:8080"):
            assert raw.get("/api/agent/config", headers={"X-Panel-Token": token,
                                                         "host": host}).status_code != 400
        # A name nobody used is refused, page and socket alike.
        assert raw.get("/api/setup/status", headers=EVIL).status_code == 400
        assert raw.get("/healthz", headers=EVIL).status_code == 400
        with pytest.raises(WebSocketDisconnect), raw.websocket_connect(
                "/ws/panel?dashboard_id=x", headers=EVIL) as ws:
            ws.receive_json()
        # The container's own health check, by loopback.
        assert raw.get("/healthz", headers={"host": "127.0.0.1:8080"}).status_code == 200
        assert raw.get("/healthz", headers={"host": "localhost"}).status_code == 200
    # Home has nothing more to finish there.
    assert admin_client.get("/api/setup/progress").json()["hosts"]


def test_a_list_already_set_is_left_as_it_is(admin_client: AdminClient) -> None:
    assert admin_client.put("/api/setup/network", json={
        **{k: v for k, v in admin_client.get("/api/setup/network").json().items()
           if k not in ("needs_restart", "revision", "suggested_hosts")},
        "allowed_hosts": "testserver,mine.example"}).status_code == 200
    assert finish(admin_client).json()["hosts"] == ["testserver", "mine.example"]


def test_set_up_from_the_server_itself_nothing_is_guessed(admin_client: AdminClient) -> None:
    """A demo or a test bench on localhost: no name a screen uses is known."""
    done = admin_client.put(
        "/api/setup/progress", json={"current_step": "done", "finished": True},
        headers={"host": "127.0.0.1:8080"})
    assert done.status_code == 200, done.text
    assert done.json()["hosts"] == []


@pytest.mark.parametrize(
    ("peer", "expected"), [(ingress.SUPERVISOR_PEER, 200), ("192.0.2.50", 400)]
)
def test_home_assistant_ingress_still_answers_once_set(
    tmp_path, monkeypatch, peer: str, expected: int
) -> None:
    """As the add-on, Home Assistant's own requests come from the Supervisor,
    under whatever name its page uses; anyone else with that name is refused."""
    from fastapi.testclient import TestClient

    from homeframe.app import create_app
    from homeframe.core.settings import Settings

    monkeypatch.setenv("SUPERVISOR_TOKEN", "test-supervisor-token")
    app = create_app(Settings(data_dir=tmp_path, allowed_hosts="screens.lan"))
    with TestClient(app, client=(peer, 40000)) as client:
        assert client.get("/healthz", headers={"host": "172.30.32.1:8099"}).status_code == expected


def test_the_suggested_names_never_include_an_anonymous_callers(
    admin_client: AdminClient, monkeypatch
) -> None:
    monkeypatch.setattr("homeframe.announce.lan_addresses", lambda: [])
    with without_session(admin_client) as raw:
        raw.get("/api/setup/status", headers=EVIL)
        raw.get("/panel", headers=EVIL)
    assert "rebound.example" not in admin_client.get("/api/setup/network").json()[
        "suggested_hosts"]
