"""Trivia: questions made from the house's own data, general-knowledge
questions, or both mixed (the host's `mix`).

Household questions: which room has the most lights, how many lights the
kitchen has, who did the most chores this week, how many chores one person
did, who has the most points, which month a birthday is in, whose birthday
comes next, how many rooms the house has. Birthdays are the yearly
countdowns tied to a person (Household → Countdowns, "Whose birthday"). They come from
`Facts`, gathered here from what the players may all see (`gather`), and a
question that the data cannot answer fairly (a tie for "the most", too few
rooms) is never asked.

General questions: a bundled selection from the Open Trivia Database
(general_trivia.json, CC BY-SA 4.0, made by scripts/make_trivia_questions.py;
never fetched at runtime). Their text is the set's own, in English, so a
view carries it (`text`) with `lang` and `credit` for the screen to say where
it came from. `ages` "kids" keeps to the set's easy questions; "family" takes
easy and medium.

Everybody gets the same question at once: the shared screen shows it with
four answers, each phone the four buttons, both with the clock (`left` of
`total` seconds; a game for kids gives longer). Faster right answers score more.
The game takes household members only (its manifest's `household_data`):
a guest's phone could otherwise read the family's birthdays.
"""

from __future__ import annotations

import json
import random
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import cache
from pathlib import Path
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.games.contract import Game, Manifest, Table, choices

log = get_logger(__name__)

#: Seconds to answer, then seconds the answer stays up.
ANSWER_S = 20.0
#: Seconds to answer when the host picked the kids' questions: time to read.
ANSWER_KIDS_S = 30.0
REVEAL_S = 6.0
#: The most a right answer is worth (the fastest), and the least.
TOP, BASE = 1000, 500


@dataclass
class Facts:
    """What the questions may use. Names are as the household wrote them."""

    #: Room name -> lights in it (Home Assistant's areas and `light.*`).
    lights: dict[str, int] = field(default_factory=dict)
    #: Person name -> chores they did in the last seven days.
    chores_week: dict[str, int] = field(default_factory=dict)
    #: Person name -> chore points now.
    points: dict[str, int] = field(default_factory=dict)
    #: (title, month 1-12) of yearly countdowns tied to a person: birthdays.
    birthdays: list[tuple[str, int]] = field(default_factory=list)
    #: Person name -> days until their next birthday (0: today).
    next_birthdays: dict[str, int] = field(default_factory=dict)
    #: Every room's name.
    rooms: list[str] = field(default_factory=list)

    def public_kinds(self) -> list[str]:
        """The question kinds this data can make (for the screen's setup)."""
        return [kind for kind, make in MAKERS.items()
                if make(self, random.Random(0)) is not None]  # noqa: S311


def _unique_top(counts: dict[str, int]) -> str | None:
    """The one with the most, when exactly one has it and it is more than none."""
    if len(counts) < 2:
        return None
    ranked = sorted(counts.items(), key=lambda kv: -kv[1])
    if ranked[0][1] <= 0 or ranked[0][1] == ranked[1][1]:
        return None
    return ranked[0][0]


def _most(counts: dict[str, int], kind: str, rng: random.Random) -> dict[str, Any] | None:
    top = _unique_top(counts)
    if top is None:
        return None
    others = [name for name in counts if name != top]
    rng.shuffle(others)
    options = choices(rng, top, others)
    return {"kind": kind, "params": {}, "options": options, "answer": options.index(top)}


def _numbers(right: int, rng: random.Random) -> list[int]:
    near = [right + d for d in (1, -1, 2, -2, 3, 4) if right + d >= 0]
    rng.shuffle(near)
    return choices(rng, right, near)


