"""What the server says about the air itself, in the house's language or a
screen's (#350, #371): the alert's words, and the line the TVs, the e-ink
faces, the basic view and the ESP32 screens show (`line`), and the morning
brief's spoken sentence (`spoken`). The wall screens say their own lines
(frontend screens.json `air.*`); these say the same words.

German is machine-drafted, informal "du", like the rest of the German
catalogs; Japanese and Chinese (Simplified and Traditional) are machine
translations (docs/TRANSLATING.md); the Swedish is native Swedish, informal
"du". A language without an entry says English.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from homeframe.eink.words import language

WORDS: dict[str, dict[str, str]] = {
    "en": {
        "outdoor_title": "The air outside is unhealthy",
        "outdoor_message": "Air quality index {aqi}. Close the windows and keep them shut for now.",
        "indoor_title": "{room}: the air is poor",
        "indoor_title_house": "The air inside is poor",
        "indoor_open": "Air quality index {aqi}. Open a window or turn on a fan to clear it.",
        "indoor_shut": (
            "Air quality index {aqi}. The air outside is bad too: keep the "
            "windows shut and run an air purifier if you have one."
        ),
        # The line (frontend screens.json `air.*`, the same words).
        "outdoor_moderate": "Air quality moderate",
        "outdoor_sensitive": "Air poor for sensitive groups",
        "outdoor_unhealthy": "Air unhealthy, keep windows shut",
        "outdoor_very_unhealthy": "Air very unhealthy, keep windows shut",
        "outdoor_hazardous": "Air hazardous, stay in, windows shut",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "Indoor air poor",
        "indoor_room": "{room}: air poor",
        "stuffy": "Stuffy inside, open a window",
        "stuffy_room": "{room}: stuffy, open a window",
        "damp": "Damp inside ({humidity}%), open a window",
        "damp_room": "{room}: damp ({humidity}%), open a window",
        "dry": "Dry air inside ({humidity}%), run a humidifier",
        "dry_room": "{room}: dry air ({humidity}%), run a humidifier",
        "pollen": "{kind} {level} today",
        "pollen_tree": "Tree pollen",
        "pollen_grass": "Grass pollen",
        "pollen_weed": "Weed pollen",
        "pollen_any": "Pollen",
        "pollen_moderate": "moderate",
        "pollen_high": "high",
        "pollen_very_high": "very high",
        "uv": "UV {level}{value}, wear sunscreen",
        "uv_value": " ({uv})",
        "uv_moderate": "moderate",
        "uv_high": "high",
        "uv_very_high": "very high",
        "uv_extreme": "extreme",
        "stop": ".",
    },
    "de": {
        "outdoor_title": "Die Luft draußen ist ungesund",
        "outdoor_message": (
            "Luftqualitätsindex {aqi}. Mach die Fenster zu und lass sie erst mal geschlossen."
        ),
        "indoor_title": "{room}: Die Luft ist schlecht",
        "indoor_title_house": "Die Luft drinnen ist schlecht",
        "indoor_open": (
            "Luftqualitätsindex {aqi}. Mach ein Fenster auf oder schalte einen Ventilator ein."
        ),
        "indoor_shut": (
            "Luftqualitätsindex {aqi}. Draußen ist die Luft auch schlecht: Lass "
            "die Fenster zu und schalte einen Luftreiniger ein, wenn du einen "
            "hast."
        ),
        "outdoor_moderate": "Luftqualität mäßig",
        "outdoor_sensitive": "Luft schlecht für Empfindliche",
        "outdoor_unhealthy": "Luft ungesund, Fenster zu lassen",
        "outdoor_very_unhealthy": "Luft sehr ungesund, Fenster zu lassen",
        "outdoor_hazardous": "Luft gefährlich, drinnen bleiben, Fenster zu",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "Luft drinnen schlecht",
        "indoor_room": "{room}: Luft schlecht",
        "stuffy": "Stickige Luft drinnen, mach ein Fenster auf",
        "stuffy_room": "{room}: stickig, mach ein Fenster auf",
        "damp": "Feucht drinnen ({humidity} %), mach ein Fenster auf",
        "damp_room": "{room}: feucht ({humidity} %), mach ein Fenster auf",
        "dry": "Trockene Luft drinnen ({humidity} %), Luftbefeuchter an",
        "dry_room": "{room}: trockene Luft ({humidity} %), Luftbefeuchter an",
        "pollen": "{kind} heute {level}",
        "pollen_tree": "Baumpollen",
        "pollen_grass": "Gräserpollen",
        "pollen_weed": "Kräuterpollen",
        "pollen_any": "Pollen",
        "pollen_moderate": "mäßig",
        "pollen_high": "stark",
        "pollen_very_high": "sehr stark",
        "uv": "UV {level}{value}, denk an Sonnencreme",
        "uv_value": " ({uv})",
        "uv_moderate": "mäßig",
        "uv_high": "hoch",
        "uv_very_high": "sehr hoch",
        "uv_extreme": "extrem",
        "stop": ".",
    },
    "ar": {
        "outdoor_title": "الهواء في الخارج غير صحي",
        "outdoor_message": "مؤشر جودة الهواء {aqi}. أغلق النوافذ وأبقها مغلقة الآن.",
        "indoor_title": "{room}: الهواء سيئ",
        "indoor_title_house": "الهواء في الداخل سيئ",
        "indoor_open": "مؤشر جودة الهواء {aqi}. افتح نافذة أو شغّل مروحة لتنقيته.",
        "indoor_shut": (
            "مؤشر جودة الهواء {aqi}. الهواء في الخارج سيئ أيضًا: أبقِ النوافذ "
            "مغلقة وشغّل منقّي الهواء إن كان لديك واحد."
        ),
        "outdoor_moderate": "جودة الهواء متوسطة",
        "outdoor_sensitive": "الهواء سيئ للفئات الحساسة",
        "outdoor_unhealthy": "الهواء غير صحي، أبقِ النوافذ مغلقة",
        "outdoor_very_unhealthy": "الهواء غير صحي جدًا، أبقِ النوافذ مغلقة",
        "outdoor_hazardous": "الهواء خطِر، ابقَ في الداخل والنوافذ مغلقة",
        "aqi": "{line} · مؤشر {aqi}",
        "indoor": "الهواء في الداخل سيئ",
        "indoor_room": "{room}: الهواء سيئ",
        "stuffy": "الهواء خانق في الداخل، افتح نافذة",
        "stuffy_room": "{room}: الهواء خانق، افتح نافذة",
        "damp": "رطوبة عالية في الداخل ({humidity}%)، افتح نافذة",
        "damp_room": "{room}: رطوبة عالية ({humidity}%)، افتح نافذة",
        "dry": "الهواء جاف في الداخل ({humidity}%)، شغّل جهاز الترطيب",
        "dry_room": "{room}: الهواء جاف ({humidity}%)، شغّل جهاز الترطيب",
        "pollen": "{kind} {level} اليوم",
        "pollen_tree": "حبوب لقاح الأشجار",
        "pollen_grass": "حبوب لقاح العشب",
        "pollen_weed": "حبوب لقاح الأعشاب البرية",
        "pollen_any": "حبوب اللقاح",
        "pollen_moderate": "متوسطة",
        "pollen_high": "مرتفعة",
        "pollen_very_high": "مرتفعة جدًا",
        "uv": "الأشعة فوق البنفسجية {level}{value}، استخدم واقي الشمس",
        "uv_value": " ({uv})",
        "uv_moderate": "متوسطة",
        "uv_high": "مرتفعة",
        "uv_very_high": "مرتفعة جدًا",
        "uv_extreme": "شديدة",
        "stop": ".",
    },
    "ja": {
        "outdoor_title": "外の空気が不健康です",
        "outdoor_message": "大気質指数 {aqi}。窓を閉めて、しばらく閉めたままにしてください。",
        "indoor_title": "{room}：空気が悪い",
        "indoor_title_house": "室内の空気が悪い",
        "indoor_open": "大気質指数 {aqi}。窓を開けるか、換気扇をつけてください。",
        "indoor_shut": (
            "大気質指数 {aqi}。外の空気も悪いので、窓は閉めたまま、"
            "空気清浄機があれば使ってください。"
        ),
        "outdoor_moderate": "大気質：普通",
        "outdoor_sensitive": "大気質：敏感な人に悪影響",
        "outdoor_unhealthy": "大気質：不健康、窓を閉めて",
        "outdoor_very_unhealthy": "大気質：非常に不健康、窓を閉めて",
        "outdoor_hazardous": "大気質：危険、屋内で窓を閉めて",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "室内の空気が悪い",
        "indoor_room": "{room}：空気が悪い",
        "stuffy": "室内が換気不足、窓を開けて",
        "stuffy_room": "{room}：換気不足、窓を開けて",
        "damp": "室内の湿度が高い（{humidity}%）、窓を開けて",
        "damp_room": "{room}：湿度が高い（{humidity}%）、窓を開けて",
        "dry": "室内が乾燥（{humidity}%）、加湿器を",
        "dry_room": "{room}：乾燥（{humidity}%）、加湿器を",
        "pollen": "今日は{kind}が{level}",
        "pollen_tree": "樹木の花粉",
        "pollen_grass": "イネ科の花粉",
        "pollen_weed": "雑草の花粉",
        "pollen_any": "花粉",
        "pollen_moderate": "やや多い",
        "pollen_high": "多い",
        "pollen_very_high": "非常に多い",
        "uv": "紫外線{level}{value}、日焼け止めを",
        "uv_value": "（{uv}）",
        "uv_moderate": "中程度",
        "uv_high": "強い",
        "uv_very_high": "非常に強い",
        "uv_extreme": "極端に強い",
        "stop": "。",
    },
    "zh": {
        "outdoor_title": "室外空气不健康",
        "outdoor_message": "空气质量指数 {aqi}。请关窗，暂时保持关闭。",
        "indoor_title": "{room}：空气差",
        "indoor_title_house": "室内空气差",
        "indoor_open": "空气质量指数 {aqi}。请开窗或打开风扇通风。",
        "indoor_shut": "空气质量指数 {aqi}。室外空气也很差：请保持关窗，如有空气净化器请打开。",
        "outdoor_moderate": "空气质量一般",
        "outdoor_sensitive": "空气对敏感人群不健康",
        "outdoor_unhealthy": "空气不健康，请关窗",
        "outdoor_very_unhealthy": "空气非常不健康，请关窗",
        "outdoor_hazardous": "空气有害，请待在室内并关窗",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "室内空气差",
        "indoor_room": "{room}：空气差",
        "stuffy": "室内闷，请开窗",
        "stuffy_room": "{room}：闷，请开窗",
        "damp": "室内潮湿（{humidity}%），请开窗",
        "damp_room": "{room}：潮湿（{humidity}%），请开窗",
        "dry": "室内干燥（{humidity}%），请开加湿器",
        "dry_room": "{room}：干燥（{humidity}%），请开加湿器",
        "pollen": "今天{kind}{level}",
        "pollen_tree": "树木花粉",
        "pollen_grass": "草类花粉",
        "pollen_weed": "杂草花粉",
        "pollen_any": "花粉",
        "pollen_moderate": "中等",
        "pollen_high": "偏高",
        "pollen_very_high": "很高",
        "uv": "紫外线{level}{value}，请涂防晒",
        "uv_value": "（{uv}）",
        "uv_moderate": "中等",
        "uv_high": "强",
        "uv_very_high": "很强",
        "uv_extreme": "极强",
        "stop": "。",
    },
    "zh-Hant": {
        "outdoor_title": "室外空氣不健康",
        "outdoor_message": "空氣品質指數 {aqi}。請關窗，暫時保持關閉。",
        "indoor_title": "{room}：空氣差",
        "indoor_title_house": "室內空氣差",
        "indoor_open": "空氣品質指數 {aqi}。請開窗或打開風扇通風。",
        "indoor_shut": "空氣品質指數 {aqi}。室外空氣也很差：請保持關窗，如有空氣清淨機請打開。",
        "outdoor_moderate": "空氣品質普通",
        "outdoor_sensitive": "空氣對敏感族群不健康",
        "outdoor_unhealthy": "空氣不健康，請關窗",
        "outdoor_very_unhealthy": "空氣非常不健康，請關窗",
        "outdoor_hazardous": "空氣有害，請待在室內並關窗",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "室內空氣差",
        "indoor_room": "{room}：空氣差",
        "stuffy": "室內悶，請開窗",
        "stuffy_room": "{room}：悶，請開窗",
        "damp": "室內潮濕（{humidity}%），請開窗",
        "damp_room": "{room}：潮濕（{humidity}%），請開窗",
        "dry": "室內乾燥（{humidity}%），請開加濕器",
        "dry_room": "{room}：乾燥（{humidity}%），請開加濕器",
        "pollen": "今天{kind}{level}",
        "pollen_tree": "樹木花粉",
        "pollen_grass": "草類花粉",
        "pollen_weed": "雜草花粉",
        "pollen_any": "花粉",
        "pollen_moderate": "中等",
        "pollen_high": "偏高",
        "pollen_very_high": "很高",
        "uv": "紫外線{level}{value}，請擦防曬",
        "uv_value": "（{uv}）",
        "uv_moderate": "中等",
        "uv_high": "強",
        "uv_very_high": "很強",
        "uv_extreme": "極強",
        "stop": "。",
    },
    "sv": {
        "outdoor_title": "Luften utomhus är ohälsosam",
        "outdoor_message": (
            "Luftkvalitetsindex {aqi}. Stäng fönstren "
            "och håll dem stängda tills vidare."
        ),
        "indoor_title": "{room}: luften är dålig",
        "indoor_title_house": "Luften inomhus är dålig",
        "indoor_open": (
            "Luftkvalitetsindex {aqi}. Öppna ett fönster "
            "eller sätt på en fläkt för att vädra."
        ),
        "indoor_shut": (
            "Luftkvalitetsindex {aqi}. Luften ute är också dålig: håll fönstren stängda och "
            "sätt på en luftrenare om du har en."
        ),
        "outdoor_moderate": "Luftkvaliteten är måttlig",
        "outdoor_sensitive": "Luften är dålig för känsliga grupper",
        "outdoor_unhealthy": "Luften är ohälsosam, håll fönstren stängda",
        "outdoor_very_unhealthy": "Luften är mycket ohälsosam, håll fönstren stängda",
        "outdoor_hazardous": "Luften är farlig, stanna inne och håll fönstren stängda",
        "aqi": "{line} · AQI {aqi}",
        "indoor": "Luften inomhus är dålig",
        "indoor_room": "{room}: luften är dålig",
        "stuffy": "Instängt inomhus, öppna ett fönster",
        "stuffy_room": "{room}: instängt, öppna ett fönster",
        "damp": "Fuktigt inomhus ({humidity} %), öppna ett fönster",
        "damp_room": "{room}: fuktigt ({humidity} %), öppna ett fönster",
        "dry": "Torr luft inomhus ({humidity} %), sätt på en luftfuktare",
        "dry_room": "{room}: torr luft ({humidity} %), sätt på en luftfuktare",
        "pollen": "{kind} {level} i dag",
        "pollen_tree": "Trädpollen",
        "pollen_grass": "Gräspollen",
        "pollen_weed": "Örtpollen",
        "pollen_any": "Pollen",
        "pollen_moderate": "måttlig",
        "pollen_high": "hög",
        "pollen_very_high": "mycket hög",
        "uv": "UV {level}{value}, använd solskydd",
        "uv_value": " ({uv})",
        "uv_moderate": "måttlig",
        "uv_high": "hög",
        "uv_very_high": "mycket hög",
        "uv_extreme": "extrem",
        "stop": ".",
    },
}

#: The bands each line has words for (a lower one is never said: the admin's lowest limits).
OUTDOOR_BANDS = ("moderate", "sensitive", "unhealthy", "very_unhealthy", "hazardous")
POLLEN_BANDS = ("moderate", "high", "very_high")
UV_BANDS = ("moderate", "high", "very_high", "extreme")
POLLEN_KINDS = ("tree", "grass", "weed")


def _table(tag: str | None) -> dict[str, str]:
    return WORDS.get(language(tag), WORDS["en"])


def word(tag: str | None, key: str, **values: object) -> str:
    """One of the words in the tag's language ("de-DE" → German, "zh-TW" →
    Traditional Chinese)."""
    text = _table(tag).get(key) or WORDS["en"][key]
    return text.format(**values) if values else text


def _number(value: Any) -> int:
    try:
        return round(float(value))
    except (TypeError, ValueError):
        return 0


def line(tag: str | None, notice: Mapping[str, Any], *, spoken: bool = False) -> str:
    """One notice (air/levels.py `notices`) as a line, or "" for one with no
    words. `spoken` leaves the numbers out, for the morning brief's voice."""
    kind = notice.get("kind")
    room = str(notice.get("room") or "").strip()
    band = str(notice.get("band") or "")
    with_room = {"room": room} if room else {}
    suffix = "_room" if room else ""
    if kind == "outdoor":
        if band not in OUTDOOR_BANDS:
            return ""
        said = word(tag, f"outdoor_{band}")
        return said if spoken else word(tag, "aqi", line=said, aqi=_number(notice.get("aqi")))
    if kind == "indoor":
        said = word(tag, f"indoor{suffix}", **with_room)
        return said if spoken else word(tag, "aqi", line=said, aqi=_number(notice.get("aqi")))
    if kind == "stuffy":
        return word(tag, f"stuffy{suffix}", **with_room)
    if kind in ("damp", "dry"):
        return word(tag, f"{kind}{suffix}", humidity=_number(notice.get("humidity")), **with_room)
    if kind == "pollen":
        if band not in POLLEN_BANDS:
            return ""
        which = notice.get("pollen")
        kind_word = word(tag, f"pollen_{which}" if which in POLLEN_KINDS else "pollen_any")
        return word(tag, "pollen", kind=kind_word, level=word(tag, f"pollen_{band}"))
    if kind == "uv":
        if band not in UV_BANDS:
            return ""
        value = "" if spoken else word(tag, "uv_value", uv=_number(notice.get("uv")))
        return word(tag, "uv", level=word(tag, f"uv_{band}"), value=value)
    return ""


def spoken(tag: str | None, notices: Iterable[Mapping[str, Any]]) -> str:
    """The morning brief's air as sentences ("Tree pollen high today. UV high,
    wear sunscreen."), or "" with nothing to say."""
    stop = word(tag, "stop")
    said = [line(tag, notice, spoken=True) for notice in notices]
    joiner = "" if stop == "。" else " "
    return joiner.join(f"{one}{stop}" for one in said if one)


def glyphs(tag: str | None) -> str:
    """Every character the lines may need in the tag's language, for an ESP32
    screen's font in a Chinese or Japanese house (esp/text.py)."""
    table = _table(tag)
    return "".join(sorted({ch for text in table.values() for ch in text if ord(ch) > 0x7F}))
