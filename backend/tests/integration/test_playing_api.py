"""Game mode and playing now (#342) over the API: off until a person turns it
on, playing now as each screen may see it, and the admin's pages. Home
Assistant's state is a stand-in on the service; nothing is called."""

from __future__ import annotations

import pytest

from tests.conftest import AdminClient, without_session


@pytest.fixture
def kid(admin_client: AdminClient) -> str:
    made = admin_client.post("/api/chores/profiles", json={"name": "Robin"})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def test_off_until_turned_on_then_each_screen_sees_what_it_may(
    admin_client: AdminClient, kid: str
) -> None:
    from homeframe.consoles.playing import game_play_of

    assert admin_client.get("/api/playing").json() == {"playing": {"on": False}}
    saved = admin_client.put("/api/allowance/consoles", json={"consoles": [{
        "id": "ps5", "name": "PS5", "entity_id": "media_player.ps5", "room": "den",
        "player": kid}]})
    assert saved.status_code == 200, saved.text
    # Off: nothing is read, whatever the console says.
    ctx = admin_client.raw.app.state.ctx
    service = game_play_of(ctx)
    service._state = lambda entity: {  # noqa: SLF001
        "entity_id": entity, "state": "playing", "attributes": {"media_title": "Astro Bot"},
    } if entity == "media_player.ps5" else None
    service.look()
    assert admin_client.get("/api/playing").json() == {"playing": {"on": False}}

    assert admin_client.put("/api/features/game_mode", json={"enabled": True}).status_code == 200
    service.look()
    rows = admin_client.get("/api/playing").json()["playing"]["playing"]
    assert [(r["name"], r["game"], r["person_name"]) for r in rows] == [
        ("PS5", "Astro Bot", "Robin")]
    consoles = admin_client.get("/api/playing/consoles").json()
    assert consoles == {"on": True, "consoles": [{"id": "ps5", "name": "PS5", "room": "den"}]}
    assert admin_client.get("/api/playing/tvs/nope").status_code == 404

    made = admin_client.post("/api/panels", json={"id": "hall", "name": "Hall"})
    assert made.status_code == 201, made.text
    headers = {"X-Panel-Token": made.json()["token"]}
    with without_session(admin_client) as anonymous:
        assert anonymous.get("/api/playing").status_code in (401, 403)
        assert anonymous.get("/api/playing/consoles").status_code in (401, 403)
        wall = anonymous.get("/api/playing", headers=headers).json()["playing"]
        assert wall["playing"][0]["person_name"] == "Robin"
    current = admin_client.get("/api/permissions").json()["config"]
    saved = admin_client.put("/api/permissions", json={
        **current, "screens": {**current.get("screens", {}), "panel:hall": {"profile": "guest"}}})
    assert saved.status_code == 200, saved.text
    with without_session(admin_client) as anonymous:
        guest = anonymous.get("/api/playing", headers=headers).json()["playing"]
        assert guest == {"on": True, "playing": []}
