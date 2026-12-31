"""The help articles (docs/help/*.md): listed, read and searched.

Short, task-focused Markdown in the repo, so they are reviewed like code and
carry no PII (scripts/check-private.sh). The image ships them at
/app/docs/help (deploy/Dockerfile); a source checkout reads the repo's own.
Every badge and "What you need" line links to one by its name, and the admin
renders it as text (never as HTML) in its help sheet.

An article may open with front matter (the docs site reads it too) whose
`keywords` are the everyday words it is found by besides its own: "someone
is at the door" finds the doorbell article though the article never says
"someone". The front matter is taken off before the article is served, so
the admin and the API see the article from its "# " title.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import yaml

NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
MAX_BYTES = 64 * 1024


def help_dir() -> Path | None:
    candidates = [
        os.environ.get("HOMEFRAME_HELP_DIR", ""),
        "/app/docs/help",
        str(Path(__file__).resolve().parents[3] / "docs" / "help"),
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_dir():
            return Path(candidate)
    return None


@dataclass(frozen=True)
class Article:
    name: str
    title: str
    body: str
    #: The front matter's `keywords`, lowercased: words and short phrases.
    keywords: tuple[str, ...] = field(default=())

    def summary(self) -> str:
        for line in self.body.splitlines()[1:]:
            text = line.strip()
            if text and not text.startswith("#"):
                return clip(plain(text))
        return ""


FRONT_MATTER = re.compile(r"\A---\n(.*?)\n---\n+", re.S)


def split_front_matter(text: str) -> tuple[dict, str]:
    """`(meta, body)`: an article's front matter (YAML between two `---`
    lines at its very top) and the rest. None, or front matter that is not a
    mapping, is an empty one; the text is then the body as it is."""
    found = FRONT_MATTER.match(text)
    if not found:
        return {}, text
    try:
        meta = yaml.safe_load(found.group(1))
    except yaml.YAMLError:
        return {}, text
    return (meta if isinstance(meta, dict) else {}), text[found.end() :]


def _keywords(meta: dict) -> tuple[str, ...]:
    raw = meta.get("keywords")
    if isinstance(raw, str):
        raw = raw.split(",")
    if not isinstance(raw, list):
        return ()
    return tuple(str(k).strip().lower() for k in raw if str(k).strip())


def plain(text: str) -> str:
    """A line of Markdown as words: links and pictures by their text, no
    emphasis, code ticks, table bars, list or quote marks."""
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"(\*\*|__|\*|`)", "", text)
    text = re.sub(r"(?<!\w)_(\S[^_]*\S|\S)_(?!\w)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("|", " ")
    text = re.sub(r"^\s*(#+|[-+>]|\d+\.)\s+", "", text)
    return re.sub(r"\s{2,}", " ", text).strip()


PREVIEW = 200


def clip(text: str, limit: int = PREVIEW) -> str:
    """A preview of at most `limit` characters that ends on a whole word,
    with an ellipsis when it was cut ("Music Assis" was #391)."""
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    space = cut.rfind(" ")
    if space > limit // 2:
        cut = cut[:space]
    return cut.rstrip(" ,;:.-–—") + "…"


@lru_cache(maxsize=1)
def articles() -> dict[str, Article]:
    where = help_dir()
    if where is None:
        return {}
    out: dict[str, Article] = {}
    for path in sorted(where.glob("*.md")):
        name = path.stem
        if not NAME.match(name) or path.stat().st_size > MAX_BYTES:
            continue
        meta, body = split_front_matter(path.read_text("utf-8"))
        first = next((line for line in body.splitlines() if line.startswith("# ")), f"# {name}")
        out[name] = Article(name, first[2:].strip(), body, _keywords(meta))
    return out


LINK = re.compile(r"\]\(([a-z0-9][a-z0-9-]{0,63})\.md\)")


@lru_cache(maxsize=1)
def groups() -> list[tuple[str, list[str]]]:
    """The index's groups (docs/help/index.md), each a task ("Set up a
    screen"), with the articles linked under it, in the index's order. The
    index is in three parts (## Start, Do, Look up), each with its groups
    (###); a part with no groups of its own is a group. An article linked
    under two headings counts under the first."""
    return [(title, names) for _part, title, names in _parted()]


@lru_cache(maxsize=1)
def parts() -> dict[str, str]:
    """Each group's part of the index: "Start", "Do" or "Look up"."""
    return {title: part for part, title, _names in _parted()}


def _parted() -> list[tuple[str, str, list[str]]]:
    index = articles().get("index")
    if index is None:
        return []
    out: list[tuple[str, str, list[str]]] = []
    seen: set[str] = set()
    part = ""
    for line in index.body.splitlines():
        if line.startswith("## "):
            part = line[3:].strip()
            out.append((part, part, []))
            continue
        if line.startswith("### "):
            out.append((part, line[4:].strip(), []))
            continue
        if not out:
            continue
        for name in LINK.findall(line):
            if name not in seen and name in articles():
                seen.add(name)
                out[-1][2].append(name)
    return [row for row in out if row[2]]


def get(name: str) -> Article | None:
    if not NAME.match(name):
        return None
    return articles().get(name)


#: Words that say nothing about which article is meant: "why isn't my lock in
#: the list" is a search for "lock" and "list".
STOP_WORDS = frozenset(
    """
    a about after all also am an and any are as at be because been before but by can
    cant could did didnt do does doesnt dont for from get gets got had has have how i
    if in into is isnt it its just me my no not of on once onto or our out over please
    should so some that the their them then there these they this those to too up us
    want was wasnt we were what when where which while who whom why will with wont
    would you your
    """.split()
)


def _stem(word: str) -> str:
    """A word without its plural or possessive ending: "lights" and "light's"
    are "light", "chores" is "chore"; short words stay as they are."""
    word = word.replace("'", "")
    for end, keep in (("ies", "y"), ("sses", "ss"), ("s", "")):
        if word.endswith(end) and len(word) - len(end) >= 3 and not word.endswith("ss"):
            return word[: -len(end)] + keep
    return word


def query_words(query: str) -> list[str]:
    """What a search is for: its words, lowercased and stemmed, without the
    ones that say nothing ("why", "my", "the", "isn't"), each once."""
    out: list[str] = []
    for raw in re.findall(r"[\w']+", query.lower().replace("\u2019", "'")):
        raw = raw.strip("'")
        if len(raw) < 2 or raw.replace("'", "") in STOP_WORDS:
            continue
        word = _stem(raw)
        if word not in out:
            out.append(word)
    return out[:8]


def _words_of(text: str) -> set[str]:
    return {_stem(w.strip("'")) for w in re.findall(r"[\w']+", text.lower().replace("\u2019", "'"))}


def _has(words: set[str], word: str) -> bool:
    """`word` is one of `words`, or the start of one ("door" in "doorbell")
    when it is long enough not to be the start of everything."""
    return word in words or (len(word) >= 4 and any(w.startswith(word) for w in words))


@dataclass(frozen=True)
class _Index:
    title: set[str]
    keywords: set[str]
    phrases: tuple[str, ...]
    headings: set[str]
    body: str


@lru_cache(maxsize=1)
def _indexes() -> dict[str, _Index]:
    out: dict[str, _Index] = {}
    for name, article in articles().items():
        heads = " ".join(ln for ln in article.body.splitlines()[1:] if ln.startswith("#"))
        out[name] = _Index(
            title=_words_of(article.title),
            keywords=_words_of(" ".join(article.keywords)),
            phrases=tuple(k for k in article.keywords if " " in k),
            headings=_words_of(heads),
            body=article.body.lower(),
        )
    return out


def search(query: str, limit: int = 20) -> list[tuple[Article, str]]:
    """The articles that answer `query`, best first, each with the line that
    matched (as plain words, for the result list).

    A plain sentence works: the words that say nothing are dropped, and an
    article counts a word in its title most, then in its `keywords`, its
    headings, and last its text. An article that has every word comes before
    one that has fewer; when none has them all, the ones with most of them
    are offered. A keyword phrase said whole ("at the door") counts extra.
    """
    words = query_words(query)
    if not words:
        return []
    # In the text a word counts at the start of a word: "lock" is not in "clock".
    starts_of = [re.compile(r"\b" + re.escape(word)) for word in words]
    said = " ".join(re.findall(r"[\w']+", query.lower().replace("\u2019", "'")))
    scored: list[tuple[int, float, Article, str]] = []
    every = articles()
    for name, index in _indexes().items():
        if name == "index":
            continue
        article = every[name]
        score = 0.0
        found = 0
        for word, starts in zip(words, starts_of, strict=True):
            here = 0.0
            if _has(index.title, word):
                here += 10
            if _has(index.keywords, word):
                here += 8
            if _has(index.headings, word):
                here += 3
            count = len(starts.findall(index.body))
            if count:
                here += 1 + min(count, 10) * 0.2
            if here:
                found += 1
                score += here
        if not found:
            continue
        score += sum(15 for phrase in index.phrases if phrase in said)
        scored.append((found, score, article, _line(article, words)))
    if not scored:
        return []
    most = max(item[0] for item in scored)
    # Every word, or (when nothing has them all) most of them: never a match on one word of five.
    floor = most if most == len(words) else max(most, (len(words) + 1) // 2)
    kept = [item for item in scored if item[0] >= floor]
    kept.sort(key=lambda item: (-item[0], -item[1], item[2].title))
    return [(article, line) for _, _, article, line in kept[:limit]]


def _line(article: Article, words: list[str]) -> str:
    """The first line of the text with most of the words, as plain words."""
    best, best_count = "", 0
    for ln in article.body.splitlines()[1:]:
        if not ln.strip() or ln.startswith("#"):
            continue
        low = ln.lower()
        count = sum(1 for w in words if w in low)
        if count > best_count:
            best, best_count = ln, count
            if count == len(words):
                break
    return clip(plain(best)) if best else article.summary()
