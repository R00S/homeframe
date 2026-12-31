"""What the server says about energy itself (#347): the TV's home-screen line,
in the TV's language. The wall's and the phone's words are the frontend's
(screens.json `energy.*`).

German is machine-drafted, informal "du", like the rest of the German
catalogs (docs/TRANSLATING.md); the Swedish is native Swedish, informal "du".
A language without an entry says English.
"""

from __future__ import annotations

WORDS: dict[str, dict[str, str]] = {
    "en": {
        "car_done": "{car} is done charging",
        "car_done_plain": "The car is done charging",
        "solar": "Good time to run the dishwasher or laundry: the sun is covering it",
        "cheap": "Good time to run the dishwasher or laundry: power is cheap now",
        "more": "Using more power than usual today (+{percent}%)",
    },
    "de": {
        "car_done": "{car} ist fertig geladen",
        "car_done_plain": "Das Auto ist fertig geladen",
        "solar": "Gute Zeit für Spülmaschine oder Wäsche: Die Sonne liefert den Strom",
        "cheap": "Gute Zeit für Spülmaschine oder Wäsche: Strom ist gerade günstig",
        "more": "Heute mehr Strom als sonst (+{percent} %)",
    },
    "ar": {
        "car_done": "اكتمل شحن {car}",
        "car_done_plain": "اكتمل شحن السيارة",
        "solar": "وقت مناسب لتشغيل غسالة الصحون أو الملابس: الشمس تكفي",
        "cheap": "وقت مناسب لتشغيل غسالة الصحون أو الملابس: الكهرباء رخيصة الآن",
        "more": "استهلاك كهرباء أكثر من المعتاد اليوم (+{percent}٪)",
    },
    "sv": {
        "car_done": "{car} har laddat klart",
        "car_done_plain": "Bilen har laddat klart",
        "solar": "Bra tid att köra diskmaskinen eller tvättmaskinen: solen står för strömmen",
        "cheap": "Bra tid att köra diskmaskinen eller tvättmaskinen: strömmen är billig nu",
        "more": "Använder mer ström än vanligt i dag (+{percent} %)",
    },
}


def word(tag: str | None, key: str, **values: object) -> str:
    """One of the words in the tag's language ("de-DE" → German)."""
    lang = (tag or "en").replace("_", "-").split("-")[0].lower()
    table = WORDS.get(lang, WORDS["en"])
    text = table.get(key) or WORDS["en"][key]
    return text.format(**values) if values else text


def tv_line(tag: str | None, now: dict | None) -> str | None:
    """The one line a TV's home screen shows, most timely first: the car done
    charging, a good time to run the machines, a day well over normal. None
    when there is nothing worth saying."""
    now = now or {}
    car = now.get("car") or {}
    if car.get("done"):
        name = str(car.get("name") or "").strip()
        return word(tag, "car_done", car=name) if name else word(tag, "car_done_plain")
    hint = now.get("hint") or {}
    if hint.get("kind") in ("solar", "cheap"):
        return word(tag, hint["kind"])
    today = now.get("today") or {}
    if today.get("band") == "more" and isinstance(today.get("percent"), int):
        return word(tag, "more", percent=today["percent"])
    return None
