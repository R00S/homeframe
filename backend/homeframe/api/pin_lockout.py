"""Settings → Network & sign-in → Wrong PINs on screens (auth/pin_lockout.py).

How many wrong PINs a screen may type before its guarded controls (the door,
the garage, the alarm) wait, and for how long; or off. Admin-only both ways.
A screen's own wait is ended from its page (api/panels.py, `unlock_pin`).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from homeframe.auth.deps import get_context, require_admin
from homeframe.auth.pin_lockout import PinLockoutSettings, PinLockoutStore
from homeframe.auth.users import User
from homeframe.core.context import AppContext

router = APIRouter(prefix="/api/admin/pin-lockout", tags=["admin"])


@router.get("")
def get_pin_lockout(
    ctx: AppContext = Depends(get_context), _admin: User = Depends(require_admin)
) -> dict:
    return PinLockoutStore(ctx.store).get().model_dump()


@router.put("")
def put_pin_lockout(
    body: PinLockoutSettings,
    request: Request,
    ctx: AppContext = Depends(get_context),
    admin: User = Depends(require_admin),
) -> dict:
    saved = PinLockoutStore(ctx.store).save(body)
    ctx.audit.record(actor=admin.id, action="pin_lockout.update",
                     detail=saved.model_dump(), request=request)
    return saved.model_dump()
