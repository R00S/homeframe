"""Photos from Synology Photos: an album, the Personal Space or the Shared Space.

Opt-in like every picture source: nothing here runs until someone connects a
Synology NAS in Settings → Connections → Synology Photos and makes an album of
it in Design → Pictures. Then it is one more album kind of pictures/remote.py
(`kind = "synology"`): listed every `remote.ALBUM_REFRESH`, each picture
downloaded once, made screen-sized and kept, served like every other picture.

**The connection.** The NAS's address and a DSM account are ordinary config;
the account's password lives only in the encrypted secret store and never
crosses the API (`to_public` says whether one is stored), as Immich's key does
(pictures/immich.py). Requests go only to that address, never following a
redirect elsewhere.

**The API.** Synology's Web API (`/webapi/entry.cgi`). Signing in is
`SYNO.API.Auth` `login`, as Synology's *DSM Login Web API Guide* documents it,
with the password in the request's body, not its address; the session id
(`sid`) it returns is kept in memory and asked for again when DSM says it has
ended (codes 106, 107, 119). Synology Photos' own APIs are the ones its web
app and its mobile apps use; Synology has not published a guide for them, so
this follows what the Home Assistant Synology integration and the community's
references use:

- `SYNO.Foto.Browse.Album` `list`: the albums, for the admin to pick from.
- `SYNO.Foto.Browse.Item` `list` (with `album_id`, or without for the whole
  Personal Space) and `SYNO.FotoTeam.Browse.Item` `list` (the Shared Space):
  the items, a page at a time, with `additional=["thumbnail"]` for each one's
  `cache_key` (it changes when the photo is edited, so an edit is fetched
  again).
- `SYNO.Foto.Download` / `SYNO.FotoTeam.Download` `download`: a photo's
  original file, an iPhone's HEIC included (pictures/heif.py decodes it).
- `SYNO.Foto.Thumbnail` / `SYNO.FotoTeam.Thumbnail` `get` with `size=xl`: the
  picture Synology made (1280 px), for a Live Photo (whose original is a
  picture and a film) and when the original cannot be read.

Videos are left out. What this sends and how it reads the answers is checked
against answers recorded from those references
(tests/doubles/fake_synology.py); no real NAS has run it yet.
"""

from __future__ import annotations

import io
import json
from typing import Any
from urllib.parse import urlsplit

import httpx

from homeframe.core.logging import get_logger
from homeframe.storage.json_store import JsonCollection, RecordNotFound
from homeframe.storage.secrets import SecretStore

log = get_logger(__name__)

RECORD_ID = "synology_photos"
PASSWORD = "synology_photos.password"  # noqa: S105 - key name, not a credential
ENTRY = "/webapi/entry.cgi"
TIMEOUT = 30.0
#: Items asked for per page, and at most in an album (remote.MAX_LINKS).
PAGE = 100
MOST = 500
MAX_DOWNLOAD = 30 * 1024 * 1024
#: An album's `source`: `album:<id>`, or a whole space.
PERSONAL, SHARED = "personal", "shared"
#: DSM's codes for a session that is over: sign in again.
SESSION_OVER = frozenset({106, 107, 119})
#: SYNO.API.Auth's own codes (DSM Login Web API Guide), said the household's way.
LOGIN_ERRORS = {
    400: "Synology refused the account name or password.",
    401: "That Synology account is turned off.",
    402: "That Synology account may not use Synology Photos.",
    403: "That Synology account asks for a 2-step verification code. Use an account "
         "without 2-step verification for Homeframe.",
    404: "That Synology account asks for a 2-step verification code. Use an account "
         "without 2-step verification for Homeframe.",
    406: "That Synology account must use 2-step verification. Use an account without "
         "it for Homeframe.",
    407: "Synology blocked this server's address after too many failed sign-ins.",
    408: "That Synology account's password has expired.",
    409: "That Synology account's password has expired.",
    410: "That Synology account's password must be changed first.",
}

