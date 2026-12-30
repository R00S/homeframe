"""Games (#355), the second part: Draw it, guess it (sketch.py: the turns,
lines as compact vectors held to their limits and their pace, guesses typed
or picked, the scores) and Photo flashback (photos.py: questions from the
hosting screen's dated photos, the picture for the shared screen only, not
offered without enough photos). A made-up household; no house is read here."""

from __future__ import annotations

import random

import pytest

from homeframe.games import photos as photos_mod
from homeframe.games import sketch_words
from homeframe.games.contract import Seat, Table
from homeframe.games.photos import Photo, PhotoTrivia, photo_questions
from homeframe.games.sessions import GameError, Games, Who
from homeframe.games.sketch import (
    ALPHABET,
    BASE,
    CHOOSE_S,
    CHUNK_MOST,
    DRAW_BURST,
    DRAWER_EACH,
    DRAWING_MOST,
    LINES_MOST,
    REVEAL_S,
    SPEED,
    Sketch,
    close,
    normal,
    valid_line,
)
from tests.unit.test_games import ALEX, _Clock, _Ctx, _screen


def _points(*xy: tuple[int, int]) -> str:
    return "".join(ALPHABET[v // 64] + ALPHABET[v % 64] for x, y in xy for v in (x, y))


def _sketch(players=("a", "b", "c"), **options):
    game = Sketch()
    table = Table(players=[Seat(p) for p in players], options=game.options(options),
                  language="en-US", rng=random.Random(5))
    return game, game.start(table, 0.0)


def _pick_word(game, state, now=1.0):
    assert game.play(state, state["drawer"], {"word": 0}, now)
    return state["word"]


def _guessers(state):
    return [p for p in state["scores"] if p != state["drawer"]]


# --- words and guesses --------------------------------------------------------------


@pytest.mark.parametrize("language", sketch_words.LANGUAGES)
def test_every_language_has_kids_words_and_more_for_the_family(language: str) -> None:
    kids = sketch_words.words(language, "kids")
    family = sketch_words.words(language, "family")
    assert len(kids) >= 50 and len(family) > len(kids)
    assert set(kids) <= set(family)
    assert len(set(family)) == len(family), "a word twice"
    # Each word is guessable: something left after it is made plain.
    assert all(normal(w, language) for w in family)


def test_the_house_language_picks_the_list_and_english_stands_in() -> None:
    assert sketch_words.language_of("de-AT") == "de"
    assert sketch_words.language_of("ar") == "ar"
    assert sketch_words.language_of("en-GB") == "en"
    assert sketch_words.language_of("ja") == "en"


def test_a_guess_is_compared_without_case_accents_articles_or_spaces() -> None:
    assert normal("  The Ice-Cream! ", "en") == normal("ice cream", "en") == "icecream"
    assert normal("die Schildkröte", "de") == normal("schildkrote", "de")
    assert normal("Fußball", "de") == normal("fussball", "de")
    # Arabic: the forms of alef, ta marbuta, the vowel marks and "al-" are one.
    assert normal("الأسد", "ar") == normal("اسد", "ar")
    assert normal("سَمَكَة", "ar") == normal("سمكه", "ar")
    assert close("elefant", "elephant") is False
    assert close("girafe", "giraffe") and close("giraffes", "giraffe")
    assert close("guraffe", "giraffe")
    assert not close("cat", "car"), "a short word is never close"


# --- the turns ----------------------------------------------------------------------


def test_each_player_draws_once_a_round_and_picks_one_of_three_words() -> None:
    game, state = _sketch(rounds=2)
    assert state["phase"] == "choose" and state["turns"] == 6
    drawer = state["drawer"]
    mine = game.private(state, drawer, 0.0)
    assert mine["role"] == "draw" and len(mine["offer"]) == 3
    # The others don't see the words on offer, nor does the screen.
    other = _guessers(state)[0]
    assert "offer" not in game.private(state, other, 0.0)
    assert "offer" not in game.shared(state, 0.0) and game.shared(state, 0.0)["word"] is None
    # Only the drawer picks, and only a word on offer.
    assert not game.play(state, other, {"word": 0}, 1.0)
    assert not game.play(state, drawer, {"word": 3}, 1.0)
    assert not game.play(state, drawer, {"word": True}, 1.0)
    word = _pick_word(game, state)
    assert word == mine["offer"][0] and state["phase"] == "draw"
    seen = []
    while not game.over(state):
        seen.append(state["drawer"])
        game.advance(state, 2.0)
        if state["phase"] == "draw":
            game.advance(state, 2.0)
        if state["phase"] == "reveal":
            game.advance(state, 2.0)
    assert sorted(seen) == ["a", "a", "b", "b", "c", "c"]
    # No word came up twice.
    assert len(set(state["used"])) == len(state["used"])


def test_the_clock_picks_a_word_gives_a_letter_halfway_and_reveals() -> None:
    game, state = _sketch(seconds=60)
    assert game.deadline(state) == CHOOSE_S
    assert game.tick(state, CHOOSE_S) and state["phase"] == "draw"
    word = state["word"]
    guesser = _guessers(state)[0]
    pattern = game.private(state, guesser, CHOOSE_S)["pattern"]
    assert len(pattern) == len(word) and pattern[0] == "_"
    assert game.deadline(state) == CHOOSE_S + 30
    assert game.tick(state, CHOOSE_S + 30)
    assert game.shared(state, CHOOSE_S + 30)["pattern"][0] == word[0]
    assert game.tick(state, CHOOSE_S + 60) and state["phase"] == "reveal"
    assert game.shared(state, CHOOSE_S + 60)["word"] == word
    assert game.tick(state, CHOOSE_S + 60 + REVEAL_S) and state["phase"] == "choose"


def test_a_right_guess_scores_more_sooner_and_the_drawer_for_each() -> None:
    game, state = _sketch(seconds=80)
    word = _pick_word(game, state, now=0.0)
    fast, slow = _guessers(state)
    assert game.play(state, fast, {"guess": f"the {word.upper()}"}, 8.0)
    assert state["right"][fast] == BASE + int(SPEED * 72 / 80)
    # Already right: another guess changes nothing; the drawer can't guess.
    assert not game.play(state, fast, {"guess": word}, 9.0)
    assert not game.play(state, state["drawer"], {"guess": word}, 9.0)
    assert state["phase"] == "draw"
    assert game.play(state, slow, {"guess": word}, 60.0)
    assert state["right"][slow] < state["right"][fast]
    # Everyone got it: the answer is up at once.
    assert state["phase"] == "reveal"
    assert state["scores"][state["drawer"]] == 2 * DRAWER_EACH


def test_a_wrong_guess_is_said_only_on_that_phone() -> None:
    game, state = _sketch()
    state["offer"] = ["giraffe", "cat", "dog"]
    _pick_word(game, state)
    guesser, other = _guessers(state)
    assert game.play(state, guesser, {"guess": "girafe"}, 2.0)
    assert game.private(state, guesser, 2.0)["tried"] == "close"
    assert game.play(state, guesser, {"guess": "zebra rude words"}, 3.0)
    assert game.private(state, guesser, 3.0)["tried"] == "no"
    assert game.private(state, other, 3.0)["tried"] is None
    shared = repr(game.shared(state, 3.0))
    assert "zebra" not in shared and "girafe" not in shared
    for bad in ({"guess": ""}, {"guess": 5}, {"guess": "x" * 41}, {}):
        assert not game.play(state, other, bad, 4.0)


def test_guesses_are_held_to_their_pace() -> None:
    game, state = _sketch()
    _pick_word(game, state)
    guesser = _guessers(state)[0]
    for _ in range(4):
        game.play(state, guesser, {"guess": "nope"}, 2.0)
    assert game.play(state, guesser, {"guess": state["word"]}, 2.0)
    assert state["tried"][guesser] == "slow" and guesser not in state["right"]
    assert game.play(state, guesser, {"guess": state["word"]}, 3.5)
    assert guesser in state["right"]


def test_picking_young_players_get_six_words_and_one_try() -> None:
    game, state = _sketch(answers="pick")
    word = _pick_word(game, state)
    guesser, other = _guessers(state)
    picks = game.private(state, guesser, 2.0)["picks"]
    assert len(picks) == 6 and picks.count(word) == 1
    assert "picks" not in game.shared(state, 2.0)
    wrong = next(i for i, w in enumerate(picks) if w != word)
    assert game.play(state, guesser, {"pick": wrong}, 2.0)
    assert game.private(state, guesser, 2.0)["tried"] == "out"
    assert not game.play(state, guesser, {"pick": picks.index(word)}, 3.0)
    assert not game.play(state, other, {"guess": word}, 3.0), "a typed guess in pick mode"
    assert game.play(state, other, {"pick": picks.index(word)}, 3.0)
    assert state["phase"] == "reveal"


def test_someone_who_joins_late_guesses_now_and_draws_later() -> None:
    game, state = _sketch(players=("a", "b"))
    _pick_word(game, state)
    game.join(state, Seat("z"), 2.0)
    assert state["scores"]["z"] == 0 and state["queue"][-1] == "z" and state["turns"] == 3
    assert game.play(state, "z", {"guess": state["word"]}, 3.0)


# --- the drawing ----------------------------------------------------------------------


def test_a_line_is_compact_points_and_anything_else_is_dropped() -> None:
    good = {"c": 1, "w": 2, "p": _points((0, 0), (4095, 3071)), "new": True}
    assert valid_line(good) == good
    for bad in ({**good, "c": 8}, {**good, "c": True}, {**good, "w": 3}, {**good, "p": ""},
                {**good, "p": "AAA"}, {**good, "p": "AA!A"}, {**good, "new": "yes"},
                {**good, "p": "A" * (CHUNK_MOST * 4 + 4)}, "line", None):
        assert valid_line(bad) is None, bad


def test_the_drawer_draws_undoes_and_clears_and_the_screen_sees_it() -> None:
    game, state = _sketch()
    _pick_word(game, state)
    drawer = state["drawer"]
    one = _points((10, 10), (20, 20))
    assert game.play(state, drawer, {"line": {"c": 1, "w": 0, "p": one, "new": True}}, 2.0)
    # The same line goes on: its points are added to it.
    more = {"c": 1, "w": 0, "p": _points((30, 30)), "new": False}
    assert game.play(state, drawer, {"line": more}, 2.0)
    assert game.play(state, drawer, {"line": {"c": 0, "w": 2, "p": one, "new": True}}, 2.0)
    assert game.shared(state, 2.0)["lines"] == [[1, 0, one + _points((30, 30))], [0, 2, one]]
    assert state["points"] == 5
    # A guesser can't draw; the guessers' phones get no lines.
    guesser = _guessers(state)[0]
    assert not game.play(state, guesser, {"line": {"c": 1, "w": 0, "p": one, "new": True}}, 2.0)
    assert "lines" not in game.private(state, guesser, 2.0)
    # The drawer's own phone gets them back (after a reload).
    assert len(game.private(state, drawer, 2.0)["lines"]) == 2
    assert game.play(state, drawer, {"undo": True}, 2.0) and len(state["lines"]) == 1
    assert state["points"] == 3
    assert game.play(state, drawer, {"clear": True}, 2.0) and state["lines"] == []
    assert not game.play(state, drawer, {"undo": True}, 2.0)


def test_a_drawing_is_held_to_its_size_and_pace() -> None:
    game, state = _sketch()
    _pick_word(game, state, now=0.0)
    drawer = state["drawer"]
    chunk = _points(*[(i, i) for i in range(CHUNK_MOST)])
    sent = sum(game.play(state, drawer, {"line": {"c": 2, "w": 1, "p": chunk, "new": True}}, 1.0)
               for _ in range(100))
    # A burst at once, then nothing more until the pace allows it.
    assert sent == int(DRAW_BURST)
    t = 2.0
    while state["points"] + CHUNK_MOST <= DRAWING_MOST:
        assert game.play(state, drawer, {"line": {"c": 2, "w": 1, "p": chunk, "new": True}}, t)
        t += 1.0
    assert not game.play(state, drawer, {"line": {"c": 2, "w": 1, "p": chunk, "new": True}}, t + 9)
    assert state["points"] <= DRAWING_MOST and len(state["lines"]) <= LINES_MOST


def test_many_dots_stop_at_the_most_lines() -> None:
    game, state = _sketch()
    _pick_word(game, state, now=0.0)
    drawer = state["drawer"]
    dot = _points((5, 5))
    for i in range(LINES_MOST + 10):
        game.play(state, drawer, {"line": {"c": 1, "w": 0, "p": dot, "new": True}}, 10.0 + i)
    assert len(state["lines"]) == LINES_MOST


# --- Photo flashback ------------------------------------------------------------------


FACTS = [{"year": 2019, "place": "Portland, Oregon"}, {"year": 2021, "place": "Lisbon, Portugal"},
         {"year": 2015, "place": ""}, {"year": 2023, "place": "Kyoto, Japan"},
         {"year": 2010, "place": "Cairo, Egypt"}]


def test_photo_questions_ask_the_year_and_the_place_and_are_right() -> None:
    made = photo_questions(FACTS, 8, "both", random.Random(2), this_year=2026)
    assert {q["kind"] for q in made} == {"year", "place"}
    assert len({q["photo"] for q in made}) == len(made), "a photo once"
    for q in made:
        fact = FACTS[q["photo"]]
        right = fact["year"] if q["kind"] == "year" else fact["place"]
        assert q["options"][q["answer"]] == right
        assert len(set(q["options"])) == 4
        if q["kind"] == "year":
            assert max(q["options"]) <= 2026
            assert all(abs(y - right) <= 6 for y in q["options"])


def test_no_place_question_without_four_places_and_none_without_a_place() -> None:
    few = [{"year": 2019, "place": "Portland, Oregon"}, {"year": 2020, "place": "Lisbon, Portugal"},
           {"year": 2018, "place": ""}]
    assert photo_questions(few, 5, "place", random.Random(1)) == []
    made = photo_questions(few, 5, "both", random.Random(1), this_year=2026)
    assert made and all(q["kind"] == "year" for q in made)
    places = photo_questions(FACTS, 8, "place", random.Random(1))
    assert len(places) == 4 and all(FACTS[q["photo"]]["place"] for q in places)


def test_the_screen_gets_which_photo_and_the_phones_do_not() -> None:
    game = PhotoTrivia()
    table = Table(players=[Seat("a"), Seat("b")], options=game.options({"count": 5}),
                  facts=FACTS, rng=random.Random(4))
    state = game.start(table, 0.0)
    shared = game.shared(state, 0.0)
    assert isinstance(shared["q"]["photo"], int)
    assert "photo" not in game.private(state, "a", 0.0)["q"]
    assert game.play(state, "a", {"choice": 0, "n": 1}, 1.0)


# --- in a session -----------------------------------------------------------------------

POOL = [Photo(f"i/asset-{i}", year, place) for i, (year, place) in enumerate(
    [(2019, "Portland, Oregon"), (2021, "Lisbon, Portugal"), (2015, ""), (2023, "Kyoto, Japan"),
     (2010, "Cairo, Egypt")])]


@pytest.fixture
def games(clock, monkeypatch) -> Games:
    from homeframe.games import sessions as sessions_mod
    from homeframe.games.model import GameSettings

    monkeypatch.setattr(sessions_mod, "gather", lambda ctx, rooms_allowed: None)
    monkeypatch.setattr("homeframe.games.store.settings", lambda ctx: GameSettings())
    return Games(_Ctx(), clock=clock)


@pytest.fixture
def clock() -> _Clock:
    return _Clock()


def test_photos_are_offered_only_where_the_screen_has_enough(games, monkeypatch) -> None:
    import asyncio

    found: dict[str, list[Photo]] = {"panel:kitchen": POOL, "panel:hall": POOL[:2]}

    async def find(ctx, host, rng=None):
        return found.get(host, [])

    monkeypatch.setattr(photos_mod, "find", find)
    kitchen, hall = _screen(games), _screen(games, "panel:hall")
    asyncio.run(games.warm(kitchen))
    asyncio.run(games.warm(hall))
    offered = {g["id"]: (g["offered"], g.get("why")) for g in games.catalog(hall)}
    assert offered["photos"] == (False, "no_photos") and offered["sketch"] == (True, None)
    with pytest.raises(GameError, match="no_photos"):
        games.open(hall, "photos", None)
    assert {g["id"]: g["offered"] for g in games.catalog(kitchen)}["photos"] is True
    session = games.open(kitchen, "photos", {"count": 5})
    games.join(session, Who(), "Sam")
    asyncio.run(games.prepare(session))
    games.start(session)
    assert session.photo_refs == [p.ref for p in POOL]
    screen = games.shared_view(session)
    template = screen["session"]["photos"]
    assert template == f"/api/games/photos/{session.id}/{{n}}?k={session.face_key}"
    assert isinstance(screen["view"]["q"]["photo"], int)
    # A guest's phone: the question and its answers, no photo, no address of one, no ref.
    [player] = session.players.values()
    phone = repr(games.player_view(session, player))
    assert "'photo'" not in phone and "/api/games/photos/" not in phone
    assert "asset-" not in phone and session.face_key not in phone
    assert "asset-" not in repr(screen)


def test_a_place_only_game_without_places_says_so(games, monkeypatch) -> None:
    import asyncio

    async def find(ctx, host, rng=None):
        return [Photo(f"i/{i}", 2000 + i) for i in range(5)]

    monkeypatch.setattr(photos_mod, "find", find)
    passed = _screen(games)
    asyncio.run(games.warm(passed))
    session = games.open(passed, "photos", {"ask": "place"})
    games.join(session, ALEX)
    with pytest.raises(GameError, match="no_places"):
        games.start(session)


def test_draw_it_needs_two_players(games) -> None:
    session = games.open(_screen(games), "sketch", None)
    with pytest.raises(GameError, match="no_players"):
        games.start(session)
    games.join(session, ALEX)
    with pytest.raises(GameError, match="too_few"):
        games.start(session)
    games.join(session, Who(), "Sam")
    games.start(session)
    assert session.phase == "playing" and session.state["drawer"] in session.players


def test_a_screens_photos_are_looked_up_again_only_after_a_while(clock) -> None:
    pools = photos_mod.Pools(clock)
    pools.keep("panel:kitchen", POOL)
    assert pools.known("panel:kitchen") == POOL
    clock.now += photos_mod.POOL_S + 1
    assert pools.known("panel:kitchen") is None
