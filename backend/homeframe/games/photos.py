"""Photo flashback: "What year was this?" and "Where was this?" from the house's photos.

The photos are the ones the hosting screen already shows when it rests (its
screensaver's or Frame's albums, its room's, with the people it leaves out
and its photo rules: core/frames.py `photo_plan`, a TV's in tv/tv_api.py
`photo_plan_for`), so the game never puts up a photo that screen would not.
Only Immich photos carry when (and often where) they were taken: an upload's
date is the day it was added, so uploads, shared albums and the built-in
pictures are left out, as is any photo Immich has no date for.

The photo itself is only ever on the shared screen, fetched from the game's
own address with the screen's key (api/games.py `photo`). The phones get the
question and the four answers, never the photo: a guest's phone sees nobody's
face. A place question is only asked when the photos have at least
`PLACES_MOST` places between them; a house without `PHOTOS_LEAST` dated
photos is told so, and the game is not offered on that screen.
"""

from __future__ import annotations

import asyncio
import datetime
import random
import time
from dataclasses import dataclass
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.games.contract import Manifest, Table, choices
from homeframe.games.trivia import HouseholdTrivia

log = get_logger(__name__)

#: Fewer dated photos than this and the game is not offered.
PHOTOS_LEAST = 3
#: The photos looked at for one screen, at most (each place is one question to Immich).
POOL_MOST = 40
#: Places to choose between in a "where" question.
PLACES_MOST = 4
#: How far around the right year the wrong ones are.
YEARS_NEAR = 6
#: A screen's photos are looked up again after this.
POOL_S = 600.0
OLDEST = 1900


@dataclass(frozen=True)
class Photo:
    #: The picture library's ref ("i/<asset>"): the framework's alone, never sent.
    ref: str
    year: int
    #: "Portland, Oregon", as Immich says it; "" unknown.
    place: str = ""


def usable(pool: list[Photo]) -> bool:
    return len([p for p in pool if p.year]) >= PHOTOS_LEAST


# --- which photos -----------------------------------------------------------------


def _plan(ctx: Any, host: str) -> tuple[list[str], list[str], Any]:
    """(album ids, people left out, photo rules) of the screen `host`."""
    from homeframe.core import frames
    from homeframe.pictures.rules import PhotoRules

    kind, _, ident = host.partition(":")
    if kind == "tv":
        from homeframe.tv import store as tv_db
        from homeframe.tv import tv_api

        rows = tv_db.q("select * from tvs where id = ?", ident)
        if not rows:
            return [], [], PhotoRules()
        return tv_api.photo_plan_for(rows[0])
    panel = ctx.panels.get(ident) if kind == "panel" else None
    if kind == "panel" and panel is None:
        return [], [], PhotoRules()
    plan = frames.photo_plan(ctx, panel)
    return list(plan.albums), list(plan.options.leave_out), plan.options.rules


async def find(ctx: Any, host: str, rng: random.Random | None = None) -> list[Photo]:
    """Up to `POOL_MOST` of the screen's photos with the year they were taken,
    and the place where Immich knows it. Empty when none can be read."""
    from homeframe.pictures import drawings, library, shape
    from homeframe.pictures import rules as photo_rules

    try:
        albums, leave_out, rules = _plan(ctx, host)
        if not albums:
            return []
        refs = await library.album_items(albums)
        refs = await library.leave_out(refs, leave_out)
        drawn = await drawings.of_albums(albums)
        refs = [ref for ref in dict.fromkeys(refs) if ref.startswith("i/") and ref not in drawn]
        shapes = await asyncio.to_thread(shape.shapes_for, library.cache_dir(), refs)
        refs = photo_rules.keep(refs, shapes, rules)
    except Exception:  # noqa: BLE001 - no photos to play with
        log.exception("games_photos_unread")
        return []
    (rng or random.Random()).shuffle(refs)  # noqa: S311
    gate = asyncio.Semaphore(6)
    this_year = datetime.date.today().year

    async def one(ref: str) -> Photo | None:
        async with gate:
            info = await library.immich_photo_info(ref[2:]) or {}
        taken = str(info.get("taken") or (shapes.get(ref) or {}).get("taken") or "")
        try:
            year = int(taken[:4])
        except ValueError:
            return None
        if not OLDEST <= year <= this_year:
            return None
        return Photo(ref=ref, year=year, place=str(info.get("place") or "")[:80])

    found = await asyncio.gather(*(one(ref) for ref in refs[:POOL_MOST]), return_exceptions=True)
    return [p for p in found if isinstance(p, Photo)]


