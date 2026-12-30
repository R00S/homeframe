"""Games with phones as controllers (#355) over HTTP and the game socket
(api/games.py): off until switched on, a wall hosts, phones join by the QR
code's link or a typed code, rejoin with their token, a finished Kids' quiz
pays a household kid through the chores ledger, and a TV's ticket works once.
A made-up household; addresses are documentation ones."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from starlette.websockets import WebSocketDisconnect

from homeframe.auth.csrf import CSRF_COOKIE_NAME, CSRF_HEADER_NAME
from homeframe.chores.household import Member
from homeframe.core.logging import configure_logging
from homeframe.core.settings import Settings
from homeframe.games.sessions import Who
from tests.conftest import AdminClient, without_session
from tests.integration.test_chores_rewards_api import CSRF, as_panel, sign_in
from tests.integration.test_send_page import SHELL

WS = "/api/games/ws"


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    (runtime / "index.html").write_text(SHELL, encoding="utf-8")
    s = Settings(data_dir=tmp_path, runtime_dir=runtime)
    configure_logging(s)
    return s


@pytest.fixture
def ctx(admin_client: AdminClient):
    return admin_client.raw.app.state.ctx


@pytest.fixture
def on(admin_client: AdminClient) -> None:
    switched = admin_client.put("/api/features/party_games", json={"enabled": True})
    assert switched.status_code == 200, switched.text


@pytest.fixture
def panel_token(admin_client: AdminClient) -> str:
    admin_client.post("/api/panels", json={"id": "kitchen", "name": "Kitchen"})
    return admin_client.post("/api/panels/kitchen/token").json()["token"]


@pytest.fixture
def robin(monkeypatch) -> Member:
    """A child of the house with their own signed-in phone (person.robin)."""
    member = Member(id="person_robin", name="Robin", entity_id="person.robin", kid=True)
    monkeypatch.setattr("homeframe.chores.household.household", lambda ctx: [member])
    return member


def _until(ws, test, most: int = 40) -> dict:
    for _ in range(most):
        msg = ws.receive_json()
        if test(msg):
            return msg
    raise AssertionError("never came")


def _state(phase: str):
    return lambda m: m.get("type") == "state" and m["session"]["phase"] == phase


def _join(raw, body: dict, headers: dict | None = None):
    raw.cookies.set(CSRF_COOKIE_NAME, CSRF)
    return raw.post("/api/games/join", json=body,
                    headers={CSRF_HEADER_NAME: CSRF, **(headers or {})})


def test_games_are_off_until_a_person_turns_them_on(admin_client, panel_token) -> None:
    assert admin_client.get("/api/features").json()  # the switches exist
    with without_session(admin_client) as raw:
        assert raw.get("/play").status_code == 404
        assert raw.get("/games/screen").status_code == 404
        headers = as_panel(raw, panel_token)
        assert raw.post("/api/games/screens", json={}, headers=headers).status_code == 404
        assert _join(raw, {"code": "AAAAA", "name": "Sam"}).status_code == 404
        with pytest.raises(WebSocketDisconnect) as closed, raw.websocket_connect(WS) as ws:
            ws.receive_json()
        assert closed.value.code == 4404


def test_the_pages_are_the_runtime_with_their_surface(admin_client, on) -> None:
    with without_session(admin_client) as raw:
        page = raw.get("/play?j=whatever")
        assert page.status_code == 200
        assert '"surface": "play"' in page.text and "<title>Play</title>" in page.text
        assert page.headers["referrer-policy"] == "no-referrer"
        assert page.headers["cache-control"] == "no-store"
        assert CSRF_COOKIE_NAME in page.cookies or CSRF_COOKIE_NAME in raw.cookies
        screen = raw.get("/games/screen?ticket=x")
        assert '"surface": "game-screen"' in screen.text


def test_a_wall_hosts_and_a_guest_phone_plays_the_quiz(admin_client, on, panel_token) -> None:
    with without_session(admin_client) as raw:
        assert raw.post("/api/games/screens", json={}).status_code in (401, 403)
        passed = raw.post("/api/games/screens", json={}, headers=as_panel(raw, panel_token))
        assert passed.status_code == 200, passed.text
        token = passed.json()["token"]
        offered = {g["id"]: g["offered"] for g in passed.json()["games"]}
        # Photo flashback is listed, not offered: this wall has no dated photos.
        assert offered == {"quiz": True, "trivia": True, "sketch": True, "photos": False}
        with raw.websocket_connect(WS) as screen:
            screen.send_json({"type": "hello", "screen": token})
            assert screen.receive_json()["type"] == "idle"
            screen.send_json({"type": "open", "game": "quiz", "options": {"count": 5}})
            lobby = _until(screen, _state("lobby"))["session"]
            assert len(lobby["code"]) == 5 and lobby["join"]
            # Not a member's phone: a guest, by the name typed.
            joined = _join(raw, {"secret": lobby["join"], "name": "Sam"})
            assert joined.status_code == 200, joined.text
            assert joined.json()["guest"] is True
            player = joined.json()["token"]
            assert raw.get("/api/chores/today").status_code == 401  # no house for a guest
            with raw.websocket_connect(WS) as phone:
                phone.send_json({"type": "hello", "player": player})
                mine = _until(phone, _state("lobby"))
                assert mine["you"]["name"] == "Sam" and mine["session"]["may_start"] is False
                # A guest's phone cannot start it; the screen can.
                phone.send_json({"type": "start"})
                screen.send_json({"type": "start"})
                answered = 0
                for _ in range(60):
                    mine = phone.receive_json()
                    if mine.get("type") != "state" or mine["session"]["phase"] == "results":
                        break
                    q = (mine["view"] or {}).get("q")
                    if q and q["n"] > answered:
                        answered = q["n"]
                        phone.send_json({"type": "move", "move": {"choice": 0, "n": q["n"]}})
                assert mine["session"]["phase"] == "results" and answered == 5
                done = _until(screen, _state("results"))
                assert done["session"]["players"][0]["name"] == "Sam"
                assert done["session"]["paid"] == {}


def test_a_typed_code_is_rate_limited_and_csrf_is_checked(admin_client, on, monkeypatch) -> None:
    from homeframe.api import games as games_api
    from homeframe.core.ratelimit import RateLimiter

    monkeypatch.setattr(games_api, "CODE_LIMITER", RateLimiter(3, 300))
    with without_session(admin_client) as raw:
        assert raw.post("/api/games/join", json={"code": "AAAAA"}).status_code == 403
        answers = [_join(raw, {"code": "ZZZZZ", "name": "Sam"}).status_code for _ in range(4)]
        assert answers == [404, 404, 404, 429]


def test_a_signed_in_kid_plays_as_themselves_and_is_paid_points(
    admin_client, ctx, on, panel_token, robin
) -> None:
    put = admin_client.put("/api/games/settings", json={
        "points_per_right": 2, "daily_points": 6, "tv_minutes": 0, "levels": {robin.id: 1}})
    assert put.status_code == 200, put.text
    assert put.json()["set_by"] == "admin"
    from homeframe.games.sessions import games_of

    games = games_of(ctx)
    session = games.open(games.screen(games.screen_pass("panel:kitchen")), "quiz", {"count": 5})
    with without_session(admin_client) as raw:
        headers = sign_in(raw, ctx, "robin", person="person.robin")
        joined = raw.post("/api/games/join", json={"code": session.code}, headers=headers)
        assert joined.status_code == 200, joined.text
        assert (joined.json()["name"], joined.json()["guest"]) == ("Robin", False)
        player = session.players[joined.json()["player"]]
        assert player.kid and player.person == robin.id
        games.start(session)
        assert session.state["players"][player.id]["level"] == 1
        for _ in range(5):
            me = session.state["players"][player.id]
            games.move(session, player, {"choice": me["q"]["answer"], "n": me["n"]})
    assert session.phase == "results"
    # Five right at two points each is ten; the day's cap is six.
    assert session.paid == {player.id: {"points": 6, "minutes": 0}}
    from homeframe.chores.service import chores_of

    assert chores_of(ctx).balances()[robin.id] == 6
    entry = chores_of(ctx).ledger(robin.id)[0]
    assert (entry["kind"], entry["approved_by"], entry["label"]) == ("game", "admin", "Kids' quiz")
    # Another quiz the same day pays nothing more.
    again = games.open(games.screen(games.screen_pass("panel:kitchen")), "quiz", {"count": 5})
    kid, _ = games.join(again, Who(person=robin.id, name="Robin", kid=True))
    games.start(again)
    for _ in range(5):
        me = again.state["players"][kid.id]
        games.move(again, kid, {"choice": me["q"]["answer"], "n": me["n"]})
    assert again.paid == {}


def test_only_the_admin_sets_what_games_pay(admin_client, ctx, on, panel_token) -> None:
    assert admin_client.put("/api/games/settings", json={"points_per_right": 11}).status_code == 422
    assert admin_client.put("/api/games/settings",
                            json={"levels": {"Robin!": 2}}).status_code == 422
    with without_session(admin_client) as raw:
        headers = as_panel(raw, panel_token)
        assert raw.put("/api/games/settings", json={}, headers=headers).status_code in (401, 403)
        viewer = sign_in(raw, ctx, "sam", person=None)
        assert raw.put("/api/games/settings", json={"points_per_right": 5},
                       headers=viewer).status_code == 403


@pytest.mark.adversarial
def test_a_player_token_opens_only_its_game(admin_client, ctx, on) -> None:
    from homeframe.games.sessions import games_of

    games = games_of(ctx)
    session = games.open(games.screen(games.screen_pass("panel:kitchen")), "quiz", None)
    _, player = games.join(session, Who(), "Sam")
    with without_session(admin_client) as raw:
        # Not a screen pass, not an admin, not a house key.
        with pytest.raises(WebSocketDisconnect) as closed, raw.websocket_connect(WS) as ws:
            ws.send_json({"type": "hello", "screen": player})
            ws.receive_json()
        assert closed.value.code == 4401
        assert raw.get("/api/chores/today", headers={"X-Panel-Token": player}).status_code == 401
        assert raw.get("/api/games/settings", headers={"X-Panel-Token": player}).status_code == 401
        # A face is only for the screens of that game, by its key.
        assert raw.get(f"/api/games/faces/{session.id}/x?k=nope").status_code == 404
        games.end(session)
        with raw.websocket_connect(WS) as ws:
            ws.send_json({"type": "hello", "player": player})
            assert ws.receive_json() == {"type": "ended"}


def test_a_tv_gets_its_page_with_a_ticket_that_works_once(admin_client, ctx, on) -> None:
    from homeframe.tv.tv_api import game_answer

    answer = game_answer(ctx, "living", "192.0.2.5")
    assert answer["ok"] is True
    assert answer["url"].startswith(f"http://192.0.2.5:{ctx.settings.port}/games/screen?ticket=")
    ticket = answer["url"].split("ticket=", 1)[1]
    with without_session(admin_client) as raw:
        first = raw.post("/api/games/screens", json={"ticket": ticket})
        assert first.status_code == 200, first.text
        assert raw.post("/api/games/screens", json={"ticket": ticket}).status_code == 401
    from homeframe.games.sessions import games_of

    assert games_of(ctx).screen(first.json()["token"]).host == "tv:living"
    admin_client.put("/api/features/party_games", json={"enabled": False})
    assert game_answer(ctx, "living", "192.0.2.5")["ok"] is False


def test_the_settings_say_nothing_pays_until_set(admin_client, on) -> None:
    got = admin_client.get("/api/games/settings").json()
    assert (got["points_per_right"], got["tv_minutes"], got["set_by"]) == (0, 0, None)
    assert json.dumps(got)


def test_games_count_as_tv_time_only_when_the_house_picks_it(
    admin_client, ctx, on, monkeypatch
) -> None:
    """The household's choice (#355): off out of the box (games neither counted
    nor stopped by TV time); on, every TV's config says so at once."""
    from types import SimpleNamespace

    from homeframe.tv import tv_api, tvs

    monkeypatch.setattr(tv_api, "permissions", SimpleNamespace(ctx=ctx))
    pushes: list[int] = []

    async def push_all() -> None:
        pushes.append(1)

    monkeypatch.setattr(tvs, "push_all", push_all)
    assert admin_client.get("/api/games/settings").json()["counts_as_tv_time"] is False
    assert tv_api._games_here() == {"games": True}

    put = admin_client.put("/api/games/settings", json={"counts_as_tv_time": True})
    assert put.status_code == 200, put.text
    assert put.json()["counts_as_tv_time"] is True
    assert tv_api._games_here() == {"games": True, "games_tv_time": True}
    assert pushes == [1]
    # Saving the same choice again tells the TVs nothing new.
    admin_client.put("/api/games/settings", json={"counts_as_tv_time": True, "points_per_right": 1})
    assert pushes == [1]

    admin_client.put("/api/games/settings", json={"counts_as_tv_time": False})
    assert tv_api._games_here() == {"games": True}
    assert pushes == [1, 1]
    # Games off: no Games button, and nothing about TV time either.
    admin_client.put("/api/games/settings", json={"counts_as_tv_time": True})
    admin_client.put("/api/features/party_games", json={"enabled": False})
    assert tv_api._games_here() == {}