#: The connection, bound at startup (core/context.py) like Immich's; None in a
#: bare TV app or a unit test that sets up none.
config: Any = None
#: Tests' stand-in NAS (an httpx transport); None in a real house.
transport: httpx.AsyncBaseTransport | None = None

_sessions: dict[tuple[str, str], str] = {}


class SynologyError(Exception):
    def __init__(self, message: str, code: int = 0) -> None:
        super().__init__(message)
        self.code = code


class SynologyConfigStore:
    def __init__(self, collection: JsonCollection, secrets: SecretStore) -> None:
        self._col = collection
        self._secrets = secrets

    def _record(self) -> dict[str, Any]:
        try:
            return dict(self._col.get(RECORD_ID))
        except RecordNotFound:
            return {}

    def url(self) -> str:
        return str(self._record().get("base_url") or "")

    def account(self) -> str:
        return str(self._record().get("account") or "")

    def password(self) -> str:
        return self._secrets.get(PASSWORD) or ""

    @property
    def is_configured(self) -> bool:
        return bool(self.url() and self.account() and self.password())

    def save(self, base_url: str, account: str, *, password: str | None = None,
             verified: bool = False) -> None:
        """`password=None` keeps the stored one (the form shows "password stored")."""
        before = (self.url(), self.account(), self.password())
        if password:
            self._secrets.set(PASSWORD, password)
        self._col.put(RECORD_ID, {"id": RECORD_ID, "base_url": base_address(base_url),
                                  "account": account.strip(), "verified": verified})
        if (self.url(), self.account(), self.password()) != before:
            _sessions.clear()  # another NAS, account or password: sign in again

    def clear(self) -> None:
        if self._secrets.has(PASSWORD):
            self._secrets.delete(PASSWORD)
        try:
            self._col.delete(RECORD_ID)
        except RecordNotFound:
            pass
        _sessions.clear()

    def to_public(self) -> dict[str, Any]:
        return {"configured": self.is_configured, "base_url": self.url(),
                "account": self.account(), "verified": bool(self._record().get("verified")),
                "has_password": bool(self.password())}


def base_address(raw: str) -> str:
    """The NAS's address as kept: scheme, host and port, without the `/photo`
    of the Synology Photos page a household may have copied."""
    text = str(raw or "").strip()
    if text and "://" not in text:
        text = f"https://{text}"
    parts = urlsplit(text)
    try:
        _ = parts.port
    except ValueError as exc:
        raise ValueError("That is not an address. Type your NAS's address, like "
                         "https://nas.local:5001.") from exc
    if parts.scheme not in ("http", "https") or not parts.hostname or "@" in parts.netloc:
        raise ValueError("That is not an address. Type your NAS's address, like "
                         "https://nas.local:5001.")
    return f"{parts.scheme}://{parts.netloc}"


def is_configured() -> bool:
    return config is not None and config.is_configured


# --- requests ------------------------------------------------------------------------


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False, transport=transport)


def _answer(response: httpx.Response) -> dict[str, Any]:
    if response.status_code != 200:
        raise SynologyError(f"Synology answered {response.status_code}")
    try:
        body = response.json()
    except ValueError as exc:
        raise SynologyError("Synology's answer was not one Homeframe understands") from exc
    if not isinstance(body, dict):
        raise SynologyError("Synology's answer was not one Homeframe understands")
    if not body.get("success"):
        error = body.get("error")
        try:
            code = int(error.get("code") or 0) if isinstance(error, dict) else 0
        except (TypeError, ValueError):
            code = 0
        raise SynologyError(f"Synology said no (code {code})", code)
    data = body.get("data")
    return data if isinstance(data, dict) else {}


