"""Tiles for any device, and more than a row of them (api/window.py, core/device_tiles.py)."""

from __future__ import annotations

import pytest

from tests.conftest import AdminClient, without_session
from tests.doubles.mock_ha import VALID_TOKEN, MockHA, threaded_mock_ha


def _state(eid: str, state: str, **attributes) -> dict:
    return {
        "entity_id": eid,
        "state": state,
        "attributes": attributes,
        "last_changed": "2026-10-28T00:00:00+00:00",
        "last_updated": "2026-10-28T00:00:00+00:00",
        "context": {"id": "01", "parent_id": None, "user_id": None},
    }


DEVICES = {
    "sensor.washer_power": _state(
        "sensor.washer_power", "412", unit_of_measurement="W", device_class="power",
        friendly_name="Washer power",
    ),
    "sensor.kitchen_temperature": _state(
        "sensor.kitchen_temperature", "70.5", unit_of_measurement="°F",
        device_class="temperature", friendly_name="Kitchen temperature",
    ),
    "switch.coffee": _state("switch.coffee", "off", friendly_name="Coffee maker"),
    "lock.back_door": _state("lock.back_door", "locked", friendly_name="Back door"),
    "vacuum.rosie": _state("vacuum.rosie", "docked", friendly_name="Rosie"),
    "alarm_control_panel.house": _state(
        "alarm_control_panel.house", "disarmed", code_format="number", friendly_name="House alarm",
    ),
    "button.restart": _state("button.restart", "unknown", friendly_name="Restart"),
}

#: The room's own kinds, from another room (#357): picked from the list too.
ELSEWHERE = {
    "light.porch": _state("light.porch", "off", friendly_name="Porch light"),
    "cover.study_blind": _state("cover.study_blind", "closed", friendly_name="Study blind"),
    "fan.ceiling": _state("fan.ceiling", "off", friendly_name="Ceiling fan"),
    "climate.hall": _state("climate.hall", "heat", temperature=68, friendly_name="Hall"),
    "media_player.den": _state("media_player.den", "idle", friendly_name="Den speaker"),
    "camera.front_door": _state("camera.front_door", "idle", friendly_name="Front door"),
}


@pytest.fixture
def ha() -> MockHA:
    with threaded_mock_ha() as runner:
        server = runner.mock
        server.state.entity_registry.extend(
            [
                {"entity_id": "light.kitchen_group", "original_name": "Kitchen lights",
                 "area_id": "kitchen"},
                {"entity_id": "vacuum.rosie", "original_name": "Rosie", "area_id": "kitchen"},
            ]
        )
        server.state.states.update(
            {
                "light.kitchen_group": _state(
                    "light.kitchen_group", "on", entity_id=["light.kitchen_main"],
                    friendly_name="Kitchen lights",
                ),
                **DEVICES,
                **ELSEWHERE,
            }
        )
        yield server


@pytest.fixture
def connected(admin_client: AdminClient, ha: MockHA) -> AdminClient:
    admin_client.post("/api/setup/ha", json={"base_url": ha.http_url, "token": VALID_TOKEN})
    return admin_client


def _tiles(client: AdminClient) -> list[dict]:
    board = client.get("/api/dashboards/kitchen-window").json()
    return board["pages"][0]["widgets"][0]["config"]["tiles"]


def test_a_rooms_vacuum_is_offered_and_never_picked_for_anybody(connected: AdminClient) -> None:
    body = connected.get("/api/window/rooms/kitchen").json()
    by_key = {c["key"]: c for c in body["candidates"]}
    assert by_key["vacuum:vacuum.rosie"]["kind"] == "vacuum"
    assert "vacuum:vacuum.rosie" not in [p["key"] for p in body["pick"]["tiles"]]


def test_energy_is_offered_once_home_assistant_has_a_grid_source(
    connected: AdminClient, ha: MockHA
) -> None:
    keys = [c["key"] for c in connected.get("/api/window/rooms/kitchen").json()["candidates"]]
    assert "energy" not in keys, "no energy dashboard, no energy tile"
    ha.energy_prefs = {
        "energy_sources": [{"type": "grid", "flow_from": [{"stat_energy_from": "sensor.grid"}]}]
    }
    body = connected.get("/api/window/rooms/kitchen").json()
    energy = next(c for c in body["candidates"] if c["key"] == "energy")
    assert energy["kind"] == "energy"
    out = connected.put(
        "/api/window/rooms/kitchen", json={"tiles": [{"key": "lights"}, {"key": "energy"}]}
    )
    assert out.status_code == 200, out.text
    assert [t["kind"] for t in _tiles(connected)] == ["light", "energy"]


