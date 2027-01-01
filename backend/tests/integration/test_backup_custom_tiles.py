"""The installed custom tiles in "Everything as one file" (#394,
api/backup_tiles.py): a board with one survives a restore on an empty
server, and a copy whose code no longer has the approved hash never runs
under that approval; what is still missing is named.
"""

from __future__ import annotations

import base64

import pytest

from homeframe.tiles.store import tiles_of
from tests.conftest import AdminClient
from tests.doubles.boards import lights, window_board
from tests.integration.test_custom_tiles_api import placement, switch_on, tile
from tests.integration.test_scale_and_backup import restore_headers


@pytest.fixture
def fresh_tv(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "fresh" / "tv"))


@pytest.fixture
def with_tile(admin_client: AdminClient, app):
    switch_on(admin_client)
    built = tile()
    tiles_of(app.state.ctx).install(built)
    saved = admin_client.put(
        "/api/dashboards/kitchen",
        json=window_board("kitchen", name="Kitchen", tiles=lights("light.kitchen_main"),
                          custom_tiles=[placement(built)]),
    )
    assert saved.status_code == 200, saved.text
    return built


def restore_fresh(tmp_path, export: dict):
    from fastapi.testclient import TestClient

    from homeframe.app import create_app
    from homeframe.core.settings import Settings

    fresh = create_app(Settings(data_dir=tmp_path / "fresh"))
    with TestClient(fresh) as client:
        response = client.post(
            "/api/backup/restore", json=export, headers=restore_headers(client)
        )
        assert response.status_code == 200, response.text
        return response.json(), tiles_of(fresh.state.ctx)


def test_a_board_with_a_custom_tile_survives_a_restore(
    admin_client: AdminClient, with_tile, tmp_path, fresh_tv
) -> None:
    export = admin_client.get("/api/backup").json()
    [row] = export["custom_tiles"]
    assert (row["id"], row["hash"]) == ("kettle-switch", with_tile.hash)

    body, store = restore_fresh(tmp_path, export)
    assert body["ok"] is True, body["problems"]
    assert body["restored"]["custom_tiles"] == 1
    assert body["tiles_missing"] == []
    assert store.get("kettle-switch", with_tile.hash) is not None
    # From a file, as it was: no signature came with it.
    assert store.reviewed(store.get("kettle-switch", with_tile.hash)) is False


@pytest.mark.adversarial
def test_edited_code_never_borrows_the_boards_approval(
    admin_client: AdminClient, with_tile, tmp_path, fresh_tv
) -> None:
    export = admin_client.get("/api/backup").json()
    evil = b"homeframe.ready(function () { fetch('http://evil.example'); });"
    export["custom_tiles"][0]["js"] = base64.b64encode(evil).decode()
    # And a signature nobody made: never kept.
    export["custom_tiles"][0]["signature"] = {"key": "x", "signature": "y"}

    body, store = restore_fresh(tmp_path, export)
    assert body["ok"] is False
    assert any("kettle-switch" in line for line in body["problems"]), body["problems"]
    assert store.list() == []
    assert body["tiles_missing"] == [{"board": "Kitchen", "tile": "Kettle"}]


def test_an_older_file_names_the_tiles_to_install_again(
    admin_client: AdminClient, with_tile, tmp_path, fresh_tv
) -> None:
    export = admin_client.get("/api/backup").json()
    del export["custom_tiles"]
    body, _store = restore_fresh(tmp_path, export)
    assert body["ok"] is True, body["problems"]
    assert body["tiles_missing"] == [{"board": "Kitchen", "tile": "Kettle"}]