def most_lights(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    return _most(facts.lights, "mostLights", rng)


def lights_in(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    rooms = [room for room, n in facts.lights.items() if n > 0]
    if not rooms:
        return None
    room = rng.choice(sorted(rooms))
    options = _numbers(facts.lights[room], rng)
    return {"kind": "lightsIn", "params": {"room": room}, "options": options,
            "answer": options.index(facts.lights[room])}


def most_chores(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    return _most(facts.chores_week, "mostChores", rng)


def chores_by(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    # Only once somebody did a chore this week: a house without chores is all zeros.
    if not any(n > 0 for n in facts.chores_week.values()):
        return None
    name = rng.choice(sorted(facts.chores_week))
    right = facts.chores_week[name]
    options = _numbers(right, rng)
    return {"kind": "choresBy", "params": {"name": name}, "options": options,
            "answer": options.index(right)}


def most_points(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    return _most(facts.points, "mostPoints", rng)


def birthday_month(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    if not facts.birthdays:
        return None
    title, month = rng.choice(facts.birthdays)
    others = [m for m in range(1, 13) if m != month]
    rng.shuffle(others)
    options = choices(rng, month, others)
    # The options are month numbers: the screens name the months in their language.
    return {"kind": "birthdayMonth", "params": {"title": title}, "options": options,
            "answer": options.index(month), "months": True}


def next_birthday(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    # Two people at least whose birthday the house knows, and one of them soonest.
    if len(facts.next_birthdays) < 2:
        return None
    ranked = sorted(facts.next_birthdays.items(), key=lambda kv: kv[1])
    if ranked[0][1] == ranked[1][1]:
        return None
    soonest = ranked[0][0]
    others = [name for name in facts.next_birthdays if name != soonest]
    rng.shuffle(others)
    options = choices(rng, soonest, others)
    return {"kind": "nextBirthday", "params": {}, "options": options,
            "answer": options.index(soonest)}


def room_count(facts: Facts, rng: random.Random) -> dict[str, Any] | None:
    if len(facts.rooms) < 2:
        return None
    right = len(facts.rooms)
    options = _numbers(right, rng)
    return {"kind": "roomCount", "params": {}, "options": options,
            "answer": options.index(right)}


MAKERS = {
    "mostLights": most_lights, "lightsIn": lights_in, "mostChores": most_chores,
    "choresBy": chores_by, "mostPoints": most_points, "birthdayMonth": birthday_month,
    "nextBirthday": next_birthday, "roomCount": room_count,
}


#: The bundled general-knowledge set (CC BY-SA 4.0: credited wherever it is shown).
GENERAL_FILE = Path(__file__).with_name("general_trivia.json")
#: What the screens show under a general question.
CREDIT = {"source": "Open Trivia Database", "url": "https://opentdb.com",
          "license": "CC BY-SA 4.0", "license_url": "https://creativecommons.org/licenses/by-sa/4.0/"}


@cache
def general_set() -> tuple[dict[str, Any], ...]:
    """Every general question in the bundled file: `q`, `a`, `wrong`, `topic`, `level`."""
    try:
        doc = json.loads(GENERAL_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        log.warning("trivia_general_unread", error=str(exc))
        return ()
    return tuple(doc.get("questions", ()))


def general_questions(count: int, ages: str, rng: random.Random) -> list[dict[str, Any]]:
    """Up to `count` general questions for `ages` ("kids": the easy ones; "family":
    easy and medium), topics taken in turn so one subject does not fill the game."""
    pool = [q for q in general_set() if ages != "kids" or q.get("level") == "kids"]
    by_topic: dict[str, list[dict[str, Any]]] = {}
    for q in pool:
        by_topic.setdefault(str(q.get("topic", "")), []).append(q)
    topics = sorted(by_topic)
    rng.shuffle(topics)
    for items in by_topic.values():
        rng.shuffle(items)
    made: list[dict[str, Any]] = []
    while len(made) < count and any(by_topic.values()):
        for topic in topics:
            if by_topic[topic] and len(made) < count:
                item = by_topic[topic].pop()
                options = [item["a"], *item["wrong"]]
                rng.shuffle(options)
                made.append({"kind": "general", "params": {}, "text": item["q"],
                             "options": options, "answer": options.index(item["a"])})
    return made


def make_questions(facts: Facts, options: dict[str, Any],
                   rng: random.Random) -> list[dict[str, Any]]:
    """A game's questions as the host set it up: `mix` "house", "general" or
    "both" (every other one general, the rest of whichever runs short from
    the other), `ages` for the general ones, `count` in all."""
    count = int(options.get("count", 8))
    mix = options.get("mix", "both")
    ages = str(options.get("ages", "family"))
    if mix == "house":
        return questions(facts, count, rng)
    if mix == "general":
        return general_questions(count, ages, rng)
    house = questions(facts, count // 2, rng)
    general = general_questions(count - len(house), ages, rng)
    made: list[dict[str, Any]] = []
    while house or general:
        for source in (general, house):
            if source:
                made.append(source.pop(0))
    return made[:count]


def questions(facts: Facts, count: int, rng: random.Random) -> list[dict[str, Any]]:
    """Up to `count` questions, the kinds taken in turn so one kind does not
    fill the game, no question twice."""
    made: list[dict[str, Any]] = []
    seen: set[str] = set()
    kinds = list(MAKERS)
    rng.shuffle(kinds)
    misses = 0
    while len(made) < count and misses < len(kinds) * 4:
        kind = kinds[(len(made) + misses) % len(kinds)]
        q = MAKERS[kind](facts, rng)
        key = f"{q['kind']}:{q['params']}" if q else ""
        if q is None or key in seen:
            misses += 1
            continue
        seen.add(key)
        made.append(q)
    return made


# --- what the players may all see -----------------------------------------------


def gather(ctx: Any, *, rooms_allowed: set[str] | None) -> Facts:
    """The house's facts for a game. `rooms_allowed`: the Home Assistant area
    ids every player (and the screen) may see, None for all of them (a Kid
    profile narrowed to some rooms asks only about those). Each source is
    read on its own: one that cannot be read leaves its questions out."""
    facts = Facts()
    try:
        snapshot = ctx.registry.snapshot
        areas = {a.area_id: a.name for a in snapshot.areas.values()
                 if rooms_allowed is None or a.area_id in rooms_allowed}
        facts.rooms = sorted(areas.values())
        lights: Counter[str] = Counter({name: 0 for name in areas.values()})
        for info in snapshot.entities.values():
            if info.domain == "light" and not info.disabled and not info.hidden:
                area = info.area_id or (snapshot.devices.get(info.device_id).area_id
                                        if info.device_id in snapshot.devices else None)
                if area in areas:
                    lights[areas[area]] += 1
        facts.lights = dict(lights)
    except Exception as exc:  # noqa: BLE001 - no registry: no room questions
        log.debug("trivia_rooms_unread", error=str(exc))
    try:
        from homeframe.chores.household import household
        from homeframe.chores.service import chores_of

        service = chores_of(ctx)
        members = household(ctx)
        names = {m.id: m.name for m in members}
        since = (date.today() - timedelta(days=6)).isoformat()
        done: Counter[str] = Counter({m.name: 0 for m in members})
        for line in service.history(limit=1000):
            if str(line.get("day") or "") >= since and line.get("person") in names:
                done[names[line["person"]]] += 1
        facts.chores_week = dict(done)
        balances = service.balances()
        facts.points = {names[pid]: total for pid, total in balances.items() if pid in names}
    except Exception as exc:  # noqa: BLE001 - no chores: no chore questions
        log.debug("trivia_chores_unread", error=str(exc))
    try:
        facts.birthdays, facts.next_birthdays = birthdays_of(
            ctx.local.config().countdowns, _member_names(ctx), date.today())
    except Exception as exc:  # noqa: BLE001 - no countdowns: no birthday questions
        log.debug("trivia_countdowns_unread", error=str(exc))
    return facts


def _member_names(ctx: Any) -> dict[str, str]:
    """Person id (and Home Assistant entity) -> name, for whose birthday a countdown is."""
    try:
        from homeframe.chores.household import household

        names: dict[str, str] = {}
        for m in household(ctx):
            names[m.id] = m.name
            if m.entity_id:
                names[m.entity_id] = m.name
        return names
    except Exception as exc:  # noqa: BLE001 - nobody known: birthdays by their titles only
        log.debug("trivia_people_unread", error=str(exc))
        return {}


def birthdays_of(countdowns: list[Any], names: dict[str, str],
                 today: date) -> tuple[list[tuple[str, int]], dict[str, int]]:
    """The yearly countdowns tied to a person: (title, month) of each, and the
    days until each known person's next one. A countdown for somebody no
    longer in the household still has its month asked, by its title."""
    from homeframe.standalone.countdowns import next_day

    months: list[tuple[str, int]] = []
    soon: dict[str, int] = {}
    for countdown in countdowns:
        if not (countdown.yearly and countdown.person):
            continue
        months.append((countdown.title, date.fromisoformat(countdown.date).month))
        name = names.get(countdown.person)
        day = next_day(countdown, today)
        if name and day is not None:
            days = (day - today).days
            soon[name] = min(days, soon.get(name, days))
    return months, soon


class HouseholdTrivia(Game):
    manifest = Manifest(
        id="trivia", min_players=1, guests=False, household_data=True,
        options={"mix": ("both", "house", "general"), "ages": ("family", "kids"),
                 "count": (8, 5, 12)},
    )

    def start(self, table: Table, now: float) -> dict[str, Any]:
        facts = table.facts if isinstance(table.facts, Facts) else Facts()
        made = make_questions(facts, table.options, table.rng)
        state = {"questions": made, "i": -1, "phase": "question", "until": now,
                 "answer_s": ANSWER_KIDS_S if table.options.get("ages") == "kids" else ANSWER_S,
                 "answers": {}, "scores": {s.id: 0 for s in table.players},
                 "right": {s.id: 0 for s in table.players}, "gained": {}}
        self._ask(state, 0, now)
        return state

    def join(self, state: dict[str, Any], seat, now: float) -> None:
        state["scores"].setdefault(seat.id, 0)
        state["right"].setdefault(seat.id, 0)

    def _ask(self, state: dict[str, Any], i: int, now: float) -> None:
        state["i"] = i
        state["answers"] = {}
        state["gained"] = {}
        if i >= len(state["questions"]):
            state["phase"] = "over"
            return
        state["phase"] = "question"
        state["asked_at"] = now
        state["until"] = now + state.get("answer_s", ANSWER_S)

    def _reveal(self, state: dict[str, Any], now: float) -> None:
        q = state["questions"][state["i"]]
        for player, (choice, at) in state["answers"].items():
            if choice == q["answer"]:
                left = max(0.0, state["until"] - at) / state.get("answer_s", ANSWER_S)
                gained = BASE + int((TOP - BASE) * left)
                state["gained"][player] = gained
                state["scores"][player] = state["scores"].get(player, 0) + gained
                state["right"][player] = state["right"].get(player, 0) + 1
        state["phase"] = "reveal"
        state["until"] = now + REVEAL_S

    def play(self, state: dict[str, Any], player: str, move: dict[str, Any],
             now: float) -> bool:
        if state["phase"] != "question" or player not in state["scores"]:
            return False
        choice = move.get("choice")
        q = state["questions"][state["i"]]
        if (not isinstance(choice, int) or isinstance(choice, bool)
                or not 0 <= choice < len(q["options"]) or move.get("n") != state["i"] + 1
                or player in state["answers"]):
            return False
        state["answers"][player] = (choice, now)
        if len(state["answers"]) >= len(state["scores"]):
            self._reveal(state, now)
        return True

    def tick(self, state: dict[str, Any], now: float) -> bool:
        if state["phase"] == "question" and now >= state["until"]:
            self._reveal(state, now)
            return True
        if state["phase"] == "reveal" and now >= state["until"]:
            self._ask(state, state["i"] + 1, now)
            return True
        return False

    def advance(self, state: dict[str, Any], now: float) -> bool:
        if state["phase"] == "question":
            self._reveal(state, now)
            return True
        if state["phase"] == "reveal":
            self._ask(state, state["i"] + 1, now)
            return True
        return False

    def deadline(self, state: dict[str, Any]) -> float | None:
        return state["until"] if state["phase"] in ("question", "reveal") else None

    def over(self, state: dict[str, Any]) -> bool:
        return state["phase"] == "over"

    def scores(self, state: dict[str, Any]) -> dict[str, int]:
        return dict(state["scores"])

    def results(self, state: dict[str, Any]) -> dict[str, dict[str, int]]:
        asked = min(len(state["questions"]), max(0, state["i"] + (state["phase"] == "reveal")))
        return {pid: {"right": n, "asked": asked} for pid, n in state["right"].items()}

    def _question(self, state: dict[str, Any], now: float) -> dict[str, Any] | None:
        if state["phase"] not in ("question", "reveal"):
            return None
        q = state["questions"][state["i"]]
        out = {"n": state["i"] + 1, "of": len(state["questions"]), "kind": q["kind"],
               "params": q["params"], "options": q["options"], "months": bool(q.get("months")),
               "left": max(0, round(state["until"] - now)),
               "total": round(state.get("answer_s", ANSWER_S))}
        if q["kind"] == "general":
            out.update(text=q["text"], lang="en", credit=CREDIT)
        if state["phase"] == "reveal":
            out["answer"] = q["answer"]
        return out

    def shared(self, state: dict[str, Any], now: float) -> dict[str, Any]:
        return {"phase": state["phase"], "q": self._question(state, now),
                "answered": sorted(state["answers"]), "gained": dict(state["gained"]),
                "empty": not state["questions"]}

    def private(self, state: dict[str, Any], player: str, now: float) -> dict[str, Any]:
        mine = state["answers"].get(player)
        return {"phase": state["phase"], "q": self._question(state, now),
                "mine": mine[0] if mine else None, "gained": state["gained"].get(player),
                "score": state["scores"].get(player, 0)}