def test_a_photo_game_serves_its_picture_to_its_screens_only(
    admin_client, ctx, on, monkeypatch, tmp_path
) -> None:
    """Photo flashback (#355): the picture asked about comes from the game's
    own address with the screens' key; a wrong key, another index or a game
    that ended get nothing."""
    import asyncio

    from homeframe.games import photos
    from homeframe.games.sessions import games_of
    from homeframe.pictures import library

    pool = [photos.Photo(f"i/asset-{i}", 2015 + i) for i in range(4)]

    async def find(ctx, host, rng=None):
        return pool

    picture = tmp_path / "asset.webp"
    picture.write_bytes(b"RIFF....WEBPVP8 ")

    async def image_path(kind, ref, size):
        return str(picture) if (kind, ref) == ("i", "asset-2") else None

    monkeypatch.setattr(photos, "find", find)
    monkeypatch.setattr(library, "image_path", image_path)
    games = games_of(ctx)
    passed = games.screen(games.screen_pass("panel:kitchen"))
    asyncio.run(games.warm(passed))
    session = games.open(passed, "photos", None)
    games.join(session, Who(), "Sam")
    games.start(session)
    base = f"/api/games/photos/{session.id}"
    with without_session(admin_client) as raw:
        got = raw.get(f"{base}/2?k={session.face_key}")
        assert got.status_code == 200 and got.content == picture.read_bytes()
        assert "no-store" in got.headers["cache-control"]
        assert raw.get(f"{base}/2?k=nope").status_code == 404
        assert raw.get(f"{base}/9?k={session.face_key}").status_code == 404
        assert raw.get(f"{base}/0?k={session.face_key}").status_code == 404
        games.end(session)
        assert raw.get(f"{base}/2?k={session.face_key}").status_code == 404
