"""A little of ICU MessageFormat, in English only: enough to fill in the
admin's catalogs the way the admin does (frontend/src/core/i18n.js, admin
lib/statusWords.ts), so a test can hold the server's English to the
catalog's (#332).

A param is put in as it is; a list is joined "A, B and C" (formatList); a
`{id, params}` is a word of its own. `{n, plural, =0 {…} one {…} other {…}}`
and `{x, select, a {…} other {…}}` pick a branch; `#` in a plural branch is
its number.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]


def catalog(group: str, lang: str = "en") -> dict[str, str]:
    """The admin's words of one group (frontend/src/i18n/<lang>/admin/<group>.json)."""
    return json.loads((ROOT / f"frontend/src/i18n/{lang}/admin/{group}.json").read_text())


def _close(text: str, start: int) -> int:
    """The index of the brace closing the one opened just before `start`."""
    depth = 1
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ValueError(text)


def _branches(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    i = 0
    while i < len(text):
        start = text.find("{", i)
        if start == -1:
            break
        key = text[i:start].strip()
        end = _close(text, start + 1)
        out[key] = text[start + 1:end]
        i = end + 1
    return out


class Renderer:
    def __init__(self, words: dict[str, str]) -> None:
        self.words = words

    def value(self, value: Any) -> str:
        if isinstance(value, dict):
            return self.render(value["id"], value.get("params", {}))
        if isinstance(value, list):
            items = [self.value(item) for item in value]
            return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]
        return str(value)

    def fill(self, message: str, params: dict[str, Any], number: Any = None) -> str:
        out, i = "", 0
        while i < len(message):
            char = message[i]
            if char == "#" and number is not None:
                out += str(number)
                i += 1
                continue
            if char != "{":
                out += char
                i += 1
                continue
            end = _close(message, i + 1)
            body = message[i + 1:end]
            name, _, rest = body.partition(",")
            name = name.strip()
            kind, _, branches = rest.partition(",")
            kind = kind.strip()
            if kind == "plural":
                options = _branches(branches)
                n = params[name]
                picked = options.get(f"={n}") or options.get("one" if n == 1 else "other")
                out += self.fill(picked if picked is not None else options["other"], params, n)
            elif kind == "select":
                options = _branches(branches)
                key = str(params[name])
                out += self.fill(options.get(key, options["other"]), params, number)
            else:
                out += self.value(params[name])
            i = end + 1
        return out

    def render(self, message_id: str, params: dict[str, Any] | None = None) -> str:
        return self.fill(self.words[message_id], params or {})


def placeholders(message: str) -> set[str]:
    """The values a message puts in, its branches' own included."""
    found: set[str] = set()
    i = 0
    while i < len(message):
        if message[i] != "{":
            i += 1
            continue
        end = _close(message, i + 1)
        name, _, rest = message[i + 1:end].partition(",")
        found.add(name.strip())
        kind, _, branches = rest.partition(",")
        if kind.strip() in ("plural", "select"):
            for branch in _branches(branches).values():
                found |= placeholders(branch)
        i = end + 1
    return found


def says_its_english(group: str, english: str, message_id: str | None, params: Any) -> None:
    """The catalog's English, filled in with the server's values, is what the
    server said: an admin in English reads the same sentence either way."""
    assert message_id, f"no word id for {english!r}"
    assert Renderer(catalog(group)).render(message_id, params or {}) == english, message_id