class Pools:
    """Each screen's photos, looked up at most every `POOL_S`."""

    def __init__(self, clock=time.monotonic) -> None:
        self._now = clock
        self._kept: dict[str, tuple[float, list[Photo]]] = {}

    def known(self, host: str) -> list[Photo] | None:
        kept = self._kept.get(host)
        if kept is None or self._now() - kept[0] > POOL_S:
            return None
        return kept[1]

    def keep(self, host: str, pool: list[Photo]) -> None:
        self._kept[host] = (self._now(), pool)

    async def of(self, ctx: Any, host: str) -> list[Photo]:
        pool = self.known(host)
        if pool is None:
            pool = await find(ctx, host)
            self.keep(host, pool)
        return pool


# --- the game ----------------------------------------------------------------------


def year_question(photo: int, year: int, this_year: int, rng: random.Random) -> dict[str, Any]:
    near = [y for d in range(1, YEARS_NEAR + 1) for y in (year - d, year + d)
            if OLDEST <= y <= this_year]
    rng.shuffle(near)
    options = choices(rng, year, near)
    return {"kind": "year", "params": {}, "options": options, "answer": options.index(year),
            "photo": photo}


def place_question(photo: int, place: str, places: list[str],
                   rng: random.Random) -> dict[str, Any] | None:
    others = [p for p in places if p != place]
    if len(others) < PLACES_MOST - 1:
        return None
    rng.shuffle(others)
    options = choices(rng, place, others, PLACES_MOST)
    return {"kind": "place", "params": {}, "options": options, "answer": options.index(place),
            "photo": photo}


def photo_questions(facts: list[dict[str, Any]], count: int, ask: str, rng: random.Random,
                    this_year: int | None = None) -> list[dict[str, Any]]:
    """Up to `count` questions, one photo each: its year, its place, or the two
    in turn (`ask`). `facts` are the photos' years and places, by index."""
    this_year = this_year or datetime.date.today().year
    places = sorted({f["place"] for f in facts if f.get("place")})
    order = list(range(len(facts)))
    rng.shuffle(order)
    made: list[dict[str, Any]] = []
    for i in order:
        if len(made) >= count:
            break
        fact = facts[i]
        want_place = ask == "place" or (ask == "both" and len(made) % 2 == 1)
        q = None
        if want_place and fact.get("place"):
            q = place_question(i, fact["place"], places, rng)
        if q is None and ask != "place" and fact.get("year"):
            q = year_question(i, int(fact["year"]), this_year, rng)
        if q is not None:
            made.append(q)
    return made


class PhotoTrivia(HouseholdTrivia):
    """Household trivia's clock and scoring, with the questions from photos."""

    manifest = Manifest(
        id="photos", min_players=1, guests=True, photos=True,
        options={"count": (8, 5, 12), "ask": ("both", "year", "place")},
    )

    def start(self, table: Table, now: float) -> dict[str, Any]:
        facts = table.facts if isinstance(table.facts, list) else []
        made = photo_questions(facts, table.options["count"], table.options["ask"], table.rng)
        state = {"questions": made, "i": -1, "phase": "question", "until": now,
                 "answers": {}, "scores": {s.id: 0 for s in table.players},
                 "right": {s.id: 0 for s in table.players}, "gained": {}}
        self._ask(state, 0, now)
        return state

    def shared(self, state: dict[str, Any], now: float) -> dict[str, Any]:
        out = super().shared(state, now)
        if out["q"] is not None:
            # Which photo: the screen fetches it from the game (api/games.py).
            out["q"]["photo"] = state["questions"][state["i"]]["photo"]
        return out
