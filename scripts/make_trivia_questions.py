#!/usr/bin/env python3
"""Make Household trivia's general-knowledge questions (games/general_trivia.json).

    python3 scripts/make_trivia_questions.py fetch RAW.json
    python3 scripts/make_trivia_questions.py build RAW.json [OUT] [--skip-words FILE]

The questions come from the Open Trivia Database (https://opentdb.com), whose
data is under the Creative Commons Attribution-ShareAlike 4.0 International
license (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/). So
the file this writes is under CC BY-SA 4.0 too, not the project license, and
the game credits it on screen (frontend/src/pages/games/trivia.js) and in
THIRD_PARTY_NOTICES.md (licensing/inventory.toml).

`fetch` asks the database's API for its easy and medium multiple-choice
questions in the categories a family can share (no history, film, music,
books, mythology or celebrities: those carry war, horror and grown-up titles),
one request every six seconds as the API asks, and saves them as they came.
`build` keeps what reads well for kids and family: no question or answer with
a word from BLOCKED, none longer than a TV line can take, no "which of these
is NOT" puzzles, no question asked twice in other words; decodes the HTML
entities; corrects the set's few typos (FIXES); puts British spellings into
US English (scripts/us_spelling.py); and sorts it, so the same input makes
the same file. "easy" questions are the kids' level, "medium" the family's.
`--skip-words FILE` also leaves out any question that names a word in FILE
(one a line, # for comments): the repository's private-words check
(scripts/check-private.sh) reads the same kind of list.
Run by hand, never at runtime: the server reads only the file.
"""

from __future__ import annotations

import html
import json
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "backend/homeframe/games/general_trivia.json"
API = "https://opentdb.com"

#: Open Trivia Database category id -> our short name. Video games and
#: computers are left out: most of theirs are grown-up titles or jargon.
CATEGORIES = {
    9: "general", 17: "science", 22: "geography", 27: "animals", 19: "math",
    21: "sports", 25: "art", 28: "vehicles", 32: "cartoons",
}
#: The most kept per category and level, so no one subject fills the game.
CAP = {"easy": 40, "medium": 25}
#: A question or answer with one of these is left out (whole words, any case).
BLOCKED = (
    "kill", "killed", "killer", "killing", "murder", "die", "died", "dies", "death", "dead",
    "deadly", "war", "wars", "warfare", "bomb", "bombs", "nuclear", "gun", "guns", "rifle",
    "weapon", "weapons", "shoot", "shooting", "shot", "blood", "bloody", "suicide", "drug",
    "drugs", "cocaine", "heroin", "marijuana", "cannabis", "alcohol", "alcoholic", "beer",
    "wine", "vodka", "whiskey", "whisky", "rum", "gin", "drunk", "cigarette", "cigarettes",
    "tobacco", "smoking", "sex", "sexual", "sexy", "porn", "nude", "naked", "prostitute",
    "hell", "damn", "devil", "satan", "demon", "horror", "zombie", "zombies", "nazi",
    "nazis", "hitler", "terrorist", "terrorism", "slave", "slavery", "genocide", "torture",
    "poison", "poisonous", "venom", "venomous", "corpse", "grave", "cancer", "disease",
    "virus", "covid", "pandemic", "assassin", "assassinated", "assassination", "execution",
    "executed", "crime", "criminal", "prison", "gambling", "casino", "religion", "god",
    "gods", "jesus", "bible", "quran", "politics", "president", "election", "abortion",
    "gta", "grand theft", "mortal kombat", "call of duty", "doom", "battlefield",
    "counter-strike", "halo", "fallout", "resident evil", "bioshock", "hitman",
    # Grown-up cartoons, and what a child should not be asked about.
    "south park", "family guy", "quagmire", "robot chicken", "futurama", "cosby",
    "rick and morty", "rwby", "bojack", "american dad", "beavis", "dumb", "bite", "riot", "riots",
    "aids", "uranium", "wrestling", "wrestlers", "boxer", "boxing", "ear", "scam", "scams",
    "crash", "disorder", "schizophrenia", "flesh", "carnivorous", "fighter", "ww2", "wwii",
    "bullfighting", "anonymity", "bunny man", "decompression", "tyrannis", "guernica",
    "break up", "fatal", "extinct", "hunt", "hunting", "fear", "phobia",
)
_BLOCKED = re.compile(r"\b(" + "|".join(re.escape(w) for w in BLOCKED) + r")\b", re.I)
#: The set's own slips, put right (CC BY-SA allows changes; the file says it was changed).
FIXES = {"H20": "H2O", "Hexidecimal": "Hexadecimal", "Montreal Canadians": "Montreal Canadiens",
         "Metre": "Meter", "Grey": "Gray", "Los Angelas, CA": "Los Angeles, CA",
         "Leibnitz": "Leibniz", "Asiimov": "Asimov", "estabilishment": "establishment",
         "originiate": "originate", "occuring": "occurring", "tendancy": "tendency",
         "Austrailia": "Australia", "Virgina": "Virginia", "it's closing": "its closing"}
