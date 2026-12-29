"""Twitch's Live now row on the TVs (#343), from Home Assistant's Twitch integration.

Home Assistant's Twitch integration (`twitch`) makes one sensor per followed
channel (and one for the signed-in account): state `streaming` or `offline`,
attributes `game`, `title`, `viewers`, `started_at`, `channel_picture` (the
channel's profile picture), and `entity_picture`, which is the stream's
thumbnail while it streams. The sensor takes the channel's device name, the
channel's display name. The integration does not expose the channel's login,
so the login the TV opens is the display name in lower case where that is a
valid login (Twitch display names differ from the login only by letter case,
except localized names, which open the Twitch app's home instead).

Who is live is read from this server's state store whenever a TV asks
(`GET /api/tv/twitch`); the sensors are found in Home Assistant's entity
registry by their platform. Pictures go through this server
(`/media/twitch/image/<id>/<which>`), fetched from Twitch's image host or Home
Assistant and kept in memory for a few minutes: a TV never needs Home
Assistant's address or token.
"""

from __future__ import annotations

import hashlib
import io
import re
import time
from collections.abc import Awaitable, Callable, Iterable
from typing import Any
from urllib.parse import urlsplit

import httpx

from homeframe.core.logging import get_logger

log = get_logger(__name__)

PLATFORM = "twitch"
STREAMING = "streaming"
#: Twitch logins: 4 to 25 letters, digits and underscores (a few old ones are shorter).
LOGIN = re.compile(r"^[a-z0-9_]{1,25}$")
#: The hosts a picture may come from when Home Assistant gives a full address:
#: Twitch's image host. Anything else is not fetched.
PICTURE_HOSTS = ("static-cdn.jtvnw.net",)
WHICH = ("thumb", "avatar")
#: The size the TV draws each picture at (16:9 card, round mark).
SIZES = {"thumb": (480, 270), "avatar": (96, 96)}
#: Twitch refreshes a stream's thumbnail every few minutes; HA reads every five.
PICTURE_TTL = 240.0
KEEP_PICTURES = 80
FETCH_TIMEOUT = 6.0
MAX_PICTURE_BYTES = 4 * 1024 * 1024
MAX_CHANNELS = 30

Fetch = Callable[[str, dict[str, str]], Awaitable[tuple[bytes, str] | None]]


def channel_id(entity_id: str) -> str:
    """A channel's id for the TV: short, stable, and not the entity id itself."""
    return hashlib.sha256(entity_id.encode()).hexdigest()[:16]


def login_of(name: str) -> str:
    """The channel's login from its display name, or "" when it cannot be one."""
    login = (name or "").strip().lower()
    return login if LOGIN.match(login) else ""


def _text(value: Any, limit: int = 140) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _viewers(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float) and value >= 0:
        return int(value)
    return None


def _picture_version(url: Any) -> str:
    return hashlib.sha256(url.encode()).hexdigest()[:10] if isinstance(url, str) and url else ""


def channel_of(
    entity_id: str, state: dict[str, Any] | None, name: str = ""
) -> dict[str, Any] | None:
    """One live channel as the TV draws it, or None when it is not streaming."""
    if not state or state.get("state") != STREAMING:
        return None
    attrs = state.get("attributes") or {}
    shown = _text(name, 60) or _text(attrs.get("friendly_name"), 60)
    if not shown:
        return None
    cid = channel_id(entity_id)
    thumb = _picture_version(attrs.get("entity_picture"))
    avatar = _picture_version(attrs.get("channel_picture"))
    return {
        "id": cid,
        "name": shown,
        "login": login_of(shown),
        "game": _text(attrs.get("game"), 80),
        "title": _text(attrs.get("title")),
        "viewers": _viewers(attrs.get("viewers")),
        "started_at": _text(attrs.get("started_at"), 40),
        # The version makes a new thumbnail a new address for the TV's image cache.
        "thumbnail": f"/media/twitch/image/{cid}/thumb?v={thumb}" if thumb else "",
        "avatar": f"/media/twitch/image/{cid}/avatar?v={avatar}" if avatar else "",
    }


def live_now(channels: Iterable[tuple[str, dict[str, Any] | None, str]]) -> list[dict[str, Any]]:
    """The channels streaming now, most watched first (then by name)."""
    out = [c for eid, state, name in channels if (c := channel_of(eid, state, name)) is not None]
    out.sort(key=lambda c: (-(c["viewers"] or 0), c["name"].lower()))
    return out[:MAX_CHANNELS]


def picture_source(attrs: dict[str, Any], which: str) -> str:
    """Which picture of a channel: the stream's thumbnail or the channel's own."""
    value = attrs.get("entity_picture" if which == "thumb" else "channel_picture")
    return value if isinstance(value, str) else ""


