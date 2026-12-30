"""Draw it, guess it: one player draws on their phone, everyone else guesses.

Each turn one player (the drawer) picks one of three words on their phone and
draws it there, with a few colors, an eraser and undo. The drawing shows on
the shared screen as it is drawn; the others guess on their phones, typing
the word (or, for young players, picking it from six). A right guess scores
more the sooner it comes, and the drawer scores for each player who got it.
Wrong guesses are said only on the phone that typed them: nobody's typing
ever reaches the shared screen.

A drawing travels as lines, never pictures: each line is a color, a width
and its points on a 4096 by 3072 grid (4:3), two characters a coordinate
(`ALPHABET`, 64 symbols: 4096 steps). A phone sends a line in pieces as it is
drawn (`CHUNK_MOST` points a move); the rules hold each line, the drawing and
the pace of moves to their limits (`LINE_MOST`, `DRAWING_MOST`, `LINES_MOST`,
`DRAW_RATE`, `GUESS_RATE`) and drop anything that is not exactly that shape.
"""

from __future__ import annotations

import random
import unicodedata
from typing import Any

from homeframe.games import sketch_words
from homeframe.games.contract import Game, Manifest, Seat, Table

#: The 64 symbols of a coordinate: two make one, 0..4095.
ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
_SYMBOLS = frozenset(ALPHABET)
#: 0 is the paper (the eraser), 1..7 the inks; three pen widths.
COLOURS = 8
WIDTHS = 3
#: Points in one move, in one line, in the whole drawing; lines in a drawing.
CHUNK_MOST = 64
LINE_MOST = 1500
DRAWING_MOST = 6000
LINES_MOST = 400
#: Moves a second (and the most at once) from the drawer, and guesses from a guesser.
DRAW_RATE, DRAW_BURST = 20.0, 40.0
GUESS_RATE, GUESS_BURST = 1.0, 4.0
GUESS_MOST = 40
#: Seconds to pick a word, then the answer stays up this long.
CHOOSE_S = 12.0
REVEAL_S = 6.0
#: Words offered to the drawer, and the choices a picking guesser gets.
OFFERED = 3
PICKS = 6
#: A right guess: `BASE` and up to `SPEED` more the sooner it comes; the drawer
#: gets `DRAWER_EACH` for each player who got it.
BASE, SPEED, DRAWER_EACH = 200, 300, 100

_ARTICLES = {
    "en": ("a ", "an ", "the "),
    "de": ("der ", "die ", "das ", "ein ", "eine "),
    "ar": (),
}
_ARABIC = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ة": "ه", "ى": "ي", "ـ": None})


def normal(text: str, language: str) -> str:
    """A guess or a word as it is compared: no case, no accents or Arabic
    vowel marks, no article in front, no spaces, hyphens or punctuation, and
    the letters that are often typed for each other made one (ß and ss; the
    forms of alef, ta marbuta and ha, alef maqsura and ya)."""
    text = unicodedata.normalize("NFKC", str(text or "")).casefold().strip()
    for article in _ARTICLES.get(language, ()):
        if text.startswith(article):
            text = text[len(article):]
            break
    text = text.replace("ß", "ss").translate(_ARABIC)
    text = "".join(ch for ch in unicodedata.normalize("NFKD", text)
                   if unicodedata.category(ch) != "Mn")
    if language == "ar" and text.startswith("ال") and len(text) > 4:
        text = text[2:]
    return "".join(ch for ch in text if ch.isalnum())


def close(guess: str, word: str) -> bool:
    """One letter off (one changed, added or left out), for a word of five
    letters or more: the guesser is told they are close."""
    if len(word) < 5 or guess == word or abs(len(guess) - len(word)) > 1:
        return False
    if len(guess) == len(word):
        return sum(a != b for a, b in zip(guess, word, strict=True)) == 1
    short, long_ = sorted((guess, word), key=len)
    for i in range(len(long_)):
        if long_[:i] + long_[i + 1:] == short:
            return True
    return False


def valid_line(move: Any) -> dict[str, Any] | None:
    """A piece of a line as a phone sent it, or None for anything else:
    `{"c": ink, "w": width, "p": points, "new": bool}`."""
    if not isinstance(move, dict):
        return None
    c, w, p, new = move.get("c"), move.get("w"), move.get("p"), move.get("new", False)
    for value, most in ((c, COLOURS), (w, WIDTHS)):
        if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value < most:
            return None
    if not isinstance(p, str) or not isinstance(new, bool):
        return None
    if not p or len(p) % 4 or len(p) > CHUNK_MOST * 4 or not set(p) <= _SYMBOLS:
        return None
    return {"c": c, "w": w, "p": p, "new": new}


def _allowed(state: dict[str, Any], player: str, now: float, rate: float, burst: float) -> bool:
    """A token bucket per player: `rate` a second, `burst` at once."""
    tokens, at = state["bucket"].get(player, (burst, now))
    tokens = min(burst, tokens + max(0.0, now - at) * rate)
    if tokens < 1.0:
        state["bucket"][player] = (tokens, now)
        return False
    state["bucket"][player] = (tokens - 1.0, now)
    return True