def test_any_device_becomes_the_tile_it_suits(connected: AdminClient) -> None:
    pick = {
        "tiles": [
            {"key": "device:sensor.washer_power"},
            {"key": "device:sensor.kitchen_temperature", "label": "Inside"},
            {"key": "device:switch.coffee"},
            {"key": "device:lock.back_door"},
            {"key": "device:alarm_control_panel.house"},
        ]
    }
    out = connected.put("/api/window/rooms/kitchen", json=pick)
    assert out.status_code == 200, out.text
    tiles = _tiles(connected)
    assert [(t["kind"], t["entity"], t["label"]) for t in tiles] == [
        ("power", "sensor.washer_power", "Washer power"),
        ("sensor", "sensor.kitchen_temperature", "Inside"),
        ("switch", "switch.coffee", "Coffee maker"),
        ("lock", "lock.back_door", "Back door"),
        ("alarm", "alarm_control_panel.house", "House alarm"),
    ]
    # Asked again, the room says it has them, each under its own key and kind.
    again = connected.get("/api/window/rooms/kitchen").json()
    assert [p["key"] for p in again["pick"]["tiles"]][:2] == [
        "device:sensor.washer_power", "device:sensor.kitchen_temperature",
    ]
    by_key = {c["key"]: c for c in again["candidates"]}
    assert by_key["device:sensor.washer_power"]["kind"] == "power"


def test_a_rooms_own_kinds_come_from_the_list_too(connected: AdminClient) -> None:
    """One more light for the kitchen, a fan, a speaker or a camera from
    another room is a pick from the list (#357), and stays on a republish."""
    keys = ["lights", *(f"device:{eid}" for eid in ELSEWHERE)]
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": [{"key": k} for k in keys]})
    assert out.status_code == 200, out.text
    tiles = _tiles(connected)
    assert [t["kind"] for t in tiles] == [
        "light", "light", "cover", "fan", "climate", "media", "camera",
    ]
    porch = tiles[1]
    assert (porch["entity"], porch["entities"], porch["label"]) == (
        "light.porch", ["light.porch"], "Porch light",
    )
    assert "light.porch" not in tiles[0].get("entities", []), "the room's lights are their own tile"
    assert tiles[-1]["camera"] == "camera.front_door"
    assert "entity" not in tiles[-1]

    # Asked again and published as it says, the board is the same.
    again = connected.get("/api/window/rooms/kitchen").json()
    picked = [{"key": p["key"], "label": p.get("label")} for p in again["pick"]["tiles"]]
    assert len(picked) == len(keys)
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": picked})
    assert out.status_code == 200, out.text
    assert _tiles(connected) == tiles


def test_a_light_the_rooms_lights_hold_stays_its_own_tile(connected: AdminClient) -> None:
    """A light picked from the list that the room's Lights tile also holds is
    its own tile on a re-read, not folded back into the Lights (#366)."""
    keys = ["lights", "device:light.kitchen_group"]
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": [{"key": k} for k in keys]})
    assert out.status_code == 200, out.text
    tiles = _tiles(connected)
    assert [(t["kind"], t.get("picked")) for t in tiles] == [("light", None), ("light", True)]
    again = connected.get("/api/window/rooms/kitchen").json()
    assert [p["key"] for p in again["pick"]["tiles"]] == keys
    picked = [{"key": p["key"], "label": p.get("label")} for p in again["pick"]["tiles"]]
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": picked})
    assert out.status_code == 200, out.text
    assert _tiles(connected) == tiles

    # On its own, without the room's Lights tile: still the one light.
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": [{"key": keys[1]}]})
    assert out.status_code == 200, out.text
    again = connected.get("/api/window/rooms/kitchen").json()
    assert [p["key"] for p in again["pick"]["tiles"]] == [keys[1]]


def test_a_devices_kind_can_be_changed_to_another_it_suits(connected: AdminClient) -> None:
    out = connected.put(
        "/api/window/rooms/kitchen",
        json={"tiles": [
            {"key": "device:sensor.washer_power", "kind": "appliance", "label": "Washer"},
        ]},
    )
    assert out.status_code == 200, out.text
    assert [(t["kind"], t["label"]) for t in _tiles(connected)] == [("appliance", "Washer")]
    # Kept on a republish that does not say the kind again.
    connected.put("/api/window/rooms/kitchen",
                  json={"tiles": [{"key": "device:sensor.washer_power", "label": "Washer"}]})
    assert _tiles(connected)[0]["kind"] == "appliance"


