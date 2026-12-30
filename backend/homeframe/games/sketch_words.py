"""The words for Draw it, guess it (sketch.py), in each language it has.

Things a family can draw in a minute and say in one or two words: animals,
food, things at home, things outside. `kids` are the easiest (a cat, the sun,
a ball); `family` adds harder ones (a lighthouse, a submarine) to them. No
names, brands or anything a child shouldn't be asked to draw. English words
read the same in US and British English (no "truck" or "cookie").
"""

from __future__ import annotations

KIDS = {
    "en": (
        "cat", "dog", "sun", "moon", "house", "tree", "car", "apple", "banana", "fish",
        "bird", "flower", "ball", "book", "clock", "star", "cloud", "rain", "heart", "cake",
        "duck", "horse", "cow", "elephant", "giraffe", "lion", "monkey", "rabbit", "turtle",
        "butterfly", "bee", "spider", "snake", "frog", "penguin", "door", "window", "chair",
        "table", "bed", "key", "hat", "shoe", "glasses", "umbrella", "boat", "plane", "train",
        "bike", "rocket", "mountain", "rainbow", "snowman", "candle", "present", "balloon",
        "pizza", "egg", "carrot", "ice cream",
    ),
    "de": (
        "Katze", "Hund", "Sonne", "Mond", "Haus", "Baum", "Auto", "Apfel", "Banane", "Fisch",
        "Vogel", "Blume", "Ball", "Buch", "Uhr", "Stern", "Wolke", "Regen", "Herz", "Kuchen",
        "Ente", "Pferd", "Kuh", "Elefant", "Giraffe", "Löwe", "Affe", "Hase", "Schildkröte",
        "Schmetterling", "Biene", "Spinne", "Schlange", "Frosch", "Pinguin", "Tür", "Fenster",
        "Stuhl", "Tisch", "Bett", "Schlüssel", "Hut", "Schuh", "Brille", "Regenschirm", "Boot",
        "Flugzeug", "Zug", "Fahrrad", "Rakete", "Berg", "Regenbogen", "Schneemann", "Kerze",
        "Geschenk", "Luftballon", "Pizza", "Ei", "Karotte", "Eis",
    ),
    "ar": (
        "قطة", "كلب", "شمس", "قمر", "بيت", "شجرة", "سيارة", "تفاحة", "موزة", "سمكة",
        "طائر", "زهرة", "كرة", "كتاب", "ساعة", "نجمة", "سحابة", "مطر", "قلب", "كعكة",
        "بطة", "حصان", "بقرة", "فيل", "زرافة", "أسد", "قرد", "أرنب", "سلحفاة", "فراشة",
        "نحلة", "عنكبوت", "ثعبان", "ضفدع", "بطريق", "باب", "نافذة", "كرسي", "طاولة", "سرير",
        "مفتاح", "قبعة", "حذاء", "نظارة", "مظلة", "قارب", "طائرة", "قطار", "دراجة", "صاروخ",
        "جبل", "قوس قزح", "رجل ثلج", "شمعة", "هدية", "بالون", "بيتزا", "بيضة", "جزرة",
        "آيس كريم",
    ),
}

HARDER = {
    "en": (
        "lighthouse", "bridge", "compass", "telescope", "magnet", "waterfall", "desert",
        "camel", "hedgehog", "octopus", "dinosaur", "robot", "kangaroo", "crocodile", "owl",
        "parrot", "whale", "shark", "palm tree", "cactus", "thunderstorm", "lightning",
        "broom", "washing machine", "fridge", "microphone", "camera", "map", "backpack",
        "ladder", "hammer", "saw", "wheel", "anchor", "ship", "submarine", "helicopter",
        "skateboard", "swing", "tent", "castle", "crown", "volcano", "island", "guitar",
        "drum", "scissors", "toothbrush", "comb", "spoon", "fork", "watermelon", "grapes",
        "mushroom", "campfire", "kite", "sandcastle", "seahorse", "snowflake", "fire engine",
        "digger", "tractor", "wizard", "pirate", "astronaut", "mermaid", "knight", "chef",
        "traffic light",
    ),
    "de": (
        "Leuchtturm", "Brücke", "Kompass", "Fernrohr", "Magnet", "Wasserfall", "Wüste",
        "Kamel", "Igel", "Krake", "Dinosaurier", "Roboter", "Känguru", "Krokodil", "Eule",
        "Papagei", "Wal", "Hai", "Palme", "Kaktus", "Gewitter", "Blitz", "Besen",
        "Waschmaschine", "Kühlschrank", "Mikrofon", "Kamera", "Landkarte", "Rucksack",
        "Leiter", "Hammer", "Säge", "Rad", "Anker", "Schiff", "U-Boot", "Hubschrauber",
        "Skateboard", "Schaukel", "Zelt", "Burg", "Krone", "Vulkan", "Insel", "Gitarre",
        "Trommel", "Schere", "Zahnbürste", "Kamm", "Löffel", "Gabel", "Wassermelone",
        "Trauben", "Pilz", "Lagerfeuer", "Drachen", "Sandburg", "Seepferdchen",
        "Schneeflocke", "Feuerwehrauto", "Bagger", "Traktor", "Zauberer", "Pirat",
        "Astronaut", "Meerjungfrau", "Ritter", "Koch", "Ampel",
    ),
    "ar": (
        "منارة", "جسر", "بوصلة", "تلسكوب", "مغناطيس", "شلال", "صحراء", "جمل", "قنفذ",
        "أخطبوط", "ديناصور", "روبوت", "كنغر", "تمساح", "بومة", "ببغاء", "حوت", "قرش",
        "نخلة", "صبار", "عاصفة", "برق", "مكنسة", "غسالة", "ثلاجة", "ميكروفون", "كاميرا",
        "خريطة", "حقيبة", "سلم", "مطرقة", "منشار", "عجلة", "مرساة", "سفينة", "غواصة",
        "مروحية", "أرجوحة", "خيمة", "قلعة", "تاج", "بركان", "جزيرة", "جيتار", "طبل",
        "مقص", "فرشاة أسنان", "مشط", "ملعقة", "شوكة", "بطيخ", "عنب", "فطر", "نار المخيم",
        "طائرة ورقية", "حصان البحر", "ندفة ثلج", "سيارة إطفاء", "جرار", "ساحر", "قرصان",
        "رائد فضاء", "حورية البحر", "فارس", "طباخ", "إشارة مرور",
    ),
}

LANGUAGES = tuple(KIDS)


def language_of(tag: str) -> str:
    """The word list for a house's language tag ("en-US", "de-AT", "ar"):
    English where there is none of its own."""
    base = (tag or "").split("-", 1)[0].lower()
    return base if base in KIDS else "en"


def words(language: str, which: str) -> tuple[str, ...]:
    """`kids`: the easiest words; `family`: those and the harder ones."""
    easy = KIDS[language]
    return easy if which == "kids" else easy + HARDER[language]
