"""Calendar events the screens leave out.

Some events live on a family calendar because the house reads them — a shift
pattern that sets a leave-by time or pre-heats the car — but they are not plans
anybody wants on a wall. The household lists the words that mark them once
(Setup → Look, `Appearance.calendar_hide`), and every calendar the screens read
passes here: the glance, the calendar sheet, the phone views and the TVs'
morning screen.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any


def shown(event: dict[str, Any], hide: Iterable[str]) -> bool:
    """Whether a calendar event belongs on a screen: its title holds none of `hide`."""
    title = str(event.get("summary") or "").casefold()
    return not any(word.strip().casefold() in title for word in hide if word.strip())


def word_colour(event: dict[str, Any], rules: Iterable[Any]) -> str:
    """The color of the first rule whose word is in the event's title (#398), else ''.

    ``rules`` are ``Appearance.calendar_colours`` (``word``, ``colour``).
    """
    title = str(event.get("summary") or "").casefold()
    if not title:
        return ""
    for rule in rules:
        word = str(getattr(rule, "word", "") or "").strip().casefold()
        if word and word in title:
            return str(getattr(rule, "colour", "") or "")
    return ""