#: Longer than this reads badly on a phone and across a room.
MAX_QUESTION, MAX_ANSWER = 140, 40


def _get(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "homeframe-trivia-builder"})
    with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 - fixed https host
        return json.load(resp)


def fetch(raw: Path) -> None:
    token = _get(f"{API}/api_token.php?command=request")["token"]
    got: list[dict] = []
    for cat in CATEGORIES:
        time.sleep(6)
        counts = _get(f"{API}/api_count.php?category={cat}")["category_question_count"]
        for level in ("easy", "medium"):
            # Multiple choice is most of each count; ask for no more than is there.
            amount = max(1, min(50, int(counts[f"total_{level}_question_count"] * 0.6)))
            time.sleep(6)
            data = _get(f"{API}/api.php?amount={amount}&category={cat}&difficulty={level}"
                        f"&type=multiple&token={token}")
            if data.get("response_code") != 0:
                print(f"category {cat} {level}: response {data.get('response_code')}")
            for q in data.get("results", []):
                q["category_id"] = cat
                got.append(q)
            print(f"category {cat} {level}: {len(data.get('results', []))}")
    raw.write_text(json.dumps(got, ensure_ascii=False, indent=1))


def _keep(question: str, answers: list[str]) -> bool:
    if len(question) > MAX_QUESTION or any(len(a) > MAX_ANSWER for a in answers):
        return False
    if re.search(r"\bnot\b|\bNOT\b|\bfalse\b", question):
        return False
    text = " ".join([question, *answers])
    return not _BLOCKED.search(text)


def _clean(text: str) -> str:
    text = re.sub(r"\s+", " ", html.unescape(text).replace("\u00ad", "")).strip()
    for wrong, right in FIXES.items():
        text = re.sub(rf"\b{re.escape(wrong)}(?!\w)", right, text)
    return text


def _words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 3}


def _same(a: dict, q: str, right: str) -> bool:
    """The same question asked again in other words: the same answer, most words shared."""
    if a["a"].lower() != right.lower():
        return False
    x, y = _words(a["q"]), _words(q)
    return bool(x and y) and len(x & y) / len(x | y) >= 0.4


def _skip_rx(path: Path | None) -> re.Pattern[str] | None:
    if path is None:
        return None
    words = [w.strip() for w in path.read_text(encoding="utf-8").splitlines()
             if w.strip() and not w.strip().startswith("#")]
    if not words:
        return None
    alt = "|".join(re.escape(w) for w in words)
    return re.compile(rf"(?<![A-Za-z0-9])({alt})(?![A-Za-z0-9])", re.I)


def build(raw: Path, out: Path, skip: Path | None = None) -> None:
    skip_rx = _skip_rx(skip)
    picked: dict[tuple[int, str], list[dict]] = {}
    every: list[dict] = []
    for item in json.loads(raw.read_text()):
        if item["category_id"] not in CATEGORIES:
            continue
        q = _clean(item["question"])
        right = _clean(item["correct_answer"])
        wrong = [_clean(w) for w in item["incorrect_answers"]]
        if len(wrong) != 3 or not _keep(q, [right, *wrong]):
            continue
        if skip_rx and skip_rx.search(" ".join([q, right, *wrong])):
            continue
        if len({right.lower(), *(w.lower() for w in wrong)}) != 4:
            continue
        if any(_same(a, q, right) for a in every):
            continue
        key = (item["category_id"], item["difficulty"])
        picked.setdefault(key, []).append({
            "q": q, "a": right, "wrong": wrong,
            "topic": CATEGORIES[item["category_id"]],
            "level": "kids" if item["difficulty"] == "easy" else "family",
        })
        every.append(picked[key][-1])
    kept: list[dict] = []
    for (_, level), items in picked.items():
        items.sort(key=lambda d: d["q"])
        kept.extend(items[:CAP[level]])
    kept.sort(key=lambda d: (d["level"] != "kids", d["topic"], d["q"]))
    doc = {
        "source": "Open Trivia Database, https://opentdb.com",
        "license": "CC-BY-SA-4.0",
        "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
        "changes": ("A filtered selection of the database's easy and medium multiple-choice "
                    "questions: HTML entities decoded, a few typos corrected, British "
                    "spellings in US English, made by scripts/make_trivia_questions.py."),
        "questions": kept,
    }
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
    subprocess.run([sys.executable, str(ROOT / "scripts/us_spelling.py"), "sweep", "--write",
                    str(out)], check=True)
    levels = {lv: sum(1 for d in kept if d["level"] == lv) for lv in ("kids", "family")}
    print(f"{len(kept)} questions {levels} -> {out}")


def main(argv: list[str]) -> int:
    if len(argv) >= 2 and argv[0] == "fetch":
        fetch(Path(argv[1]))
        return 0
    if len(argv) >= 2 and argv[0] == "build":
        skip = None
        if "--skip-words" in argv:
            at = argv.index("--skip-words")
            skip = Path(argv[at + 1])
            argv = argv[:at] + argv[at + 2:]
        build(Path(argv[1]), Path(argv[2]) if len(argv) > 2 else OUT, skip)
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
