"""Several reads in one request: `GET /api/batch?p=/api/a&p=/api/b?x=1`.

A wall's board reads about thirty small JSON answers as it starts (the alerts,
the notes, the forecast, the calendar, the brief, the meal tonight...), each a
request of its own: on HTTP/1.1 six at a time per host, the rest queued behind
them, and on a warm load the whole of what the page fetched (2026-12-30: 31 of
a kitchen wall's 33 requests). The runtime gathers the reads it makes in the
same moment (runtime/api.js `getJson`) and asks for them here, once.

Each read is served exactly as if the page had asked for it itself: a request
of its own through the whole application, outside every other middleware
(this one is outermost), with the batch's own connection, cookies and
headers. Nothing is read with more right than the page has; a read it may not
make is refused here as it would be there, with the same status and body.

The answer is a stream of lines (NDJSON), one per read as each finishes, so a
slow read (a Plex search, Home Assistant's forecast) holds nobody else's:

    {"i": 0, "s": 200, "b": {...}}     the read's status and its JSON body
    {"i": 1, "x": 1}                   ask for this one on its own

`x` is a read this cannot carry faithfully: not JSON, too big, a redirect, or
one that sets a cookie (the batch's headers have already gone). The runtime
then fetches it the ordinary way. Lines are gzip-compressed with a flush after
each, when the page takes gzip, so they still arrive one by one.
"""

from __future__ import annotations

import asyncio
import re
import zlib
from collections.abc import Awaitable, Callable
from urllib.parse import parse_qsl, unquote

from starlette.types import ASGIApp, Message, Receive, Scope, Send

PATH = "/api/batch"
#: Reads in one batch at most: a board's start is about thirty, in a few waves.
MAX_ITEMS = 32
#: A read's answer larger than this is fetched on its own (`x`).
MAX_BODY = 2 * 1024 * 1024
#: A read that has not answered in this long is answered 504 for it; the
#: runtime gives its slowest reads 30 s (runtime/api.js BATCH_LONGEST_MS).
ITEM_TIMEOUT_S = 30.0
#: What a read may name: an API path and its query, nothing else.
_ITEM = re.compile(r"^/api/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*(\?[\x21-\x7e]*)?$")
# Request headers a read does not take from the batch: the answer is read
# whole and carried as JSON (no encoding, no ranges), and a conditional
# answer (304) would be an empty body.
_DROP = {
    b"accept",
    b"accept-encoding",
    b"range",
    b"if-none-match",
    b"if-modified-since",
    b"content-length",
}


def _item(raw: str) -> tuple[str, bytes] | None:
    """`/api/x?y=1` as (path, query string); None for anything else: not an
    API path, a step up (`..`), or a batch inside a batch."""
    if not _ITEM.match(raw):
        return None
    path, _, query = raw.partition("?")
    path = unquote(path)
    if "\x00" in path or "/." in path or "//" in path or not path.startswith("/api/"):
        return None
    if path == PATH or path.startswith(PATH + "/"):
        return None
    return path, query.encode("ascii")


def _json_type(headers: list[tuple[bytes, bytes]]) -> bool:
    for key, value in headers:
        if key.lower() == b"content-type":
            kind = value.split(b";", 1)[0].strip().lower()
            return kind == b"application/json" or kind.endswith(b"+json")
    return False


def _line(
    index: int, status: int | None, headers: list[tuple[bytes, bytes]], body: bytes | None
) -> bytes:
    """One read's line of the answer."""
    if status is None or body is None:
        return b'{"i":%d,"x":1}\n' % index
    if 300 <= status < 400 or any(k.lower() == b"set-cookie" for k, _ in headers):
        return b'{"i":%d,"x":1}\n' % index
    if not body.strip():
        return b'{"i":%d,"s":%d,"b":null}\n' % (index, status)
    if not _json_type(headers) or len(body) > MAX_BODY:
        return b'{"i":%d,"x":1}\n' % index
    # A newline in JSON is only ever whitespace (one inside a string is
    # escaped), so the body stays one line and stays the same value.
    return b'{"i":%d,"s":%d,"b":%s}\n' % (
        index,
        status,
        body.replace(b"\r", b" ").replace(b"\n", b" "),
    )


