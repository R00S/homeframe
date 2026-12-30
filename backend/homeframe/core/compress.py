"""Static files compressed on the way out (the runtime bundle, its stylesheet,
the shell's own scripts, the fonts' CSS).

The runtime was served as it lies on disk: 650 KB of JavaScript and 307 KB of
CSS to a phone that opens the board away from home, uncompressed by the server
and by the proxy in front of it. On a slow mobile link (DevTools' 3G, 400
kbit/s) the bundle alone took 20 s before the board drew (UI sign-off,
2026-11-28). Gzip makes it about a quarter of that.

Only these paths: camera streams and stills are already compressed (and a
stream must not wait on a compressor's buffer), and most of the API's answers
are small. The few big reads the admin makes (COMPRESSED_API: the feature
catalog, 224 KB on a big house; Home Assistant's entities, 160 KB a page) go
compressed too, to about a tenth (#383).

The builds compress their files once, beside them (`x.js.gz`, `x.js.br`,
frontend/tools/precompress.js): `PrecompressedFiles` sends those to a browser
that takes them, so the server's CPU never compresses a script twice. A file
without them (a build before #383, a file under the size floor) is compressed
on the way out as before.
"""
from __future__ import annotations

import mimetypes
import re
import stat as stat_module
from collections.abc import Callable

import anyio
from starlette.datastructures import Headers
from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

# `/admin-assets/` is the admin's bundle and its chunks (api/admin.py): named
# `/admin/assets/` here until December 2026, a path nothing is served at, so
# the admin's 1.2 MB script and 0.6 MB stylesheet left uncompressed.
COMPRESSED_PREFIXES = ("/assets/", "/pages/", "/fonts/", "/admin-assets/")
# Big JSON reads, by exact path (a prefix would take in a camera's stills).
COMPRESSED_API = frozenset({"/api/features", "/api/ha/entities", "/api/panels", "/api/tv-hub/tvs"})

#: A file named by its content: kept by the browser and never asked for again.
IMMUTABLE = "public, max-age=31536000, immutable"
#: A Vite build's name for a file: `<name>-<8 character hash>.<ext>`.
HASHED_NAME = re.compile(r"-[A-Za-z0-9_-]{8}\.[a-z0-9]+$")

#: What a build writes beside a file, best first.
ENCODINGS = (("br", ".br"), ("gzip", ".gz"))


def accepted_encodings(scope: Scope) -> set[str]:
    """The encodings a request takes (`Accept-Encoding`), without any it refuses (`;q=0`)."""
    taken: set[str] = set()
    for part in Headers(scope=scope).get("accept-encoding", "").split(","):
        name, _, params = part.strip().partition(";")
        if name and params.replace(" ", "") not in ("q=0", "q=0.0", "q=0.00", "q=0.000"):
            taken.add(name.strip().lower())
    return taken


class PrecompressedFiles(StaticFiles):
    """Static files, each sent as the build compressed it when the browser takes
    that (`x.js.br`, else `x.js.gz`), with `cache_control(path)` on the answer."""

    def __init__(
        self,
        *args,
        cache_control: Callable[[str], str | None] | None = None,
        versioned: frozenset[str] = frozenset(),
        **kwargs,
    ) -> None:
        super().__init__(*args, **kwargs)
        self.cache_control = cache_control
        # Files whose page names them with their version (`?v=`): kept for good
        # when asked for that way, a new version being a new URL.
        self.versioned = versioned

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = None
        taken = accepted_encodings(scope)
        for encoding, suffix in ENCODINGS:
            if encoding not in taken:
                continue
            full, found = await anyio.to_thread.run_sync(self.lookup_path, path + suffix)
            if found is not None and stat_module.S_ISREG(found.st_mode):
                response = self.file_response(full, found, scope)
                media_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
                if media_type.startswith("text/"):  # as Starlette names the plain file's type
                    media_type += "; charset=utf-8"
                if response.status_code == 200:
                    response.headers["content-type"] = media_type
                response.headers["content-encoding"] = encoding
                # The middleware adds its own Vary to what it compresses; this one it leaves.
                response.headers["vary"] = "Accept-Encoding"
                break
        if response is None:
            response = await super().get_response(path, scope)
        if response.status_code in (200, 304):
            rule = self.cache_control(path) if self.cache_control else None
            if path in self.versioned and b"v=" in (scope.get("query_string") or b""):
                rule = IMMUTABLE
            if rule:
                response.headers["cache-control"] = rule
        return response


def hashed_only(path: str) -> str | None:
    """`IMMUTABLE` for a file named by its content, nothing for any other."""
    return IMMUTABLE if HASHED_NAME.search(path) else None


class StaticGZipMiddleware:
    def __init__(self, app: ASGIApp, minimum_size: int = 1024) -> None:
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=minimum_size)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if path.startswith(COMPRESSED_PREFIXES) or path in COMPRESSED_API:
            await self.gzip(scope, receive, send)
            return
        await self.app(scope, receive, send)
