"""The TV chip's words for a leave-by, in the TV's language.

The TV app speaks English, German, Arabic and Swedish (its own string resources); its
alert chips are worded by the server, so these are said here, the way the
e-ink faces' are (eink/words.py), with that language's clock and digits. Any
other language gets English. The walls word their own lines from the
frontend's catalogs (`leave.*` in frontend/src/i18n/<lang>/screens.json).

German is informal ("du") and machine-drafted, waiting for a native
speaker's review (docs/TRANSLATING.md), as the rest of the German is. The
Swedish is native Swedish, informal "du".
"""

from __future__ import annotations

from datetime import datetime

from homeframe.eink.words import clock, digits, is_rtl, language

WORDS: dict[str, dict[str, str]] = {
    "en": {
        "soon": "{name}: leave by {time}",
        "now": "{name}: time to leave",
        "drive": "{event} at {start} · {minutes} min drive",
    },
    "de": {
        "soon": "{name}: bis {time} losfahren",
        "now": "{name}: jetzt losfahren",
        "drive": "{event} um {start} · {minutes} Min. Fahrt",
    },
    "ar": {
        "soon": "{name}: المغادرة قبل {time}",
        "now": "{name}: حان وقت المغادرة",
        "drive": "{event} الساعة {start} · {minutes} دقيقة بالسيارة",
    },
    "sv": {
        "soon": "{name}: gå senast {time}",
        "now": "{name}: dags att gå",
        "drive": "{event} kl. {start} · {minutes} min med bil",
    },
}

FSI, PDI = "\u2068", "\u2069"


def _table(tag: str | None) -> dict[str, str]:
    return WORDS.get(language(tag), WORDS["en"])


def _own(text: str, tag: str | None) -> str:
    """What the household wrote, kept in its own order inside a right-to-left line."""
    return f"{FSI}{text}{PDI}" if is_rtl(tag) else text


def chip(
    leave: dict, tag: str | None, *, hour12: bool, zone: object | None = None
) -> tuple[str, str]:
    """(title, message) of a "soon" or "now" leave-by's TV chip."""
    table = _table(tag)
    at = datetime.fromtimestamp(leave["at_ms"] / 1000).astimezone(zone)  # type: ignore[arg-type]
    start = datetime.fromtimestamp(leave["start_ms"] / 1000).astimezone(zone)  # type: ignore[arg-type]
    key = "now" if leave.get("stage") == "now" else "soon"
    title = table[key].format(name=_own(str(leave.get("name") or ""), tag),
                              time=clock(at, hour12, tag))
    message = table["drive"].format(
        event=_own(str(leave.get("event") or ""), tag),
        start=clock(start, hour12, tag),
        minutes=digits(str(int(leave.get("minutes") or 0)), tag),
    )
    return title, message
