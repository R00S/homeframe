"""The picture library's connections (Immich, Synology Photos) for the admin's Connections page.

Albums and uploads are still served under /api/tv-hub (they began as the TV
hub's); they move here when the TV side stops being a separate area.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from homeframe.auth.deps import get_context, require_admin
from homeframe.auth.users import User
from homeframe.core.context import AppContext
from homeframe.ha.errors import HAInvalidURL
from homeframe.ha.urls import normalize_base_url
from homeframe.pictures import synology
from homeframe.pictures.library import STATUS_KEY, note_probe

router = APIRouter(prefix="/api/pictures", tags=["pictures"])


class ImmichRequest(BaseModel):
    base_url: str = Field(min_length=1, max_length=512)
    # Omitted: keep the stored key.
    api_key: str | None = Field(default=None, max_length=512)


@router.get("/immich")
async def immich_status(
    ctx: AppContext = Depends(get_context), _: User = Depends(require_admin)
) -> dict:
    # Asked of Immich each time the page looks: `verified` was only set by the
    # form's Save, so a key adopted from the environment read "not connected"
    # while the TVs showed its memories (2026-10-31).
    status = ctx.immich_config.to_public()
    if status["configured"]:
        result = await ctx.immich_config.test()
        live = bool(result.get("ok"))
        note_probe(ctx.status, result)
        if live != status["verified"]:
            ctx.immich_config.save(ctx.immich_config.url(), verified=live)
            status = ctx.immich_config.to_public()
    return status


@router.post("/immich")
async def save_immich(
    body: ImmichRequest, ctx: AppContext = Depends(get_context), _: User = Depends(require_admin)
) -> dict:
    try:
        base_url = normalize_base_url(body.base_url)
    except HAInvalidURL as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    ctx.immich_config.save(base_url, api_key=body.api_key)
    result = await ctx.immich_config.test()
    note_probe(ctx.status, result)
    if result.get("ok"):
        ctx.immich_config.save(base_url, verified=True)
    return {**result, "connection": ctx.immich_config.to_public()}


@router.delete("/immich")
def clear_immich(ctx: AppContext = Depends(get_context), _: User = Depends(require_admin)) -> dict:
    ctx.immich_config.clear()
    ctx.status.clear(STATUS_KEY)
    return {"ok": True}


# --- Synology Photos (pictures/synology.py) -------------------------------------------


class SynologyRequest(BaseModel):
    base_url: str = Field(min_length=1, max_length=512)
    account: str = Field(min_length=1, max_length=256)
    # Omitted: keep the stored password.
    password: str | None = Field(default=None, max_length=512)


def _synology() -> synology.SynologyConfigStore:
    if synology.config is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Pictures are not ready")
    return synology.config


@router.get("/synology")
def synology_status(_: User = Depends(require_admin)) -> dict:
    """The connection as kept; the password is never sent back."""
    return _synology().to_public()


@router.post("/synology")
async def save_synology(body: SynologyRequest, _: User = Depends(require_admin)) -> dict:
    """Sign in with what was typed, and keep it (marked checked when it worked)."""
    config = _synology()
    try:
        base_url = synology.base_address(body.base_url)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    if not (body.password or config.password()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "Type the Synology account's password.")
    config.save(base_url, body.account, password=body.password)
    result = await synology.test()
    if result.get("ok"):
        config.save(base_url, body.account, verified=True)
    return {**result, "connection": config.to_public()}


@router.delete("/synology")
def clear_synology(_: User = Depends(require_admin)) -> dict:
    _synology().clear()
    return {"ok": True}


@router.get("/synology/albums")
async def synology_albums(_: User = Depends(require_admin)) -> dict:
    """The albums to make a Homeframe album of (Design → Pictures)."""
    if not synology.is_configured():
        return {"albums": [], "error": ""}
    try:
        return {"albums": await synology.list_albums(), "error": ""}
    except synology.SynologyError as exc:
        return {"albums": [], "error": str(exc)}
