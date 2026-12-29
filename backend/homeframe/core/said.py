"""A sentence the server says in English that also carries its word id (#332).

The admin says what the server reports in its own language: the server sends
the English (for an older admin and for the logs) and beside it a word id
and the values in it, which the admin looks up in its catalogs
(frontend/src/i18n/<lang>/admin/, admin/lib/statusWords.ts). A value that is
a word of its own goes as `{id, params}`; a list is joined the language's
way. The status board builds those by hand (core/dependency_status.py
`word`); `Said` is the same for a sentence that is also passed around as a
plain string (a rule's reason, a screen's status line).
"""

from __future__ import annotations

from typing import Any


class Said(str):
    """A sentence in English that also knows its word id and its values.

    A plain `str` everywhere one is read (compared, logged, put in an
    f-string); whoever sends it on keeps `word()` beside the English. A param
    that is itself a `Said` goes to the admin as a word of its own."""

    id: str
    params: dict[str, Any]

    def __new__(cls, text: str, id: str, **params: Any) -> Said:  # noqa: A002
        said = super().__new__(cls, text)
        said.id = id
        said.params = params
        return said

    def word(self) -> dict[str, Any]:
        """This sentence as a param of another: `{id, params}`."""
        params = {key: _param(value) for key, value in self.params.items()}
        return {"id": self.id, "params": params} if params else {"id": self.id}


def and_list(items: list[str]) -> str:
    """ "A, B and C": a list as the admin's English joins it (core/i18n.js formatList)."""
    items = [str(item) for item in items]
    if len(items) < 2:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def _param(value: Any) -> Any:
    if isinstance(value, Said):
        return value.word()
    if isinstance(value, (list, tuple)):
        return [_param(item) for item in value]
    return value