async def login(base: str, account: str, password: str) -> str:
    """A new session id. The password goes in the body, never the address."""
    try:
        async with _client() as client:
            response = await client.post(f"{base}{ENTRY}", data={
                "api": "SYNO.API.Auth", "version": "6", "method": "login",
                "account": account, "passwd": password, "session": "SynologyPhotos",
                "format": "sid",
            })
    except httpx.HTTPError as exc:
        raise SynologyError(f"Could not reach Synology ({exc.__class__.__name__})") from exc
    try:
        data = _answer(response)
    except SynologyError as exc:
        raise SynologyError(LOGIN_ERRORS.get(exc.code, str(exc)), exc.code) from exc
    sid = str(data.get("sid") or "")
    if not sid:
        raise SynologyError("Synology signed in without a session")
    return sid


async def _sid(fresh: bool = False) -> tuple[str, str]:
    """(the NAS's address, a session id), signing in when there is none."""
    if not is_configured():
        raise SynologyError("Synology Photos is not connected")
    base, account = config.url(), config.account()
    key = (base, account)
    if fresh or key not in _sessions:
        _sessions[key] = await login(base, account, config.password())
    return base, _sessions[key]


async def call(api: str, method: str, version: int = 1, **params: Any) -> dict[str, Any]:
    """One Synology Photos API call's `data`, signing in again once when the
    session is over."""
    for attempt in (0, 1):
        base, sid = await _sid(fresh=attempt == 1)
        form = {"api": api, "method": method, "version": str(version), "_sid": sid,
                **{k: str(v) for k, v in params.items()}}
        try:
            async with _client() as client:
                response = await client.post(f"{base}{ENTRY}", data=form)
            return _answer(response)
        except SynologyError as exc:
            if exc.code in SESSION_OVER and attempt == 0:
                continue
            raise
        except httpx.HTTPError as exc:
            raise SynologyError(f"Could not reach Synology ({exc.__class__.__name__})") from exc
    raise SynologyError("Synology kept ending the session")  # pragma: no cover


async def test() -> dict[str, Any]:
    """The Connections form's check: sign in afresh and count the albums."""
    try:
        await _sid(fresh=True)
        albums = await list_albums()
    except SynologyError as exc:
        return {"ok": False, "error": str(exc)}
    return {"ok": True, "albums": len(albums)}


# --- albums and items ----------------------------------------------------------------


async def list_albums() -> list[dict[str, Any]]:
    """[{id, name, count}]: the albums of the account, and those shared with it."""
    out: list[dict[str, Any]] = []
    offset = 0
    while len(out) < MOST:
        data = await call("SYNO.Foto.Browse.Album", "list", offset=offset, limit=PAGE,
                          category="normal_share_with_me")
        page = [a for a in data.get("list") or [] if isinstance(a, dict)]
        out += [{"id": str(a.get("id")), "name": str(a.get("name") or ""),
                 "count": int(a.get("item_count") or 0)} for a in page if a.get("id") is not None]
        if len(page) < PAGE:
            break
        offset += PAGE
    return out


def parse_source(source: str) -> tuple[str, str]:
    """(space, album id) from an album's `source`: ("personal", "12"),
    ("personal", "") or ("shared", "")."""
    text = (source or "").strip()
    if text.startswith("album:") and text[6:].strip().isdigit():
        return PERSONAL, text[6:].strip()
    if text in (PERSONAL, SHARED):
        return text, ""
    raise ValueError("Pick a Synology Photos album or space.")


def where_of(space: str, item: dict[str, Any]) -> str | None:
    """What the picture index keeps for one item: `synology:<space>:<id>:<cache key>:<type>`."""
    kind = str(item.get("type") or "photo")
    if kind not in ("photo", "live"):
        return None
    item_id = item.get("id")
    cache_key = str(((item.get("additional") or {}).get("thumbnail") or {}).get("cache_key") or "")
    if item_id is None or not str(item_id).isdigit() or ":" in cache_key:
        return None
    return f"synology:{space}:{item_id}:{cache_key}:{kind}"