class Sketch(Game):
    manifest = Manifest(
        id="sketch", min_players=2, guests=True,
        options={"words": ("family", "kids"), "answers": ("type", "pick"),
                 "seconds": (80, 60, 100), "rounds": (1, 2, 3)},
    )

    # --- the rules ------------------------------------------------------------

    def start(self, table: Table, now: float) -> dict[str, Any]:
        language = sketch_words.language_of(table.language)
        players = [seat.id for seat in table.players]
        order = list(players)
        table.rng.shuffle(order)
        state: dict[str, Any] = {
            "language": language,
            "words": list(sketch_words.words(language, table.options["words"])),
            "answers": table.options["answers"], "seconds": float(table.options["seconds"]),
            "queue": order * table.options["rounds"], "rounds_left": table.options["rounds"],
            "turn": 0, "turns": len(order) * table.options["rounds"],
            "scores": dict.fromkeys(players, 0), "seed": table.rng.randrange(1 << 30), "used": [],
            "phase": "choose", "drawer": None, "until": now, "offer": [], "word": None,
            "picks": [], "lines": [], "points": 0, "right": {}, "tried": {}, "drawer_gained": 0,
            "hint": [], "hinted": False, "started": now, "bucket": {},
        }
        self._turn(state, now)
        return state

    def join(self, state: dict[str, Any], seat: Seat, now: float) -> None:
        if seat.id in state["scores"]:
            return
        state["scores"][seat.id] = 0
        # Their turn to draw comes at the end of the rounds still to play.
        state["queue"].append(seat.id)
        state["turns"] += 1

    def _rng(self, state: dict[str, Any]) -> random.Random:
        return random.Random(f"{state['seed']}:{state['turn']}")  # noqa: S311

    def _turn(self, state: dict[str, Any], now: float) -> None:
        while state["queue"] and state["queue"][0] not in state["scores"]:
            state["queue"].pop(0)
        if not state["queue"]:
            state["phase"] = "over"
            return
        state["drawer"] = state["queue"].pop(0)
        state["turn"] += 1
        rng = self._rng(state)
        fresh = [w for w in state["words"] if w not in state["used"]] or list(state["words"])
        state["offer"] = rng.sample(fresh, min(OFFERED, len(fresh)))
        state.update(phase="choose", until=now + CHOOSE_S, word=None, picks=[], lines=[],
                     points=0, right={}, tried={}, drawer_gained=0, hint=[], hinted=False)

    def _draw(self, state: dict[str, Any], word: str, now: float) -> None:
        state["word"] = word
        state["used"].append(word)
        rng = self._rng(state)
        if state["answers"] == "pick":
            others = [w for w in state["words"] if w != word]
            picks = [word, *rng.sample(others, min(PICKS - 1, len(others)))]
            rng.shuffle(picks)
            state["picks"] = picks
        state.update(phase="draw", started=now, until=now + state["seconds"])

    def _guessers(self, state: dict[str, Any]) -> list[str]:
        return [p for p in state["scores"] if p != state["drawer"]]

    def _reveal(self, state: dict[str, Any], now: float) -> None:
        state["phase"] = "reveal"
        state["until"] = now + REVEAL_S

    def _right(self, state: dict[str, Any], player: str, now: float) -> None:
        left = max(0.0, state["until"] - now) / state["seconds"]
        gained = BASE + int(SPEED * left)
        state["right"][player] = gained
        state["scores"][player] = state["scores"].get(player, 0) + gained
        state["drawer_gained"] += DRAWER_EACH
        if state["drawer"] in state["scores"]:
            state["scores"][state["drawer"]] += DRAWER_EACH

    def _maybe_done(self, state: dict[str, Any], now: float) -> None:
        guessers = self._guessers(state)
        if guessers and all(p in state["right"] or state["tried"].get(p) == "out"
                            for p in guessers):
            self._reveal(state, now)

    def play(self, state: dict[str, Any], player: str, move: dict[str, Any],
             now: float) -> bool:
        if player not in state["scores"]:
            return False
        if player == state["drawer"]:
            return self._drawer(state, player, move, now)
        if state["phase"] != "draw" or player in state["right"]:
            return False
        if state["answers"] == "pick":
            pick = move.get("pick")
            if (not isinstance(pick, int) or isinstance(pick, bool)
                    or not 0 <= pick < len(state["picks"])
                    or state["tried"].get(player) == "out"):
                return False
            if state["picks"][pick] == state["word"]:
                self._right(state, player, now)
            else:
                state["tried"][player] = "out"
            self._maybe_done(state, now)
            return True
        guess = move.get("guess")
        if not isinstance(guess, str) or not guess.strip() or len(guess) > GUESS_MOST:
            return False
        if not _allowed(state, player, now, GUESS_RATE, GUESS_BURST):
            state["tried"][player] = "slow"
            return True
        said, word = normal(guess, state["language"]), normal(state["word"], state["language"])
        if said and said == word:
            self._right(state, player, now)
            self._maybe_done(state, now)
        else:
            state["tried"][player] = "close" if close(said, word) else "no"
        return True

    def _drawer(self, state: dict[str, Any], player: str, move: dict[str, Any], now: float) -> bool:
        if state["phase"] == "choose":
            pick = move.get("word")
            if (not isinstance(pick, int) or isinstance(pick, bool)
                    or not 0 <= pick < len(state["offer"])):
                return False
            self._draw(state, state["offer"][pick], now)
            return True
        if state["phase"] != "draw" or not _allowed(state, player, now, DRAW_RATE, DRAW_BURST):
            return False
        if move.get("undo") is True:
            if not state["lines"]:
                return False
            gone = state["lines"].pop()
            state["points"] -= len(gone["p"]) // 4
            return True
        if move.get("clear") is True:
            if not state["lines"]:
                return False
            state["lines"], state["points"] = [], 0
            return True
        line = valid_line(move.get("line"))
        if line is None:
            return False
        count = len(line["p"]) // 4
        if state["points"] + count > DRAWING_MOST:
            return False
        last = state["lines"][-1] if state["lines"] else None
        if (not line["new"] and last is not None
                and (last["c"], last["w"]) == (line["c"], line["w"])
                and len(last["p"]) // 4 + count <= LINE_MOST):
            last["p"] += line["p"]
        elif len(state["lines"]) >= LINES_MOST:
            return False
        else:
            state["lines"].append({"c": line["c"], "w": line["w"], "p": line["p"]})
        state["points"] += count
        return True

    def tick(self, state: dict[str, Any], now: float) -> bool:
        if state["phase"] == "choose" and now >= state["until"]:
            self._draw(state, state["offer"][0], now)
            return True
        if state["phase"] == "draw":
            if now >= state["until"]:
                self._reveal(state, now)
                return True
            if not state["hinted"] and now >= state["started"] + state["seconds"] / 2:
                # Halfway: the first letter, for everyone still guessing.
                state["hinted"] = True
                state["hint"] = [0]
                return True
        if state["phase"] == "reveal" and now >= state["until"]:
            self._turn(state, now)
            return True
        return False

    def advance(self, state: dict[str, Any], now: float) -> bool:
        if state["phase"] == "choose":
            self._draw(state, state["offer"][0], now)
        elif state["phase"] == "draw":
            self._reveal(state, now)
        elif state["phase"] == "reveal":
            self._turn(state, now)
        else:
            return False
        return True

    def deadline(self, state: dict[str, Any]) -> float | None:
        if state["phase"] == "draw" and not state["hinted"]:
            return min(state["until"], state["started"] + state["seconds"] / 2)
        return state["until"] if state["phase"] in ("choose", "draw", "reveal") else None

    def over(self, state: dict[str, Any]) -> bool:
        return state["phase"] == "over"

    def scores(self, state: dict[str, Any]) -> dict[str, int]:
        return dict(state["scores"])

    # --- the views ---------------------------------------------------------------

    def _pattern(self, state: dict[str, Any]) -> list[str]:
        """The word as blanks: each letter "_" unless it was given away, a
        space or a hyphen as it is. The whole word once it is revealed."""
        word = state["word"] or ""
        shown = state["phase"] in ("reveal", "over")
        return [ch if shown or not ch.isalpha() or i in state["hint"] else "_"
                for i, ch in enumerate(word)]

    def _common(self, state: dict[str, Any], now: float) -> dict[str, Any]:
        return {"phase": state["phase"], "drawer": state["drawer"], "n": state["turn"],
                "of": state["turns"], "left": max(0, round(state["until"] - now)),
                "answers": state["answers"],
                "word": state["word"] if state["phase"] == "reveal" else None}

    def shared(self, state: dict[str, Any], now: float) -> dict[str, Any]:
        return {**self._common(state, now),
                "lines": [[ln["c"], ln["w"], ln["p"]] for ln in state["lines"]],
                "pattern": self._pattern(state) if state["phase"] in ("draw", "reveal") else [],
                "right": dict(state["right"]), "drawer_gained": state["drawer_gained"]}

    def private(self, state: dict[str, Any], player: str, now: float) -> dict[str, Any]:
        if player not in state["scores"]:
            return {}
        out = {**self._common(state, now), "score": state["scores"][player]}
        if player == state["drawer"]:
            out["role"] = "draw"
            out["guessed"] = len(state["right"])
            out["guessers"] = len(self._guessers(state))
            if state["phase"] == "choose":
                out["offer"] = list(state["offer"])
            elif state["phase"] == "draw":
                out["word"] = state["word"]
                # For a phone that reloaded mid-drawing: the lines so far.
                out["lines"] = [[ln["c"], ln["w"], ln["p"]] for ln in state["lines"]]
            return out
        out["role"] = "guess"
        out["pattern"] = self._pattern(state) if state["phase"] in ("draw", "reveal") else []
        out["mine"] = state["right"].get(player)
        out["tried"] = state["tried"].get(player)
        if state["phase"] == "draw" and state["answers"] == "pick":
            out["picks"] = list(state["picks"])
        return out
