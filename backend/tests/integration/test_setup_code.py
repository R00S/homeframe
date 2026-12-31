"""The first account on a new server (auth/setup_code.py): from the home
network, or through Home Assistant's ingress, as before; from anywhere else,
only with the one-time code the server printed in its log."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from homeframe.app import create_app
from homeframe.auth import ingress, setup_code
from homeframe.core.settings import Settings

PUBLIC = "93.184.216.34"
HOME = "192.168.40.20"
PASSWORD = "a-sufficiently-long-password"
ACCOUNT = {"username": "alex", "display_name": "Alex", "password": PASSWORD}


@pytest.fixture
def app(tmp_path: Path) -> FastAPI:
    setup_code.WRONG_CODES.reset(f"setup-code:{PUBLIC}")
    return create_app(Settings(data_dir=tmp_path))


def at(app: FastAPI, host: str) -> TestClient:
    return TestClient(app, client=(host, 40000))


@pytest.mark.adversarial
def test_from_the_internet_the_first_account_needs_the_code(app: FastAPI) -> None:
    with at(app, PUBLIC) as client:
        assert client.get("/api/setup/status").json()["code_needed"] is True
        bare = client.post("/api/setup/admin", json=ACCOUNT)
        wrong = client.post("/api/setup/admin", json={**ACCOUNT, "setup_code": "AAAA-BBBB-CCCC"})
        assert (bare.status_code, bare.json()["code"]) == (403, "setup_code_needed")
        assert (wrong.status_code, wrong.json()["code"]) == (403, "setup_code_wrong")
        assert "server's log" in wrong.json()["detail"]
        assert app.state.ctx.is_first_run
        # As printed, or typed in lower case without the dashes.
        code = setup_code.code_for(app.state.ctx).lower().replace("-", "")
        made = client.post("/api/setup/admin", json={**ACCOUNT, "setup_code": code})
        assert made.status_code == 201, made.text
        assert client.get("/api/setup/status").json()["code_needed"] is False


@pytest.mark.adversarial
def test_wrong_codes_are_cut_off(app: FastAPI) -> None:
    with at(app, PUBLIC) as client:
        for _ in range(10):
            client.post("/api/setup/admin", json={**ACCOUNT, "setup_code": "AAAA-BBBB-CCCC"})
        code = setup_code.code_for(app.state.ctx)
        cut = client.post("/api/setup/admin", json={**ACCOUNT, "setup_code": code})
    assert (cut.status_code, cut.json()["code"]) == (429, "rate_limited")
    assert app.state.ctx.is_first_run


@pytest.mark.adversarial
def test_a_proxy_nobody_trusts_is_not_the_home_network(app: FastAPI) -> None:
    """Behind a proxy the server was not told about, the socket's address is
    the proxy's: it says nothing about where the person is."""
    with at(app, HOME) as client:
        refused = client.post("/api/setup/admin", json=ACCOUNT,
                              headers={"X-Forwarded-For": PUBLIC})
    assert refused.status_code == 403
    assert app.state.ctx.is_first_run


@pytest.mark.parametrize("host", [HOME, "127.0.0.1", "10.0.0.5", "fd00::5"])
def test_from_the_home_network_no_code_is_asked(app: FastAPI, host: str) -> None:
    # One client per app: a second would meet the first one's event loop.
    with at(app, host) as client:
        assert client.get("/api/setup/status").json()["code_needed"] is False
        assert client.post("/api/setup/admin", json=ACCOUNT).status_code == 201


def test_through_home_assistant_no_code_is_asked(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SUPERVISOR_TOKEN", "test-supervisor-token")
    app = create_app(Settings(data_dir=tmp_path))
    prefix = "/api/hassio_ingress/AbCdEf0123456789"
    headers = {"X-Ingress-Path": prefix}
    with at(app, ingress.SUPERVISOR_PEER) as client:
        assert client.get("/api/setup/status", headers=headers).json()["code_needed"] is False


def test_the_code_is_printed_at_start_while_there_is_no_account(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    app = create_app(Settings(data_dir=tmp_path))
    with TestClient(app):
        pass
    printed = capsys.readouterr().err
    assert f"Setup code: {setup_code.code_for(app.state.ctx)}" in printed
    app.state.ctx.users.create("alex", "Alex", PASSWORD)
    again = create_app(Settings(data_dir=tmp_path))
    with TestClient(again):
        pass
    assert "Setup code" not in capsys.readouterr().err