async def found(source: str) -> list[tuple[str, str]]:
    """[(picture key, where)] of an album's items, in Synology's order."""
    from homeframe.pictures.remote import key_for

    space, album_id = parse_source(source)
    api = "SYNO.FotoTeam.Browse.Item" if space == SHARED else "SYNO.Foto.Browse.Item"
    extra: dict[str, Any] = {"album_id": album_id} if album_id else {}
    out: list[tuple[str, str]] = []
    offset = 0
    while len(out) < MOST:
        data = await call(api, "list", offset=offset, limit=PAGE,
                          additional=json.dumps(["thumbnail"]), **extra)
        page = [i for i in data.get("list") or [] if isinstance(i, dict)]
        for item in page:
            where = where_of(space, item)
            if where:
                out.append((key_for(where), where))
        if len(page) < PAGE:
            break
        offset += PAGE
    return out[:MOST]


def _split(where: str) -> tuple[str, str, str, str] | None:
    parts = where.removeprefix("synology:").split(":")
    if len(parts) != 4 or parts[0] not in (PERSONAL, SHARED) or not parts[1].isdigit():
        return None
    return parts[0], parts[1], parts[2], parts[3]


async def _fetch(api: str, method: str, params: dict[str, Any]) -> bytes | None:
    """A file from the NAS (at most MAX_DOWNLOAD), or None. A JSON answer is
    Synology saying no; an ended session signs in again once."""
    for attempt in (0, 1):
        base, sid = await _sid(fresh=attempt == 1)
        form = {"api": api, "method": method, "version": "1", "_sid": sid,
                **{k: str(v) for k, v in params.items()}}
        buffer = io.BytesIO()
        try:
            async with _client() as client:
                async with client.stream("POST", f"{base}{ENTRY}", data=form) as response:
                    if response.status_code != 200:
                        log.info("synology_picture_failed", status=response.status_code)
                        return None
                    said_no = "json" in response.headers.get("content-type", "")
                    async for chunk in response.aiter_bytes():
                        buffer.write(chunk)
                        if buffer.tell() > MAX_DOWNLOAD:
                            log.info("synology_picture_too_large")
                            return None
        except httpx.HTTPError as exc:
            log.info("synology_picture_unreachable", error=exc.__class__.__name__)
            return None
        if not said_no:
            return buffer.getvalue()
        try:
            code = int((json.loads(buffer.getvalue()).get("error") or {}).get("code") or 0)
        except (ValueError, AttributeError, TypeError):
            code = 0
        if code in SESSION_OVER and attempt == 0:
            continue
        log.info("synology_picture_refused", code=code)
        return None
    return None  # pragma: no cover


async def picture(where: str, *, original: bool = True) -> bytes | None:
    """The bytes of one indexed picture: its original file, or (`original=False`,
    and always for a Live Photo) Synology's own picture of it."""
    parts = _split(where)
    if parts is None or not is_configured():
        return None
    space, item_id, cache_key, kind = parts
    team = "FotoTeam" if space == SHARED else "Foto"
    try:
        if original:
            if kind != "photo":
                return None
            return await _fetch(f"SYNO.{team}.Download", "download",
                                {"unit_id": json.dumps([int(item_id)]), "cache_key": cache_key})
        return await _fetch(f"SYNO.{team}.Thumbnail", "get",
                            {"id": item_id, "cache_key": cache_key, "type": "unit", "size": "xl"})
    except SynologyError as exc:
        log.info("synology_picture_failed", why=str(exc))
        return None


def _albums() -> list[dict[str, Any]]:
    """The Homeframe albums read from Synology Photos."""
    from homeframe.tv import store as db

    try:
        rows = db.q("select id, kind, source from albums where kind = 'synology'")
        return [dict(r) for r in rows]
    except Exception:  # noqa: BLE001 - before the TV store opens: none
        return []


def albums_read() -> bool | None:
    """True when every Synology album's last read worked, False when one
    failed, None when none has been read yet (or there are none)."""
    from homeframe.pictures import remote

    albums = _albums()
    if any(remote.album_error(a["id"]) for a in albums):
        return False
    return True if any(remote.cached_keys(a["id"]) for a in albums) else None


def first_error() -> str:
    from homeframe.pictures import remote

    return next((e for e in (remote.album_error(a["id"]) for a in _albums()) if e), "")
