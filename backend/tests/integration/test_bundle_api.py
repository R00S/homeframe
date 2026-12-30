"""GET /api/bundle (api/bundle.py): several of the admin's reads in one request.

- each address is answered by its own route, the same as read alone;
- a part that fails is that part's status, the others still answer;
- only the addresses allowed, at most MAX_PATHS, and only for an admin;
- a query (a ledger's `limit`) goes to the route as it would alone.
"""

from __future__ import annotations

from fastapi import FastAPI

from homeframe.api.bundle import MAX_PATHS
from tests.conftest import AdminClient, without_session


def test_each_address_answers_as_it_does_alone(admin_client: AdminClient) -> None:
    paths = [
        "/api/server/ports", "/api/setup/progress", "/api/integration/tokens",
        "/api/chores/wallets/ledger?limit=5",
    ]
    body = admin_client.get("/api/bundle", params={"path": paths}).json()
    assert list(body["answers"]) == paths
    for path in paths:
        alone = admin_client.get(path)
        assert body["answers"][path] == {"status": alone.status_code, "body": alone.json()}


def test_a_part_that_fails_is_its_own_answer(admin_client: AdminClient, monkeypatch) -> None:
    from homeframe.core import timezone

    def broken() -> dict:
        raise RuntimeError("boom")

    monkeypatch.setattr(timezone, "ha_place", broken)
    paths = ["/api/server/ha-place", "/api/server/ports"]
    body = admin_client.get("/api/bundle", params={"path": paths}).json()
    assert body["answers"]["/api/server/ha-place"]["status"] == 500
    assert body["answers"]["/api/server/ports"]["status"] == 200


def test_only_allowed_reads(admin_client: AdminClient) -> None:
    for refused in (
        ["/api/auth/me"], ["/api/backup"], ["//elsewhere/api/inbox"], ["/api/bundle"], [],
    ):
        assert admin_client.get("/api/bundle", params={"path": refused}).status_code == 400
    too_many = [f"/api/inbox?n={i}" for i in range(MAX_PATHS + 1)]
    assert admin_client.get("/api/bundle", params={"path": too_many}).status_code == 400


def test_admins_only(admin_client: AdminClient, app: FastAPI) -> None:
    with without_session(admin_client) as anon:
        assert anon.get("/api/bundle", params={"path": ["/api/inbox"]}).status_code == 401
    app.state.ctx.users.create("sam", "Sam", "a-viewer-password-long-enough", role="viewer")
    admin_client.raw.cookies.clear()
    login = admin_client.raw.post(
        "/api/auth/login", json={"username": "sam", "password": "a-viewer-password-long-enough"}
    )
    assert login.status_code == 200
    assert admin_client.raw.get("/api/bundle", params={"path": ["/api/inbox"]}).status_code == 403
