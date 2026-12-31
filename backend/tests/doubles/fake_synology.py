"""A stand-in Synology NAS over httpx.MockTransport, answering Synology's Web
API (`/webapi/entry.cgi`) as DSM 7 and Synology Photos do.

No NAS was at hand, so the answers are recorded from the references, not from
a real one: signing in as Synology's *DSM Login Web API Guide* documents
`SYNO.API.Auth` (its `sid`, its error codes 400 to 410, and the common codes
106, 107 and 119 for a session that is over), and Synology Photos' own APIs as
the community's references and the Home Assistant Synology integration use
them: `SYNO.Foto.Browse.Album` / `Browse.Item`, `SYNO.FotoTeam.Browse.Item`,
`*.Download` (the original file) and `*.Thumbnail` (`size=xl`), each item with
`id`, `filename`, `type`, `time` and `additional.thumbnail.cache_key`. Every
account, album and photo is made up.
"""

from __future__ import annotations

import io
import json
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs

import httpx
from PIL import Image

BASE = "http://nas.test:5000"
ACCOUNT = "frame"
PASSWORD = "correct horse"  # noqa: S105 - made up
HEIC = (Path(__file__).resolve().parents[1] / "fixtures" / "heic" / "rotated.heic").read_bytes()


def jpeg(color: tuple[int, int, int] = (40, 120, 60), size: tuple[int, int] = (64, 48)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "JPEG")
    return out.getvalue()


def _item(item_id: int, name: str, kind: str = "photo", cache: str = "") -> dict[str, Any]:
    return {
        "id": item_id, "filename": name, "filesize": 805, "folder_id": 3, "owner_user_id": 1,
        "time": 1710408413, "indexed_time": 1710408500123, "type": kind,
        "additional": {"thumbnail": {"cache_key": cache or f"{item_id}_1710408500", "m": "ready",
                                     "preview": "broken", "sm": "ready", "unit_id": item_id,
                                     "xl": "ready"}},
    }


class FakeSynology:
    """`down`: nothing answers; `expire`: the next call after signing in says
    the session is over (119); `login_error`: SYNO.API.Auth's code for the
    next sign-ins; `no_original`: Download says no (an item it will not give)."""

    def __init__(self) -> None:
        self.down = False
        self.expire = False
        self.login_error = 0
        self.no_original = False
        self.sid_count = 0
        self.requests: list[httpx.Request] = []
        self.forms: list[dict[str, str]] = []
        self.albums = [
            {"id": 7, "name": "Family frame", "item_count": 3, "owner_user_id": 1,
             "passphrase": "", "shared": False, "type": "normal"},
            {"id": 9, "name": "Trips", "item_count": 0, "owner_user_id": 2,
             "passphrase": "", "shared": True, "type": "normal"},
        ]
        self.album_items = {
            "7": [_item(101, "IMG_0042.HEIC"), _item(102, "IMG_0043.HEIC", "live"),
                  _item(103, "beach.mp4", "video"), _item(104, "garden.jpg")],
        }
        self.personal = [_item(201, "kitchen.jpg")]
        self.shared = [_item(301, "IMG_0100.HEIC"), _item(302, "cabin.jpg")]

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self._answer)

    def calls(self, api: str) -> list[dict[str, str]]:
        return [form for form in self.forms if form.get("api") == api]

    def _sid(self) -> str:
        return f"sid-{self.sid_count}"

    def _answer(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("no route to host", request=request)
        self.requests.append(request)
        if request.url.path != "/webapi/entry.cgi" or request.method != "POST":
            return httpx.Response(404)
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        self.forms.append(form)
        api = form.get("api", "")
        if api == "SYNO.API.Auth":
            if self.login_error:
                return _no(self.login_error)
            if (form.get("account"), form.get("passwd")) != (ACCOUNT, PASSWORD):
                return _no(400)
            self.sid_count += 1
            return _yes({"sid": self._sid(), "did": "made-up-device"})
        if form.get("_sid") != self._sid():
            return _no(119)
        if self.expire:
            self.expire = False
            self.sid_count += 1  # the old session is gone; a new sign-in gets the next one
            return _no(119)
        method = form.get("method")
        offset, limit = int(form.get("offset", 0)), int(form.get("limit", 100))
        if api == "SYNO.Foto.Browse.Album" and method == "list":
            return _yes({"list": self.albums[offset:offset + limit]})
        if api == "SYNO.Foto.Browse.Item" and method == "list":
            items = (self.album_items.get(form["album_id"], []) if "album_id" in form
                     else self.personal)
            if "album_id" in form and form["album_id"] not in self.album_items:
                return _no(620)
            return _yes({"list": items[offset:offset + limit]})
        if api == "SYNO.FotoTeam.Browse.Item" and method == "list":
            return _yes({"list": self.shared[offset:offset + limit]})
        if api.endswith(".Download") and method == "download":
            if self.no_original:
                return _no(803)
            unit = json.loads(form.get("unit_id", "[]"))
            name = self._name(unit[0] if unit else 0)
            if name is None:
                return _no(803)
            body = HEIC if name.endswith(".HEIC") else jpeg()
            return httpx.Response(200, content=body,
                                  headers={"content-type": "application/octet-stream"})
        if api.endswith(".Thumbnail") and method == "get":
            if self._name(int(form.get("id", 0))) is None or form.get("size") != "xl":
                return _no(803)
            return httpx.Response(200, content=jpeg((200, 200, 40), (48, 64)),
                                  headers={"content-type": "image/jpeg"})
        return _no(103)

    def _name(self, item_id: int) -> str | None:
        albums = (i for v in self.album_items.values() for i in v)
        everything = [*self.personal, *self.shared, *albums]
        return next((i["filename"] for i in everything if i["id"] == item_id), None)


def _yes(data: dict[str, Any]) -> httpx.Response:
    return httpx.Response(200, json={"data": data, "success": True})


def _no(code: int) -> httpx.Response:
    return httpx.Response(200, json={"error": {"code": code}, "success": False})