class BatchMiddleware:
    """Serves `GET /api/batch` by sending each read through `app`, the rest of the stack."""

    def __init__(self, app: ASGIApp, *, timeout_s: float = ITEM_TIMEOUT_S) -> None:
        self.app = app
        self._timeout = timeout_s

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path") != PATH:
            await self.app(scope, receive, send)
            return
        if scope.get("method") not in ("GET", "HEAD"):
            await _plain(send, 405, b'{"detail":"Method Not Allowed"}', [(b"allow", b"GET")])
            return
        raw = [
            value
            for key, value in parse_qsl(
                scope.get("query_string", b"").decode("latin-1"), keep_blank_values=True
            )
            if key == "p"
        ]
        items = [_item(value) for value in raw]
        if not items or len(items) > MAX_ITEMS or any(item is None for item in items):
            await _plain(send, 400, b'{"detail":"A batch names 1 to 32 API reads"}')
            return
        await self._serve(scope, receive, send, items)  # type: ignore[arg-type]

    async def _serve(
        self, scope: Scope, receive: Receive, send: Send, items: list[tuple[str, bytes]]
    ) -> None:
        gzip = b"gzip" in _header(scope, b"accept-encoding")
        headers = [
            (b"content-type", b"application/x-ndjson"),
            (b"cache-control", b"no-store"),
            (b"x-content-type-options", b"nosniff"),
            (b"vary", b"Accept-Encoding"),
        ]
        if gzip:
            headers.append((b"content-encoding", b"gzip"))
        lines: asyncio.Queue[bytes] = asyncio.Queue()
        done = asyncio.Event()

        async def one(index: int, path: str, query: bytes) -> None:
            try:
                status, out_headers, body = await asyncio.wait_for(
                    self._read(scope, path, query, done), self._timeout
                )
            except TimeoutError:
                await lines.put(b'{"i":%d,"s":504,"b":{"detail":"No answer in time"}}\n' % index)
                return
            except Exception:  # noqa: BLE001 - one read failing is that read's 500, not the batch's
                await lines.put(
                    b'{"i":%d,"s":500,"b":{"detail":"Internal Server Error"}}\n' % index
                )
                return
            await lines.put(_line(index, status, out_headers, body))

        tasks = [asyncio.create_task(one(i, path, query)) for i, (path, query) in enumerate(items)]
        compressor = zlib.compressobj(6, zlib.DEFLATED, 31) if gzip else None
        try:
            await send({"type": "http.response.start", "status": 200, "headers": headers})
            if scope.get("method") == "HEAD":
                await send({"type": "http.response.body", "body": b""})
                return
            for _ in items:
                line = await lines.get()
                chunk = (
                    compressor.compress(line) + compressor.flush(zlib.Z_SYNC_FLUSH)
                    if compressor
                    else line
                )
                await send({"type": "http.response.body", "body": chunk, "more_body": True})
            await send(
                {"type": "http.response.body", "body": compressor.flush() if compressor else b""}
            )
        finally:
            done.set()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _read(
        self,
        scope: Scope,
        path: str,
        query: bytes,
        done: asyncio.Event,
    ) -> tuple[int | None, list[tuple[bytes, bytes]], bytes | None]:
        """One read through the application, as its own GET; its status, headers and body."""
        sub: dict = {
            **scope,
            "method": "GET",
            "path": path,
            "raw_path": path.encode("utf-8"),
            "query_string": query,
            "headers": [(k, v) for k, v in scope.get("headers", []) if k.lower() not in _DROP]
            + [(b"accept", b"application/json")],
            # Per-request state is the read's own (uvicorn hands each request
            # a copy of the app's): reads run side by side.
            "state": dict(scope.get("state") or {}),
        }
        status: int | None = None
        headers: list[tuple[bytes, bytes]] = []
        parts: list[bytes] = []
        size = 0
        oversize = False
        sent = False

        async def sub_receive() -> Message:
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await done.wait()
            return {"type": "http.disconnect"}

        async def sub_send(message: Message) -> None:
            nonlocal status, headers, size, oversize
            if message["type"] == "http.response.start":
                status = int(message["status"])
                headers = list(message.get("headers") or [])
            elif message["type"] == "http.response.body" and not oversize:
                body = message.get("body", b"")
                size += len(body)
                if size > MAX_BODY:
                    oversize = True
                    parts.clear()
                else:
                    parts.append(body)

        await self.app(sub, sub_receive, sub_send)
        return status, headers, None if oversize else b"".join(parts)


def _header(scope: Scope, name: bytes) -> bytes:
    for key, value in scope.get("headers", []):
        if key.lower() == name:
            return value.lower()
    return b""


async def _plain(
    send: Callable[[Message], Awaitable[None]], status: int, body: bytes, extra: list | None = None
) -> None:
    await send(
        {
            "type": "http.response.start",
            "status": status,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
                *(extra or []),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})
