"""Game mode and playing now (#342, opt-in `game_mode`, consoles/playing.py).

  GET  /api/playing               any screen: the consoles being played now,
                                  as this screen may see them (`{"on": false}`
                                  with the feature off). Pushed too, as a
                                  `playing` directive, whenever it changes.
  GET  /api/playing/tvs/{tv_id}   the admin's TV page: what plays on the
                                  consoles its game mode is for, its scene now,
                                  and the consoles to pick from
  GET  /api/playing/consoles      the admin's rule editor: the consoles a game
                                  trigger may name
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from homeframe.auth.deps import caller_of, get_context, require_admin, require_viewer
from homeframe.consoles.playing import game_play_of
from homeframe.core.context import AppContext

router = APIRouter(prefix="/api/playing", tags=["consoles"])


@router.get("")
def playing_now(ctx: AppContext = Depends(get_context),
                viewer: Any = Depends(require_viewer)) -> dict[str, Any]:
    from homeframe.panels.personal import owner

    service = game_play_of(ctx)
    # Someone's own app (#90) is theirs: a kid's sees their own play.
    caller = caller_of(owner(ctx, viewer) or viewer)
    return {"playing": service.view_for(caller, only=service.only_for(caller))}


@router.get("/tvs/{tv_id}")
def tv_page(tv_id: str, ctx: AppContext = Depends(get_context),
            _admin: Any = Depends(require_admin)) -> dict[str, Any]:
    from homeframe.tv import store as db

    rows = db.q("select * from tvs where id = ?", tv_id)
    if not rows:
        raise HTTPException(404, detail={"error": "No such TV", "code": "no_tv"})
    return game_play_of(ctx).tv_view(db.tv_row(rows[0]))


@router.get("/consoles")
def consoles(ctx: AppContext = Depends(get_context),
             _admin: Any = Depends(require_admin)) -> dict[str, Any]:
    service = game_play_of(ctx)
    return {"on": service.on(),
            "consoles": [{"id": c.id, "name": c.name, "room": c.room}
                         for c in service.consoles().values()]}
