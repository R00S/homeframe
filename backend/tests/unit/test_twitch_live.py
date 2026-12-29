"""Twitch's Live now row (#343, media/twitch.py): who is live from Home Assistant's
Twitch sensors, in the shape the TV draws, and their pictures through this server.
The sensors are made up here, in the shape HA's Twitch integration gives them."""

from __future__ import annotations

import io

import pytest

from homeframe.media import twitch
from homeframe.media.twitch import TwitchLive, channel_id, live_now, login_of

THUMB = "https://static-cdn.jtvnw.net/previews-ttv/live_user_pixelbaker-x.jpg"
AVATAR = "https://static-cdn.jtvnw.net/jtv_user_pictures/pixelbaker-profile_image-300x300.png"


def sensor(state: str = "streaming", **attrs) -> dict:
    base = {
        "friendly_name": "PixelBaker", "device_class": "enum",
        "options": ["offline", "streaming"], "followers": 1200,
        "game": "Cozy Farm", "title": "Planting turnips all evening", "viewers": 85,
        "started_at": "2026-12-29T18:00:00+00:00", "subscribed": False,
        "following": True, "entity_picture": THUMB, "channel_picture": AVATAR,
    }
    if state != "streaming":
        base["entity_picture"] = AVATAR
        for key in ("game", "title", "viewers", "started_at"):
            base[key] = None
    base.update(attrs)
    return {"state": state, "attributes": base}


def test_a_streaming_channel_is_drawn_with_its_game_title_and_pictures() -> None:
    live = live_now([("sensor.pixelbaker", sensor(), "PixelBaker")])
    cid = channel_id("sensor.pixelbaker")
    assert live == [{
        "id": cid, "name": "PixelBaker", "login": "pixelbaker", "game": "Cozy Farm",
        "title": "Planting turnips all evening", "viewers": 85,
        "started_at": "2026-12-29T18:00:00+00:00",
        "thumbnail": f"/media/twitch/image/{cid}/thumb?v={live[0]['thumbnail'].rsplit('=', 1)[1]}",
        "avatar": f"/media/twitch/image/{cid}/avatar?v={live[0]['avatar'].rsplit('=', 1)[1]}",
    }]
    # No address of Twitch's or Home Assistant's reaches the TV.
    assert "jtvnw" not in str(live) and "sensor." not in str(live)


def test_offline_unknown_and_nameless_channels_are_left_out() -> None:
    assert live_now([
        ("sensor.a", sensor("offline"), "A"),
        ("sensor.b", None, "B"),
        ("sensor.c", {"state": "unavailable", "attributes": {}}, "C"),
        ("sensor.d", sensor(friendly_name=""), ""),
    ]) == []


def test_most_watched_first_then_by_name() -> None:
    live = live_now([
        ("sensor.a", sensor(viewers=3), "zed"),
        ("sensor.b", sensor(viewers=None), "Amy"),
        ("sensor.c", sensor(viewers=900), "Big"),
        ("sensor.d", sensor(viewers=3), "abe"),
    ])
    assert [c["name"] for c in live] == ["Big", "abe", "zed", "Amy"]


def test_the_device_name_wins_over_a_renamed_entity() -> None:
    [one] = live_now([("sensor.my_fav", sensor(friendly_name="My favorite"), "PixelBaker")])
    assert (one["name"], one["login"]) == ("PixelBaker", "pixelbaker")
    [two] = live_now([("sensor.my_fav", sensor(friendly_name="Night_Owl_7"), "")])
    assert (two["name"], two["login"]) == ("Night_Owl_7", "night_owl_7")


@pytest.mark.parametrize("name,login", [
    ("PixelBaker", "pixelbaker"), ("night_owl_7", "night_owl_7"),
    # A localized display name is not the login: the Twitch app's home opens instead.
    ("夜のパン屋", ""), ("Two Words", ""), ("", ""), ("x" * 26, ""),
])
def test_the_login_is_the_display_name_only_where_it_can_be_one(name: str, login: str) -> None:
    assert login_of(name) == login


def test_a_new_thumbnail_is_a_new_address() -> None:
    [a] = live_now([("sensor.a", sensor(), "A")])
    [b] = live_now([("sensor.a", sensor(entity_picture=THUMB + "?2"), "A")])
    assert a["thumbnail"] != b["thumbnail"] and a["avatar"] == b["avatar"]


def test_texts_are_trimmed_and_odd_values_dropped() -> None:
    [c] = live_now([("sensor.a", sensor(title="t" * 500, viewers="lots", game=7), "A")])
    assert len(c["title"]) == 140 and c["viewers"] is None and c["game"] == ""


def _png() -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", (1920, 1080), (40, 90, 160)).save(out, "PNG")
    return out.getvalue()


class Fetches:
    def __init__(self, answer: tuple[bytes, str] | None = None) -> None:
        self.answer = answer if answer is not None else (_png(), "image/png")
        self.asked: list[tuple[str, dict]] = []

    async def __call__(self, url: str, headers: dict) -> tuple[bytes, str] | None:
        self.asked.append((url, headers))
        return self.answer


def service(states: dict, fetch: Fetches, ha=None, clock=lambda: 0.0) -> TwitchLive:
    async def state(entity_id: str):
        return states.get(entity_id)

    return TwitchLive(lambda: [(e, "") for e in sorted(states)], state, fetch,
                      ha_base=lambda: ha, clock=clock)


