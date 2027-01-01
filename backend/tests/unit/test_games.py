"""Games with phones as controllers (#355, games/): the two games' rules, the
spelling words, and the live sessions (screens, joins, rejoins, tokens, the
end of a game). A made-up household; no house is read here."""

from __future__ import annotations

import random
import re
from dataclasses import dataclass

import pytest

from homeframe.games import sessions as sessions_mod
from homeframe.games import spelling
from homeframe.games import trivia as trivia_mod
from homeframe.games.contract import Seat, Table
from homeframe.games.model import GameSettings
from homeframe.games.quiz import KidsQuiz, math_question
from homeframe.games.sessions import GameError, Games, Who, clean_name
from homeframe.games.trivia import (
    ANSWER_KIDS_S,
    ANSWER_S,
    BASE,
    REVEAL_S,
    TOP,
    Facts,
    HouseholdTrivia,
    birthdays_of,
    general_questions,
    general_set,
    make_questions,
    questions,
)

# --- spelling and math ------------------------------------------------------------


@pytest.mark.parametrize("language", sorted(spelling.WORDS))
def test_every_word_has_three_misspellings_and_none_is_the_word(language: str) -> None:
    rng = random.Random(7)
    for words in spelling.WORDS[language].values():
        for word in words:
            wrong = spelling.misspellings(word, language, rng)
            assert len(wrong) >= 3, word
            assert word not in wrong and word.lower() not in [w.lower() for w in wrong]
            # A capital stays a capital (German nouns).
            assert all(w[0].isupper() == word[0].isupper() for w in wrong), word


def test_a_spelling_question_holds_the_word_once() -> None:
    q = spelling.question("en", 3, random.Random(1))
    assert q is not None and q["kind"] == "spell" and len(q["options"]) == 4
    assert q["options"][q["answer"]] == q["word"]
    assert q["options"].count(q["word"]) == 1
    assert spelling.question("ar", 1, random.Random(1)) is None
    assert spelling.language_of("en-GB") == "en" and spelling.language_of("ar") is None