@pytest.mark.parametrize(
    ("pick", "words"),
    [
        ({"key": "device:switch.coffee", "kind": "lock"}, "does not suit"),
        ({"key": "device:button.restart"}, "cannot be a tile"),
        ({"key": "device:sensor.not_there"}, "not in Home Assistant"),
    ],
)
def test_a_pick_that_cannot_be_a_tile_is_refused(
    connected: AdminClient, pick: dict, words: str
) -> None:
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": [pick]})
    assert out.status_code == 422
    assert words in out.text


def test_a_board_holds_more_than_a_row(connected: AdminClient) -> None:
    keys = ["lights", *(f"device:{eid}" for eid in DEVICES if not eid.startswith("button."))]
    assert len(keys) > 6
    out = connected.put("/api/window/rooms/kitchen", json={"tiles": [{"key": k} for k in keys]})
    assert out.status_code == 200, out.text
    assert len(_tiles(connected)) == len(keys), "the tiles past the row go to a second page"
    too_many = connected.put(
        "/api/window/rooms/kitchen", json={"tiles": [{"key": "lights"}] * 25}
    )
    assert too_many.status_code == 422


def test_the_preview_draws_unpublished_picks_and_changes_nothing(connected: AdminClient) -> None:
    """Rooms' preview of tiles picked and not published (#332): the board as
    Publish would make it, with nothing saved, published or told to a screen."""
    first = connected.put(
        "/api/window/rooms/kitchen", json={"tiles": [{"key": "device:switch.coffee"}]}
    )
    assert first.status_code == 200, first.text
    before = connected.get("/api/dashboards/kitchen-window").json()
    versions = connected.get("/api/dashboards/kitchen-window/versions")

    out = connected.post(
        "/api/window/rooms/kitchen/preview",
        json={
            "tiles": [{"key": "device:switch.coffee"}, {"key": "device:lock.back_door"}],
            "assign": True,
        },
    )
    assert out.status_code == 200, out.text
    body = out.json()
    assert body["board_id"] == "kitchen-window"
    assert [(t["kind"], t["entity"]) for t in body["window"]["tiles"]] == [
        ("switch", "switch.coffee"), ("lock", "lock.back_door"),
    ]
    # What the framed draft asks its socket for: the new tile's entity among them.
    assert "lock.back_door" in body["entity_ids"]
    assert "arrange" in body and "named_pages" in body

    # Nothing moved: the board, its draft and its versions are as they were.
    assert connected.get("/api/dashboards/kitchen-window").json() == before
    assert connected.get("/api/dashboards/kitchen-window/versions").text == versions.text
    assert [t["entity"] for t in _tiles(connected)] == ["switch.coffee"]


def test_the_preview_is_an_admins_and_refuses_what_publish_refuses(connected: AdminClient) -> None:
    refused = connected.post(
        "/api/window/rooms/kitchen/preview", json={"tiles": [{"key": "device:button.restart"}]}
    )
    assert refused.status_code == 422
    assert "cannot be a tile" in refused.text
    with without_session(connected) as anonymous:
        out = anonymous.post("/api/window/rooms/kitchen/preview", json={"tiles": []})
    assert out.status_code in (401, 403)


def test_home_hears_when_a_published_boards_device_leaves_home_assistant(
    connected: AdminClient, ha: MockHA
) -> None:
    """The status names the board, the tile and the device once it is gone
    (#357, core/board_devices.py): not only on Check for problems or Publish."""
    import time

    out = connected.put(
        "/api/window/rooms/kitchen", json={"tiles": [{"key": "device:switch.coffee"}]}
    )
    assert out.status_code == 200, out.text
    before = connected.get("/api/status").json()["gone_devices"]
    assert not [row for row in before if row["entity_id"] == "switch.coffee"]
    ha.state.states.pop("switch.coffee")
    # Published since the last check: the status asks for another, and says what it found.
    deadline = time.monotonic() + 10
    found: list = []
    while time.monotonic() < deadline and not found:
        rows = connected.get("/api/status").json()["gone_devices"]
        found = [row for row in rows if row["entity_id"] == "switch.coffee"]
        time.sleep(0.2)
    assert found == [{
        "board_id": "kitchen-window", "board_name": found[0]["board_name"] if found else "",
        "place": "tile", "label": "Coffee maker", "entity_id": "switch.coffee",
        # Its key on the board, for Home's link straight to that tile's Replace with….
        "tile_key": found[0].get("tile_key") if found else "",
    }]
    assert found[0]["tile_key"].startswith("switch:switch.coffee")