@pytest.mark.asyncio
async def test_a_thumbnail_comes_through_at_the_card_s_size_and_is_kept_a_while() -> None:
    fetch = Fetches()
    now = [0.0]
    live = service({"sensor.a": sensor()}, fetch, clock=lambda: now[0])
    cid = channel_id("sensor.a")
    body, kind = await live.picture(cid, "thumb")
    assert kind == "image/jpeg"
    from PIL import Image

    assert Image.open(io.BytesIO(body)).size == (480, 270)
    await live.picture(cid, "thumb")
    assert [url for url, _ in fetch.asked] == [THUMB]
    now[0] = twitch.PICTURE_TTL + 1
    await live.picture(cid, "thumb")
    assert len(fetch.asked) == 2
    await live.picture(cid, "avatar")
    assert fetch.asked[-1][0] == AVATAR


@pytest.mark.asyncio
async def test_pictures_come_only_from_twitch_s_host_or_home_assistant() -> None:
    fetch = Fetches()
    states = {
        "sensor.a": sensor(entity_picture="https://elsewhere.example/x.jpg"),
        "sensor.b": sensor(entity_picture="http://static-cdn.jtvnw.net/x.jpg"),
        "sensor.c": sensor(entity_picture="//static-cdn.jtvnw.net/x.jpg"),
        "sensor.d": sensor(entity_picture="/api/image_proxy/x?token=abc"),
    }
    live = service(states, fetch, ha=("http://ha.test:8123", "secret"))
    for eid in ("sensor.a", "sensor.b", "sensor.c"):
        assert await live.picture(channel_id(eid), "thumb") is None
    assert fetch.asked == []
    assert await live.picture(channel_id("sensor.d"), "thumb") is not None
    assert fetch.asked == [("http://ha.test:8123/api/image_proxy/x?token=abc",
                            {"Authorization": "Bearer secret"})]
    # No Home Assistant connection: a relative path has nowhere to come from.
    assert await service(states, Fetches()).picture(channel_id("sensor.d"), "thumb") is None


@pytest.mark.asyncio
async def test_an_unknown_channel_or_picture_and_a_failed_fetch_are_none() -> None:
    live = service({"sensor.a": sensor()}, Fetches())
    assert await live.picture("0" * 16, "thumb") is None
    assert await live.picture(channel_id("sensor.a"), "banner") is None
    broken = service({"sensor.a": sensor()}, Fetches())
    broken._fetch = _none
    assert await broken.picture(channel_id("sensor.a"), "thumb") is None


async def _none(_url: str, _headers: dict):
    return None


@pytest.mark.asyncio
async def test_a_failed_fetch_keeps_the_last_picture() -> None:
    fetch = Fetches()
    now = [0.0]
    live = service({"sensor.a": sensor()}, fetch, clock=lambda: now[0])
    first = await live.picture(channel_id("sensor.a"), "thumb")
    live._fetch = _none
    now[0] = twitch.PICTURE_TTL + 1
    assert await live.picture(channel_id("sensor.a"), "thumb") == first


def test_a_picture_pillow_cannot_read_goes_through_as_it_is() -> None:
    assert twitch.fit(b"not an image", "thumb") == (b"not an image", "application/octet-stream")


class _Registry:
    """The registry's snapshot, as ha/registry.py has it (a property)."""

    def __init__(self, entities) -> None:
        from homeframe.ha.registry import RegistrySnapshot

        self.snapshot = RegistrySnapshot(entities={e.entity_id: e for e in entities})


class _States:
    def __init__(self, states: dict) -> None:
        self.states, self.held = states, []

    async def acquire(self, ids, wait_timeout: float = 2.0) -> None:
        self.held.extend(ids)

    def get(self, entity_id: str):
        return self.states.get(entity_id)


def _entity(entity_id: str, platform: str = "twitch", device: str = "", disabled: bool = False):
    from homeframe.ha.registry import EntityInfo

    return EntityInfo(entity_id=entity_id, domain=entity_id.split(".")[0], name=entity_id,
                      area_id=None, area_name=None, device_id=None, device_name=device or None,
                      device_class="enum", unit_of_measurement=None, icon=None,
                      entity_category=None, disabled=disabled, hidden=False, platform=platform)


@pytest.mark.asyncio
async def test_the_house_s_twitch_sensors_are_found_by_their_platform_and_held() -> None:
    from types import SimpleNamespace

    states = _States({"sensor.pixelbaker": sensor(), "sensor.other": sensor()})
    ctx = SimpleNamespace(
        registry=_Registry([
            _entity("sensor.pixelbaker", device="PixelBaker"),
            _entity("sensor.other", platform="template"),
            _entity("sensor.off", disabled=True),
            _entity("binary_sensor.twitch_thing"),
        ]),
        states=states, ha=SimpleNamespace(is_connected=True),
        ha_config=SimpleNamespace(get=lambda: None, get_token=lambda: None),
    )
    live = twitch.twitch_of(ctx)
    assert twitch.twitch_of(ctx) is live
    assert live.has_sensors()
    assert [c["name"] for c in await live.live()] == ["PixelBaker"]
    assert states.held == ["sensor.pixelbaker"]
    await live.live()
    assert states.held == ["sensor.pixelbaker"], "held once, then it streams"
    empty = SimpleNamespace(registry=None, states=None, ha=None, ha_config=None)
    assert not twitch.twitch_of(empty).has_sensors()