@pytest.mark.parametrize("level", [1, 2, 3, 4])
def test_math_questions_are_right_at_each_level(level: int) -> None:
    rng = random.Random(level)
    for _ in range(200):
        q = math_question(level, rng)
        a, b, op = q["a"], q["b"], q["op"]
        right = {"+": lambda: a + b, "-": lambda: a - b, "×": lambda: a * b,
                 "÷": lambda: a // b}[op]()
        assert q["options"][q["answer"]] == right
        assert len(set(q["options"])) == 4 and min(q["options"]) >= 0
        if op == "÷":
            assert a % b == 0
        if level == 1:
            assert max(a, b, right) <= 10


# --- the Kids' quiz -------------------------------------------------------------


def _quiz(players=("a", "b"), **options):
    game = KidsQuiz()
    table = Table(players=[Seat(p, kid=True, level=1 if p == "a" else None) for p in players],
                  options=game.options(options), language="en-US", rng=random.Random(3))
    return game, game.start(table, 0.0)


def _answer(game, state, player, right=True):
    me = state["players"][player]
    q = me["q"]
    choice = q["answer"] if right else (q["answer"] + 1) % len(q["options"])
    return game.play(state, player, {"choice": choice, "n": me["n"]}, 1.0)


def test_each_child_gets_their_own_questions_at_their_own_level() -> None:
    game, state = _quiz(count=5, level=3)
    assert state["players"]["a"]["level"] == 1 and state["players"]["b"]["level"] == 3
    mine = game.private(state, "a", 0.0)
    assert "answer" not in mine["q"] and "word" not in mine["q"]
    assert mine["q"]["n"] == 1
    # The shared screen shows how far each has got, never a question.
    shared = game.shared(state, 0.0)
    assert "q" not in str(shared["players"]) and set(shared["players"]) == {"a", "b"}


def test_a_spelling_word_is_said_on_the_phone_only() -> None:
    game, state = _quiz(players=("a",), subject="spelling", count=5)
    mine = game.private(state, "a", 0.0)["q"]
    assert mine["kind"] == "spell" and mine["say"] in mine["options"] and mine["lang"] == "en"
    assert mine["say"] not in str(game.shared(state, 0.0))


def test_math_stands_in_for_spelling_in_a_language_without_words() -> None:
    game = KidsQuiz()
    table = Table(players=[Seat("a")], options=game.options({"subject": "spelling"}),
                  language="ar", rng=random.Random(1))
    state = game.start(table, 0.0)
    assert state["options"]["subject"] == "math" and state["players"]["a"]["q"]["kind"] == "math"


def test_a_late_second_tap_answers_nothing() -> None:
    game, state = _quiz(players=("a",), count=5)
    me = state["players"]["a"]
    n = me["n"]
    assert game.play(state, "a", {"choice": me["q"]["answer"], "n": n}, 1.0)
    assert not game.play(state, "a", {"choice": 0, "n": n}, 1.1)
    assert not game.play(state, "a", {"choice": True, "n": me["n"]}, 1.1)
    assert not game.play(state, "a", {"choice": 9, "n": me["n"]}, 1.1)
    assert not game.play(state, "nobody", {"choice": 0, "n": 1}, 1.1)
    assert me["asked"] == 1 and me["right"] == 1


def test_the_quiz_is_over_when_everyone_is_done_and_scores_count_right_answers() -> None:
    game, state = _quiz(count=5)
    for _ in range(5):
        _answer(game, state, "a")
    assert not game.over(state)
    for i in range(5):
        _answer(game, state, "b", right=i < 2)
    assert game.over(state)
    assert game.scores(state) == {"a": 5, "b": 2}
    assert game.results(state)["b"] == {"right": 2, "asked": 5, "count": 5}
    assert game.private(state, "a", 0.0).get("q") is None


def test_the_screen_can_end_the_quiz_early() -> None:
    game, state = _quiz(count=5)
    _answer(game, state, "a")
    assert game.advance(state, 2.0) and game.over(state)
    assert game.results(state)["a"]["asked"] == 1
    with pytest.raises(ValueError):
        game.options({"count": 1000})


# --- Household trivia -------------------------------------------------------------


FACTS = Facts(lights={"Kitchen": 6, "Hall": 2, "Den": 1}, chores_week={"Ann": 4, "Bo": 1},
              points={"Ann": 3, "Bo": 12}, birthdays=[("Bo's birthday", 3)],
              rooms=["Den", "Hall", "Kitchen"])


def test_questions_come_from_the_house_and_are_right() -> None:
    made = questions(FACTS, 12, random.Random(5))
    assert len(made) >= 6
    kinds = {q["kind"] for q in made}
    assert {"mostLights", "mostChores", "mostPoints", "birthdayMonth", "roomCount"} <= kinds
    for q in made:
        right = q["options"][q["answer"]]
        if q["kind"] == "mostLights":
            assert right == "Kitchen"
        elif q["kind"] == "mostChores":
            assert right == "Ann"
        elif q["kind"] == "mostPoints":
            assert right == "Bo"
        elif q["kind"] == "birthdayMonth":
            assert right == 3 and q["months"]
        elif q["kind"] == "lightsIn":
            assert right == FACTS.lights[q["params"]["room"]]
        elif q["kind"] == "roomCount":
            assert right == 3


def test_a_tie_or_too_little_data_is_never_asked() -> None:
    tie = Facts(chores_week={"Ann": 2, "Bo": 2}, points={"Ann": 0, "Bo": 0})
    # Only how many chores one of them did: never "who did the most" or "has the most points".
    assert {q["kind"] for q in questions(tie, 8, random.Random(1))} == {"choresBy"}
    assert questions(Facts(), 8, random.Random(1)) == []


def test_chores_by_one_person_and_the_next_birthday_are_right() -> None:
    facts = Facts(chores_week={"Ann": 4, "Bo": 1, "Cy": 0},
                  next_birthdays={"Ann": 40, "Bo": 3, "Cy": 200})
    made = questions(facts, 12, random.Random(7))
    kinds = {q["kind"] for q in made}
    assert {"choresBy", "nextBirthday"} <= kinds
    for q in made:
        right = q["options"][q["answer"]]
        if q["kind"] == "choresBy":
            assert right == facts.chores_week[q["params"]["name"]]
        elif q["kind"] == "nextBirthday":
            assert right == "Bo" and set(q["options"]) == {"Ann", "Bo", "Cy"}
    # Nobody did a chore, one birthday known, or two on the same day: not asked.
    quiet = Facts(chores_week={"Ann": 0, "Bo": 0}, next_birthdays={"Ann": 3})
    assert questions(quiet, 8, random.Random(1)) == []
    twins = Facts(next_birthdays={"Ann": 3, "Bo": 3})
    assert questions(twins, 8, random.Random(1)) == []


def test_birthdays_are_the_yearly_countdowns_tied_to_a_person() -> None:
    from datetime import date

    from homeframe.standalone.model import Countdown

    countdowns = [
        Countdown(id="1", title="Ann's birthday", date="2015-03-02", yearly=True, person="p_ann"),
        Countdown(id="2", title="Bo's birthday", date="2012-12-30", yearly=True,
                  person="person.bo"),
        Countdown(id="3", title="Our anniversary", date="2010-06-01", yearly=True),
        Countdown(id="4", title="Trip", date="2027-02-01", person="p_ann"),
        Countdown(id="5", title="Gran's birthday", date="1950-01-09", yearly=True,
                  person="p_gone"),
    ]
    names = {"p_ann": "Ann", "p_bo": "Bo", "person.bo": "Bo"}
    months, soon = birthdays_of(countdowns, names, date(2026, 12, 31))
    assert months == [("Ann's birthday", 3), ("Bo's birthday", 12), ("Gran's birthday", 1)]
    # Bo's was yesterday: next year's. Gran is not in the household: no "whose is next".
    assert soon == {"Ann": 61, "Bo": 364}


def test_kids_get_longer_to_answer_and_every_view_says_the_whole_time() -> None:
    game = HouseholdTrivia()
    for ages, seconds in (("family", ANSWER_S), ("kids", ANSWER_KIDS_S)):
        table = Table(players=[Seat("a")], facts=FACTS, rng=random.Random(1),
                      options=game.options({"mix": "house", "ages": ages, "count": 5}))
        state = game.start(table, 0.0)
        assert state["until"] == seconds
        assert game.shared(state, 5.0)["q"]["total"] == round(seconds)
        assert game.private(state, "a", 5.0)["q"]["left"] == round(seconds - 5)
    assert ANSWER_KIDS_S > ANSWER_S


def _trivia(players=("a", "b")):
    game = HouseholdTrivia()
    table = Table(players=[Seat(p) for p in players], options=game.options({"count": 5}),
                  facts=FACTS, rng=random.Random(2))
    return game, game.start(table, 100.0)


def test_a_faster_right_answer_scores_more_and_each_answers_once() -> None:
    game, state = _trivia()
    q = state["questions"][0]
    wrong = (q["answer"] + 1) % len(q["options"])
    assert game.play(state, "a", {"choice": q["answer"], "n": 1}, 101.0)
    assert not game.play(state, "a", {"choice": wrong, "n": 1}, 102.0)
    assert not game.play(state, "b", {"choice": q["answer"], "n": 2}, 102.0)
    assert game.private(state, "a", 101.0)["mine"] == q["answer"]
    # The shared screen shows the question and who has answered, not what.
    shared = game.shared(state, 101.0)
    assert shared["answered"] == ["a"] and "answer" not in shared["q"]
    assert game.play(state, "b", {"choice": q["answer"], "n": 1}, 115.0)
    # Everyone answered: the answer shows at once.
    assert state["phase"] == "reveal" and game.shared(state, 115.0)["q"]["answer"] == q["answer"]
    a, b = state["scores"]["a"], state["scores"]["b"]
    assert TOP >= a > b >= BASE


def test_the_clock_reveals_then_moves_on_and_ends() -> None:
    game, state = _trivia()
    now = 100.0
    assert not game.tick(state, now + 1)
    assert game.tick(state, now + ANSWER_S) and state["phase"] == "reveal"
    assert state["scores"] == {"a": 0, "b": 0}
    assert game.tick(state, now + ANSWER_S + REVEAL_S) and state["i"] == 1
    for _ in range(len(state["questions"]) * 2):
        game.advance(state, now)
    assert game.over(state) and game.deadline(state) is None


# --- general questions (Open Trivia Database, CC BY-SA 4.0) -----------------------


def test_the_bundled_general_set_is_whole_and_family_friendly() -> None:
    doc = trivia_mod.json.loads(trivia_mod.GENERAL_FILE.read_text(encoding="utf-8"))
    assert doc["license"] == "CC-BY-SA-4.0" and "opentdb.com" in doc["source"] and doc["changes"]
    items = general_set()
    assert len(items) >= 300
    assert {q["level"] for q in items} == {"kids", "family"}
    assert sum(q["level"] == "kids" for q in items) >= 150
    blocked = re.compile(r"\b(kill|murder|war|gun|drugs?|alcohol|beer|sex|nazi)\b", re.I)
    for q in items:
        answers = [q["a"], *q["wrong"]]
        assert len(answers) == 4 and len({a.lower() for a in answers}) == 4, q["q"]
        assert all(a.strip() for a in answers) and q["q"].strip()
        assert not re.search(r"&(quot|amp|#0?39);", q["q"])  # entities decoded
        assert not blocked.search(" ".join([q["q"], *answers])), q["q"]


def test_general_questions_are_right_and_kids_get_the_easy_ones() -> None:
    by_text = {q["q"]: q for q in general_set()}
    made = general_questions(12, "kids", random.Random(4))
    assert len(made) == 12 and len({q["text"] for q in made}) == 12
    for q in made:
        source = by_text[q["text"]]
        assert source["level"] == "kids"
        assert q["kind"] == "general" and q["options"][q["answer"]] == source["a"]
        assert sorted(q["options"]) == sorted([source["a"], *source["wrong"]])
    # Topics taken in turn: twelve questions are never all one subject.
    assert len({by_text[q["text"]]["topic"] for q in made}) >= 4
    family = general_questions(200, "family", random.Random(4))
    assert {by_text[q["text"]]["level"] for q in family} == {"kids", "family"}


def test_the_host_mixes_house_and_general_questions() -> None:
    rng = random.Random(3)
    house = make_questions(FACTS, {"mix": "house", "count": 8}, rng)
    assert house and all(q["kind"] != "general" for q in house)
    general = make_questions(FACTS, {"mix": "general", "ages": "family", "count": 8}, rng)
    assert [q["kind"] for q in general] == ["general"] * 8
    both = make_questions(FACTS, {"mix": "both", "ages": "kids", "count": 8}, rng)
    kinds = [q["kind"] == "general" for q in both]
    assert len(both) == 8 and kinds[:2] == [True, False] and sum(kinds) == 4
    # A house with little to ask: general questions make up the rest.
    little = Facts(rooms=["Den", "Hall"])
    assert len(make_questions(little, {"mix": "both", "count": 8}, rng)) == 8


def test_a_general_question_carries_its_text_language_and_credit() -> None:
    game = HouseholdTrivia()
    assert list(game.manifest.options) == ["mix", "ages", "count"]
    table = Table(players=[Seat("a")], facts=Facts(), rng=random.Random(1),
                  options=game.options({"mix": "general", "ages": "kids", "count": 5}))
    state = game.start(table, 0.0)
    shared = game.shared(state, 1.0)["q"]
    assert shared["kind"] == "general" and shared["text"] and shared["lang"] == "en"
    assert shared["credit"]["license"] == "CC BY-SA 4.0" and "answer" not in shared
    assert game.private(state, "a", 1.0)["q"]["credit"]["url"] == "https://opentdb.com"
    with pytest.raises(ValueError, match="ages"):
        game.options({"ages": "toddlers"})


# --- sessions -------------------------------------------------------------------


@dataclass
class _Policy:
    profile: str = "adult"
    rooms: frozenset[str] | None = None
    ended: bool = False


class _Permissions:
    def __init__(self) -> None:
        self.screens: dict[str, list] = {}
        self.people: dict[str, list] = {}

    def policies_for(self, host: str) -> list:
        return self.screens.get(host, [])

    def person_policies(self, person):
        return self.people.get(person, [])


class _Ctx:
    def __init__(self) -> None:
        self.permissions = _Permissions()


class _Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock() -> _Clock:
    return _Clock()


@pytest.fixture
def games(clock, monkeypatch) -> Games:
    monkeypatch.setattr(sessions_mod, "gather", lambda ctx, rooms_allowed: FACTS)
    monkeypatch.setattr("homeframe.games.store.settings",
                        lambda ctx: GameSettings(levels={"kid_robin": 3}))
    return Games(_Ctx(), clock=clock)


def _screen(games: Games, host: str = "panel:kitchen"):
    return games.screen(games.screen_pass(host))


ROBIN = Who(person="kid_robin", name="Robin", kid=True, colour="#3366cc", photo=True)
ALEX = Who(person="alex", name="Alex")


def test_a_phone_joins_by_the_code_or_the_link_and_only_that_game(games) -> None:
    session = games.open(_screen(games), "quiz", {"count": 5})
    other = games.open(_screen(games, "panel:den"), "quiz", None)
    assert games.find(secret=session.secret) is session
    assert games.find(code=session.code.lower()) is session
    assert games.find(code="ZZZZZ") is None and games.find(secret="nope") is None
    player, token = games.join(session, Who(), "  Sam  ")
    assert player.name == "Sam" and player.guest
    found = games.player(token)
    assert found is not None and found[0] is session and found[0] is not other
    assert games.player("not-a-token") is None


def test_a_guest_needs_a_name_of_their_own(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    with pytest.raises(GameError, match="name_needed"):
        games.join(session, Who(), " \u202e\u200b ")
    games.join(session, Who(), "Sam")
    with pytest.raises(GameError, match="name_taken"):
        games.join(session, Who(), "sam")
    assert clean_name("Ma\u202ex\nine " * 5) == "Maxine Maxine Maxine"


def test_a_member_comes_back_as_themselves_and_the_old_token_stops(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    first, old = games.join(session, ROBIN)
    again, new = games.join(session, ROBIN)
    assert again is first and old != new
    assert games.player(old) is None and games.player(new)[1] is first
    assert len(session.players) == 1 and first.kid and not first.guest


def test_a_phone_that_slept_rejoins_with_its_token(games) -> None:
    session = games.open(_screen(games), "quiz", {"count": 5})
    player, token = games.join(session, Who(), "Sam")
    games.start(session)
    n_before = session.state["players"][player.id]["n"]
    # The socket went away; the same token finds the same player and their place.
    again = games.player(token)
    assert again is not None and again[1] is player
    assert session.state["players"][player.id]["n"] == n_before


def test_household_trivia_takes_no_guests_and_no_guest_screen(games) -> None:
    session = games.open(_screen(games), "trivia", None)
    with pytest.raises(GameError, match="members_only"):
        games.join(session, Who(), "Sam")
    games.join(session, ALEX)
    games.start(session)
    assert session.phase == "playing"
    guest_tv = "tv:guestroom"
    games._ctx.permissions.screens[guest_tv] = [_Policy(profile="guest")]  # noqa: SLF001
    passed = _screen(games, guest_tv)
    assert passed.guest
    with pytest.raises(GameError, match="not_here"):
        games.open(passed, "trivia", None)
    # Photo flashback isn't offered either: this screen's photos were never looked up.
    assert {g["id"]: g["offered"] for g in games.catalog(passed)} == {
        "quiz": True, "trivia": False, "sketch": True, "photos": False}


def test_trivia_with_nothing_to_ask_does_not_start(games, monkeypatch) -> None:
    monkeypatch.setattr(sessions_mod, "gather", lambda ctx, rooms_allowed: Facts())
    session = games.open(_screen(games), "trivia", {"mix": "house"})
    games.join(session, ALEX)
    with pytest.raises(GameError, match="no_questions"):
        games.start(session)


def test_a_house_with_nothing_to_ask_still_plays_general_questions(games, monkeypatch) -> None:
    monkeypatch.setattr(sessions_mod, "gather", lambda ctx, rooms_allowed: Facts())
    for mix in ("both", "general"):
        session = games.open(_screen(games), "trivia", {"mix": mix, "ages": "kids", "count": 5})
        games.join(session, ALEX)
        games.start(session)
        assert [q["kind"] for q in session.state["questions"]] == ["general"] * 5
        games.end(session)


def test_trivia_asks_only_about_rooms_every_player_reaches(games, monkeypatch) -> None:
    seen = {}

    def gather(ctx, rooms_allowed):
        seen["rooms"] = rooms_allowed
        return FACTS

    monkeypatch.setattr(sessions_mod, "gather", gather)
    games._ctx.permissions.people["kid_robin"] = [  # noqa: SLF001
        _Policy(profile="kid", rooms=frozenset({"kitchen", "den"}))]
    games._ctx.permissions.screens["panel:kitchen"] = [  # noqa: SLF001
        _Policy(profile="kid", rooms=frozenset({"kitchen", "hall"}))]
    session = games.open(_screen(games), "trivia", None)
    games.join(session, ROBIN)
    games.join(session, ALEX)
    games.start(session)
    assert seen["rooms"] == {"kitchen"}


def test_a_kid_plays_at_the_level_a_grown_up_set(games) -> None:
    session = games.open(_screen(games), "quiz", {"level": 1})
    kid, _ = games.join(session, ROBIN)
    guest, _ = games.join(session, Who(), "Sam")
    games.start(session)
    assert session.state["players"][kid.id]["level"] == 3
    assert session.state["players"][guest.id]["level"] == 1


def test_only_a_household_phone_may_start(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    guest, _ = games.join(session, Who(), "Sam")
    member, _ = games.join(session, ALEX)
    assert not games.may_start(session, guest)
    assert games.may_start(session, member) and games.may_start(session, None)


def test_a_finished_quiz_pays_only_the_household_kids(games, monkeypatch) -> None:
    asked = {}

    def pay(ctx, session_id, kids, results):
        asked.update(kids=kids, results=results)
        return {pid: {"points": 1, "minutes": 0} for pid in kids}

    monkeypatch.setattr("homeframe.games.payouts.pay", pay)
    session = games.open(_screen(games), "quiz", {"count": 5})
    kid, _ = games.join(session, ROBIN)
    games.join(session, Who(), "Sam")
    games.join(session, ALEX)
    games.start(session)
    for player in list(session.players.values()):
        for _ in range(5):
            me = session.state["players"][player.id]
            games.move(session, player, {"choice": me["q"]["answer"], "n": me["n"]})
    assert session.phase == "results"
    assert asked["kids"] == {kid.id: "kid_robin"}
    assert session.paid == {kid.id: {"points": 1, "minutes": 0}}
    view = games.player_view(session, kid)
    assert view["session"]["paid"] == {"points": 1, "minutes": 0}


def test_the_shared_view_has_faces_and_the_phones_do_not(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    kid, _ = games.join(session, ROBIN)
    guest, _ = games.join(session, Who(), "Sam")
    shared = games.shared_view(session)["session"]
    assert shared["join"] == session.secret and shared["code"] == session.code
    faces = {p["id"]: p.get("photo") for p in shared["players"]}
    assert faces[kid.id].endswith(f"?k={session.face_key}") and faces[guest.id] is None
    mine = games.player_view(session, guest)
    assert "photo" not in str(mine) and "join" not in mine["session"]
    assert session.secret not in str(mine) and session.face_key not in str(mine)


def test_a_game_takes_eight_players_at_most(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    for i in range(8):
        games.join(session, Who(), f"P{i}")
    with pytest.raises(GameError, match="full"):
        games.join(session, Who(), "Late")


def test_opening_another_game_ends_the_last_and_its_tokens(games) -> None:
    passed = _screen(games)
    first = games.open(passed, "quiz", None)
    _, token = games.join(first, Who(), "Sam")
    second = games.open(passed, "quiz", None)
    assert games.player(token) is None and first.id not in games.sessions
    assert games.hosted("panel:kitchen") is second


def test_a_tv_ticket_works_once_and_not_for_long(games, clock) -> None:
    ticket = games.ticket("tv:living")
    assert games.redeem(ticket) == "tv:living"
    assert games.redeem(ticket) is None
    late = games.ticket("tv:living")
    clock.now += sessions_mod.TICKET_S + 1
    assert games.redeem(late) is None


def test_passes_and_idle_games_run_out(games, clock) -> None:
    token = games.screen_pass("panel:kitchen")
    session = games.open(games.screen(token), "quiz", None)
    _, player_token = games.join(session, Who(), "Sam")
    clock.now += sessions_mod.IDLE_S + 1
    games.find(code=session.code)  # any look sweeps
    assert session.id not in games.sessions and games.player(player_token) is None
    clock.now += sessions_mod.PASS_S
    assert games.screen(token) is None


def test_an_ended_game_takes_nobody(games) -> None:
    session = games.open(_screen(games), "quiz", None)
    games.end(session)
    assert games.find(secret=session.secret) is None
    with pytest.raises(GameError):
        games.open(_screen(games), "nope", None)
    with pytest.raises(GameError, match="bad_options"):
        games.open(_screen(games), "quiz", {"count": 3})
