"""Health endpoint — NFR-8, M0 exit gate ("`docker compose up` … /healthz OK").

Deliberately unauthenticated: it is what the container healthcheck and the
compose dependency ordering poll, neither of which can hold a session. It
therefore reports *liveness and coarse readiness only* — never a hostname, a
token state beyond "configured: true/false", or anything else that would help
an unauthenticated caller (FR-SEC-3).

`/healthz` is *liveness*: it stays 200 whenever the process can serve traffic,
and its `status` is "ok" then (the agents' discovery keys on it,
core/discovery.py). A disconnected HA is not a 503 there: the panels must still
be able to load their cached dashboards while HA is down (NFR-5), so failing
the container's healthcheck would have the orchestrator restart us for
something that is not our fault. It says so in the body instead: `ready` and
`problems`.

`/readyz` is *readiness*, for a monitor (docs/MONITORING.md): 503 while
Homeframe cannot do its job (setup not finished, Home Assistant not set up or
not answering), with the same `problems`, and every screen's verdict by id
and kind (core/screen_status.py, what /api/status says to the admin; no names,
no addresses). An outside review found `/healthz` saying "ok" with HA down and
listing no screens while a browser screen was working (2026-12-30).

`build` is the bundle fingerprint (`runtime.build_id`): a digest of the served
`index.html`, which names assets that are already public under `/assets/` by
their hashed filenames — so it tells an unauthenticated caller nothing the
asset URLs did not, and it tells the admin's foot which bundle it is looking
at, which is the fact you need when a wall seems to run yesterday's build.
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from homeframe import __version__
from homeframe.api.runtime import build_id
from homeframe.auth.deps import get_context
from homeframe.core.context import AppContext

router = APIRouter(tags=["health"])


@router.get("/healthz")
def healthz(ctx: AppContext = Depends(get_context)) -> dict:
    return {
        "status": "ok",
        "version": __version__,
        # The bundle fingerprint the panels compare across reconnects. Here so
        # the admin's foot can say which build it is looking at — the fact you
        # need when a wall seems to be running yesterday's bundle.
        "build": build_id(ctx.settings),
        "setup_complete": not ctx.is_first_run,
        "ha": {
            "configured": ctx.ha_config.is_configured,
            "connected": ctx.ha.is_connected,
        },
        # Readiness, as /readyz judges it: `status` above is liveness only.
        **_readiness(ctx),
        # Seconds since each installed TV last checked in (every 30 s, asleep or
        # not), for an external monitor's alert: a TV locked out for hours
        # otherwise goes unnoticed.
        "tvs": _tv_ages(),
        # The same for the wall panels and tablets (seconds since their agent's
        # last liveness report, or the page's for a screen with no agent). The
        # bedroom Pi was off the network for twelve days in 2026-11 and only the
        # overnight digest mentioned it. Every kind of screen, judged: /readyz.
        "panels": _panel_ages(ctx),
        # The optional dependencies that are configured and failing now, by name
        # only (`immich`, `frigate`): the reasons are the admin's, at
        # /api/status/dependencies.
        "degraded": _degraded(ctx),
    }


@router.get("/readyz")
def readyz(request: Request, ctx: AppContext = Depends(get_context)) -> JSONResponse:
    ready = _readiness(ctx)
    body = {
        "status": "ready" if ready["ready"] else "not_ready",
        **ready,
        "version": __version__,
        "ha": {
            "configured": ctx.ha_config.is_configured,
            "connected": ctx.ha.is_connected,
            "standalone": _standalone(ctx),
        },
        "degraded": _degraded(ctx),
        "screens": _screens(request, ctx),
    }
    return JSONResponse(body, status_code=200 if ready["ready"] else 503)


def _standalone(ctx: AppContext) -> bool:
    try:
        return ctx.mode() == "standalone"
    except Exception:  # noqa: BLE001 - unknown is "not standalone": HA is expected
        return False


def _readiness(ctx: AppContext) -> dict[str, Any]:
    """`ready`, and `problems` (what keeps it from being ready) by code:
    `setup_incomplete`, `ha_not_configured`, `ha_disconnected`. A house that
    answered No to Home Assistant (docs/STANDALONE.md) does not need one."""
    problems: list[str] = []
    if ctx.is_first_run:
        problems.append("setup_incomplete")
    if not ctx.ha_config.is_configured:
        if not _standalone(ctx):
            problems.append("ha_not_configured")
    elif not ctx.ha.is_connected:
        problems.append("ha_disconnected")
    return {"ready": not problems, "problems": problems}


def _screens(request: Request, ctx: AppContext) -> dict[str, Any]:
    """Every screen (walls, tablets, browsers, TVs, e-ink, small touchscreens)
    with the verdict the admin shows, and the house's totals."""
    from homeframe.api import status as status_api
    from homeframe.core import screen_status as ss

    try:
        listed = status_api.screens(request, ctx)
    except Exception:  # noqa: BLE001 - readiness answers whatever a store does
        listed = []
    return {
        "counts": ss.counts(s["status"]["state"] for s in listed),
        "items": [
            {"id": s["id"], "source": s["source"], "kind": s["kind"],
             "state": s["status"]["state"], "seen": s["status"].get("seen")}
            for s in listed
        ],
    }


def _degraded(ctx: AppContext) -> list[str]:
    try:
        return sorted(key for key, state in ctx.status.states().items() if state == "degraded")
    except Exception:  # noqa: BLE001 - liveness must answer whatever a check does
        return []


def _panel_ages(ctx: AppContext) -> dict[str, int]:
    try:
        ages = {}
        for p in ctx.panels.list():
            age = p.liveness_age_seconds
            if age is None:
                # A screen with no agent (a browser, a tablet's own browser):
                # its page's hello is all it sends. It was left out, so a
                # working browser screen was no screen at all here.
                age = _age_of(p.browser_last_seen)
            if age is not None:
                ages[p.id] = int(age)
        return ages
    except Exception:  # noqa: BLE001 - no panel store (tests, first run): nothing to report
        return {}


def _age_of(stamp: str | None) -> float | None:
    if not stamp:
        return None
    try:
        seen = datetime.fromisoformat(stamp)
    except ValueError:
        return None
    if seen.tzinfo is None:
        seen = seen.replace(tzinfo=UTC)
    return max(0.0, (datetime.now(UTC) - seen).total_seconds())


def _tv_ages() -> dict[str, int]:
    try:
        from homeframe.tv import store

        now = time.time()
        return {
            t["id"]: int(now - t["last_seen"])
            for t in store.q("select id, last_seen from tvs where coalesce(last_seen, 0) > 0")
        }
    except Exception:  # noqa: BLE001 - no TV store (tests, first run): no TVs to report
        return {}
