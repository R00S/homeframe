"""Several of the admin's reads in one request (December 2026).

  GET /api/bundle?path=/api/a&path=/api/b   an admin's session only

The admin's Settings page made about twenty reads as it opened (each service's
settings, one request each), System seven, Chores seven and Home ten: at a
phone's round trip that is rounds of requests queued six at a time before the
page is all there. The page asks for them together here instead, and each part
of it still reads its own address as before (admin/api/http.ts
`readTogether`): the address's own endpoint answers, so the two cannot differ.

Each address is answered by the server's own route, run here with the same
session, the same cookies and the same permission check (permissions/http.py)
as a request of its own. Only the addresses in `ALLOWED` (every one a plain
read the admin makes, and none a stream, a file or a probe of another
service), at most `MAX_PATHS` of them. Each answer carries its own status, so
one that fails is that part's failure alone: the page asks it again on its own
and says what it says.

The old endpoints stay: a part read alone, or an older admin, reads them as before.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from homeframe.auth.deps import require_admin
from homeframe.auth.users import User

router = APIRouter(tags=["admin"])

MAX_PATHS = 40

#: The reads the admin asks for together (admin/api/bundles.ts holds the lists;
#: tests/unit/test_bundle_paths.py keeps the two in step).
ALLOWED: frozenset[str] = frozenset({
    # Settings → Connections (and Integrations, YouTube search beneath).
    "/api/ha/status", "/api/setup/ha", "/api/setup/mqtt", "/api/setup/ha-hooks",
    "/api/integration/tokens", "/api/frigate/config", "/api/media/config",
    "/api/media-servers", "/api/music/config", "/api/tunarr/config",
    "/api/house-guide/config", "/api/hdhomerun/config", "/api/mealie/config",
    "/api/kroger", "/api/pictures/immich", "/api/media/watch/targets",
    "/api/media/youtube/config", "/api/tv-hub/seasons",
    "/api/integrations",
    # Settings → System.
    "/api/updates", "/api/tv-hub/deploy-when-idle", "/api/tv-hub/home-rows",
    "/api/tv-hub/icons", "/api/screen-software", "/api/household-report",
    "/api/problem-report/settings",
    # Settings → Network & sign-in.
    "/api/setup/network", "/api/setup/oidc", "/api/setup/proxy-sign-in",
    "/api/admin/pin-lockout", "/api/tv-hub/connection",
    # Household → Chores.
    "/api/chores/setup", "/api/chores/suggestions", "/api/chores/sensors",
    "/api/chores/ledger", "/api/chores/wallets/ledger", "/api/games/settings",
    "/api/allowance",
    # Home.
    "/api/alerts/live", "/api/server/ports", "/api/server/ha-place", "/api/setup/progress",
    "/api/setup/have",
    "/api/connections/documents", "/api/inbox", "/api/people", "/api/tv-hub/health",
})


async def _answer(request: Request, target: str) -> dict[str, Any]:
    """`target`'s answer from its own route: `{"status": n, "body": ...}`."""
    parts = urlsplit(target)
    scope = dict(request.scope)
    scope.update({
        "method": "GET",
        "path": parts.path,
        "raw_path": parts.path.encode("latin1"),
        "query_string": parts.query.encode("latin1"),
        # Uncompressed: the bundle's own answer is compressed as one.
        "headers": [
            (k, v) for k, v in request.scope["headers"]
            if k not in (b"accept-encoding", b"content-length")
        ],
        "state": dict(request.scope.get("state") or {}),
    })
    for key in ("route", "endpoint", "path_params"):
        scope.pop(key, None)
    started: dict[str, Any] = {}
    chunks: list[bytes] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        if message["type"] == "http.response.start":
            started.update(message)
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    from homeframe.permissions.http import PermissionsMiddleware

    try:
        await PermissionsMiddleware(request.app.router)(scope, receive, send)
    except Exception:  # noqa: BLE001 - one part failing is that part's answer
        return {"status": 500, "body": None}
    code = int(started.get("status", 500))
    headers = {k.lower(): v for k, v in started.get("headers", [])}
    raw = b"".join(chunks)
    if b"json" not in headers.get(b"content-type", b""):
        return {"status": code if code >= 400 else 502, "body": None}
    try:
        body = json.loads(raw) if raw else None
    except ValueError:
        return {"status": 502, "body": None}
    return {"status": code, "body": body}


@router.get("/api/bundle")
async def bundle(
    request: Request,
    path: list[str] = Query(default=[]),
    _admin: User = Depends(require_admin),
) -> dict:
    """Each of `path`'s answers, by the address it was asked as."""
    wanted = list(dict.fromkeys(path))
    if not wanted or len(wanted) > MAX_PATHS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Ask for 1 to {MAX_PATHS} addresses")
    refused = [
        p for p in wanted if urlsplit(p).path not in ALLOWED or urlsplit(p).netloc or "#" in p
    ]
    if refused:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"Not read together: {', '.join(refused[:5])}"
        )
    answers = await asyncio.gather(*(_answer(request, p) for p in wanted))
    return {"answers": dict(zip(wanted, answers, strict=True))}
