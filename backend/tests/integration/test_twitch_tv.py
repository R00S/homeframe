"""Twitch's Live now row end to end on the TV listener (#343): a TV with the row on
reads who is live and their pictures with its device token; a TV with it off, or
an unknown one, gets nothing. Home Assistant's Twitch sensors are a stand-in."""

from __future__ import annotations

import io
import json
import time

import pytest
from fastapi.testclient import TestClient

from homeframe.media.twitch import TwitchLive, channel_id
from homeframe.tv import config as tv_config
from homeframe.tv import server, tv_api
from homeframe.tv import store as tv_store
from homeframe.tv.tv_api import token_hash

THUMB = "https://static-cdn.jtvnw.net/previews-ttv/live_user_pixelbaker-x.jpg"

STATES = {
    "sensor.pixelbaker": {"state": "streaming", "attributes": {
        "friendly_name": "PixelBaker", "game": "Cozy Farm", "title": "Turnips", "viewers": 85,
        "entity_picture": THUMB, "channel_picture": THUMB + "?avatar"}},
    "sensor.quiet_cat": {"state": "offline", "attributes": {"friendly_name": "quiet_cat"}},
}


@pytest.fixture(autouse=True)
def tv_data(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    monkeypatch.setenv("HOMEFRAME_TV_BUNDLED", str(tmp_path / "bundled"))
    (tmp_path / "bundled").mkdir()


@pytest.fixture
def fetched(monkeypatch) -> list[str]:
    asked: list[str] = []

    async def state(entity_id: str):
        return STATES.get(entity_id)

    async def fetch(url: str, _headers: dict):
        from PIL import Image

        asked.append(url)
        out = io.BytesIO()
        Image.new("RGB", (640, 360), (20, 20, 20)).save(out, "PNG")
        return out.getvalue(), "image/png"

    live = TwitchLive(lambda: [(e, "") for e in sorted(STATES)], state, fetch)
    monkeypatch.setattr(tv_api, "twitch", live)
    return asked


def _tv(tv_id: str, token: str, config: dict | None = None):
    tv_store.x(
        "insert into tvs (id, room, name, token_hash, config, created, app_version) "
        "values (?,?,?,?,?,?,?)",
        tv_id, tv_id, "Den TV", token_hash(token), json.dumps(config or {}), time.time(), "1.0",
    )
    return {"x-device-token": token}


def test_a_tv_with_the_row_on_reads_who_is_live_and_their_pictures(admin_client, fetched) -> None:
    tv = TestClient(server.create_tv_app())
    on = _tv("den", "den-secret", {"twitch_live": True})
    off = _tv("kitchen", "kitchen-secret", {})

    live = tv.get("/api/tv/twitch", headers=on).json()["live"]
    assert [(c["name"], c["login"], c["game"], c["viewers"]) for c in live] == [
        ("PixelBaker", "pixelbaker", "Cozy Farm", 85)]
    assert "jtvnw" not in json.dumps(live)
    assert tv.get("/api/tv/twitch", headers=off).json() == {"live": []}
    # Home Assistant has the sensors: the TV's own Settings offers the row.
    assert tv.get("/api/tv/config", headers=off).json()["twitch"] is True
    assert tv.get("/api/tv/twitch", headers={"x-device-token": "nope"}).status_code == 401

    thumb = live[0]["thumbnail"]
    image = tv.get(thumb, headers=on)
    assert image.status_code == 200 and image.headers["content-type"] == "image/jpeg"
    assert fetched == [THUMB]
    # The TV's image loader may send its token in the address instead.
    assert tv.get(thumb.split("?")[0] + "?t=den-secret").status_code == 200
    assert tv.get(thumb).status_code == 401
    assert tv.get(live[0]["avatar"], headers=on).status_code == 200
    # Not a channel that is live, not a picture it has, not an id at all.
    offline = channel_id("sensor.quiet_cat")
    assert tv.get(f"/media/twitch/image/{offline}/thumb", headers=on).status_code == 404
    live_id = channel_id("sensor.pixelbaker")
    assert tv.get(f"/media/twitch/image/{live_id}/banner", headers=on).status_code == 404
    assert tv.get("/media/twitch/image/..%2Fx/thumb", headers=on).status_code == 404


def test_a_bare_tv_app_has_no_live_channels(admin_client, monkeypatch) -> None:
    monkeypatch.setattr(tv_api, "twitch", None)
    tv = TestClient(server.create_tv_app())
    headers = _tv("den", "den-secret", {"twitch_live": True})
    assert tv.get("/api/tv/twitch", headers=headers).json() == {"live": []}
    assert tv.get("/api/tv/config", headers=headers).json()["twitch"] is False
    assert tv.get(f"/media/twitch/image/{'0' * 16}/thumb", headers=headers).status_code == 404


def test_the_row_is_off_by_default_and_a_tv_may_turn_it_on_itself() -> None:
    assert tv_config.BASE["twitch_live"] is False
    assert tv_config.default_config("den")["twitch_live"] is False
    assert "twitch_live" in tv_api.TV_EDITABLE