def allowed_absolute(url: str) -> bool:
    """A full address is fetched only from Twitch's image host, over https."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    host = parts.hostname or ""
    return parts.scheme == "https" and host in PICTURE_HOSTS and not parts.username


def ha_relative(path: str) -> bool:
    return path.startswith("/") and not path.startswith("//")


def fit(body: bytes, which: str) -> tuple[bytes, str]:
    """The picture at the size the TV draws it, as a JPEG; as it came when it can't be read."""
    try:
        from PIL import Image

        with Image.open(io.BytesIO(body)) as image:
            image = image.convert("RGB")
            image.thumbnail(SIZES[which])
            out = io.BytesIO()
            image.save(out, "JPEG", quality=82)
            return out.getvalue(), "image/jpeg"
    except Exception:  # noqa: BLE001 - a picture Pillow can't read goes through as it is
        return body, "application/octet-stream"


class TwitchLive:
    """Who of the followed channels is live now, and their pictures."""

    def __init__(
        self,
        entities: Callable[[], list[tuple[str, str]]],
        state: Callable[[str], Awaitable[dict[str, Any] | None]],
        fetch: Fetch,
        ha_base: Callable[[], tuple[str, str] | None] = lambda: None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        # (entity id, its device's name) of every Twitch sensor
        self._entities = entities
        self._state = state
        self._fetch = fetch
        self._ha_base = ha_base
        self._clock = clock
        self._pictures: dict[tuple[str, str, str], tuple[float, bytes, str]] = {}

    async def _channels(self) -> list[tuple[str, dict[str, Any] | None, str]]:
        found = []
        for entity_id, name in self._entities()[: MAX_CHANNELS * 2]:
            found.append((entity_id, await self._state(entity_id), name))
        return found

    def has_sensors(self) -> bool:
        return bool(self._entities())

    async def live(self) -> list[dict[str, Any]]:
        return live_now(await self._channels())

    async def picture(self, cid: str, which: str) -> tuple[bytes, str] | None:
        """A live channel's thumbnail or profile picture, or None."""
        if which not in WHICH:
            return None
        for entity_id, state, _name in await self._channels():
            if channel_id(entity_id) != cid or not state:
                continue
            source = picture_source(state.get("attributes") or {}, which)
            return await self._picture(source, which, cid) if source else None
        return None

    async def _picture(self, source: str, which: str, cid: str) -> tuple[bytes, str] | None:
        key = (cid, which, source)
        held = self._pictures.get(key)
        now = self._clock()
        if held is not None and now - held[0] < PICTURE_TTL:
            return held[1], held[2]
        headers: dict[str, str] = {}
        if allowed_absolute(source):
            url = source
        elif ha_relative(source) and (ha := self._ha_base()) is not None:
            base, token = ha
            url = base.rstrip("/") + source
            if token:
                headers["Authorization"] = f"Bearer {token}"
        else:
            return None
        got = await self._fetch(url, headers)
        if got is None:
            return (held[1], held[2]) if held is not None else None
        body, kind = fit(got[0], which)
        self._pictures[key] = (now, body, kind)
        if len(self._pictures) > KEEP_PICTURES:
            oldest = sorted(self._pictures, key=lambda k: self._pictures[k][0])
            for old in oldest[: len(self._pictures) - KEEP_PICTURES]:
                self._pictures.pop(old, None)
        return body, kind


async def http_fetch(url: str, headers: dict[str, str]) -> tuple[bytes, str] | None:
    """One picture over HTTP; None for anything but a 200 with an image."""
    try:
        async with httpx.AsyncClient(timeout=FETCH_TIMEOUT, follow_redirects=False) as client:
            response = await client.get(url, headers=headers)
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        # The class name only: the address can carry an access token.
        log.info("twitch_picture_failed", error=type(exc).__name__)
        return None
    if response.status_code != 200 or len(response.content) > MAX_PICTURE_BYTES:
        log.info("twitch_picture_failed", status=response.status_code)
        return None
    return response.content, response.headers.get("content-type") or "image/jpeg"


def twitch_of(ctx: Any) -> TwitchLive:
    """The one reader per context, over its HA registry and state store."""
    found = getattr(ctx, "_twitch_live", None)
    if found is not None:
        return found
    held: set[str] = set()

    def entities() -> list[tuple[str, str]]:
        registry = getattr(ctx, "registry", None)
        if registry is None:
            return []
        out = []
        for e in registry.snapshot.entities.values():
            if e.platform == PLATFORM and e.domain == "sensor" and not e.disabled:
                out.append((e.entity_id, e.device_name or ""))
        return sorted(out)

    async def state(entity_id: str) -> dict[str, Any] | None:
        states = getattr(ctx, "states", None)
        if states is None:
            return None
        if entity_id not in held and ctx.ha.is_connected:
            # Held from the first ask, so it streams here from then on.
            await states.acquire([entity_id], wait_timeout=0.5)
            held.add(entity_id)
        return states.get(entity_id)

    def ha_base() -> tuple[str, str] | None:
        from homeframe.ha.urls import rest_url

        connection = ctx.ha_config.get()
        if connection is None:
            return None
        return rest_url(connection.base_url, ""), ctx.ha_config.get_token() or ""

    service = TwitchLive(entities, state, http_fetch, ha_base)
    ctx._twitch_live = service
    return service
