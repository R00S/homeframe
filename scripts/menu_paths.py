#!/usr/bin/env python3
"""Menu paths in the docs match the admin's menu.

A direction like **People → Permissions → Scoped voice** names the admin's
rail (People), then a tab of it (Permissions), then whatever is on that page.
This checks the first two against the real nav: the sections and their tabs in
frontend/admin/components/Shell.tsx (`SECTIONS`), with their English labels
from the admin's catalogs. A path that starts at a tab ("Permissions → …"), at
an old name ("Rooms & people → …"), or names a tab its section does not have
("Settings → Network → …") is reported as `path:line: what`.

  python3 scripts/menu_paths.py check [PATH...]
      checks the given files (the docs' Markdown, the README and the English
      catalogs among them; others are passed over), or every one of them when
      none is given or the nav itself is among them. Exits 1 on a bad path.
      scripts/ci.sh runs it beside the spelling check (step `us-spelling`).

What it cannot know is passed over: a path in another app's menus (Home
Assistant's **Settings → Devices & services**, a TV's, a phone's) is in
FOREIGN; a third step and beyond are the page's own words. A line that says
"menu-paths: ignore" is left alone. Standard library only.
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Iterable, Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHELL = "frontend/admin/components/Shell.tsx"
CATALOGS = "frontend/src/i18n/en"
ARROW = " → "

#: Names the admin's menu no longer has, so a path that starts at one is old.
OLD = ("Rooms & people", "Boards", "Integrations", "On its own", "Moments", "Dashboards", "TVs", "TV app")

#: What a section's first page holds besides its tabs, named in directions as
#: "People → Pets" (the People page's own Pets part). The page's heading, as
#: the admin shows it.
ON_FIRST_PAGE: dict[str, tuple[str, ...]] = {
    "People": ("Pets", "Calendar on your phone", "Add a person", "Add someone"),
    "Household": ("Send a message", "Send a photo"),
    "Screens": ("TV app",),
}

#: Paths in other apps' menus that start with a word the admin uses too.
FOREIGN = (
    # Home Assistant
    "Settings → Devices & services", "Settings → Apps", "Settings → Add-ons", "Settings → Marketplace",
    "Settings → Areas, labels & zones", "Settings → People", "Settings → Voice assistants",
    "Settings → Automations & scenes", "Settings → Dashboards", "Settings → Profile", "Settings → System → Network",
    # phones, tablets, TVs and kiosk apps
    "Settings → About", "Settings → Device Preferences", "Settings → Network & Internet", "Settings → General",
    "Settings → Display & Brightness", "Settings → Display & sound", "Settings → Accessibility",
    "Settings → Privacy & Security", "Settings → My Fire TV", "Settings → Remote administration",
    "Settings → Device → Remote Administration", "Settings → Home Assistant → Custom Pages", "Settings → ESPHome",
    "Settings → Alerts over other apps", "Settings → \"Alerts over other apps",
    "System → Keyboard",
    # the Homeframe iPad/iPhone app's own Settings screen (docs/IPAD-APP.md)
    "Settings → Use", "Settings → Homeframe", "Settings → Notifications", "Settings → Control Center button",
    # the Android phone app's own Settings screen (docs/help/phone-app.md)
    "Settings → Home screen shortcuts",
    # the Homeframe TV app's own Settings screen (docs/LICENSING.md, clock-faces, tunarr)
    "Settings → Open-source licenses", "Settings → Screensaver face", "Settings → Row order",
    # GitHub
    "Settings → Secrets and variables", "Settings → Social preview",
)

#: Docs that are records, not directions: kept as they were written.
SKIP = re.compile(r"^docs/(admin-ux|north-star|store)/|^docs/(ADMIN-UX-PLAN|UI-[A-Z-]+|REQUIREMENTS|COMPETITORS|"
                  r"ROADMAP[A-Z-]*|MUSIC-MODE-QA|RELEASING|LAUNCH|CI)\.md$")

IGNORE = "menu-paths: ignore"


def nav(root: Path = ROOT) -> dict[str, list[str]]:
    """Each section's English label, with its tabs' labels in order."""
    words: dict[str, str] = {}
    for path in sorted((root / CATALOGS / "admin").glob("*.json")):
        words.update(json.loads(path.read_text("utf-8")))
    source = (root / SHELL).read_text("utf-8")
    body = source[source.index("export const SECTIONS"):]
    body = body[:body.index("\n];")]
    out: dict[str, list[str]] = {}
    current = None
    for m in re.finditer(r"\{ (id|value): '[\w-]*', get label\(\) \{ return t\('([\w.]+)'\); \}", body):
        label = words[m.group(2)]
        if m.group(1) == "id":
            current = label
            out[current] = []
        elif current is not None:
            out[current].append(label)
    return out


def _starts(sections: dict[str, list[str]]) -> re.Pattern[str]:
    names = set(sections) | {t for tabs in sections.values() for t in tabs} | set(OLD)
    alt = "|".join(re.escape(n) for n in sorted(names, key=len, reverse=True))
    return re.compile(rf"(?<![\w&'’])({alt}){re.escape(ARROW)}")


def _segment(rest: str) -> str:
    """The next step of a path: up to the next arrow, or the bold's end."""
    rest = rest.lstrip("*_")
    end = len(rest)
    for stop in (ARROW, "**", "*", "`"):
        at = rest.find(stop)
        if at != -1:
            end = min(end, at)
    return rest[:end]


def problems(text: str, sections: dict[str, list[str]], pattern: re.Pattern[str] | None = None) -> Iterator[str]:
    """What is wrong with the menu paths in one line of words."""
    if IGNORE in text:
        return
    pattern = pattern or _starts(sections)
    for m in pattern.finditer(text):
        before = text[:m.start()].rstrip("*_ ")
        if before.endswith("→"):
            continue  # a later step of a path that started earlier
        here = re.sub(r"[*_]", "", text[m.start():]).rstrip()
        if any(here.startswith(f) or (len(here) > len(m.group(1)) + 3 and f.startswith(here)) for f in FOREIGN):
            continue  # another app's menu (or its start, the line wrapping)
        name = m.group(1)
        rest = text[m.end():]
        if name not in sections:
            fix = [s for s, tabs in sections.items() if name in tabs]
            hint = f" (it is {fix[0]} → {name})" if fix else " (an old name)"
            yield f"starts at {name!r}, not a section of the menu{hint}: {name}{ARROW}{_segment(rest)}"
            continue
        tabs = sections[name]
        if not tabs:
            continue
        step = rest.lstrip("*_")
        if not step or not (step[0].isupper() or step[0].isdigit()):
            continue  # an item: "the screen", "a room"
        known = tabs + list(ON_FIRST_PAGE.get(name, ()))
        bold = rest.startswith("*") or text[:m.start()].count("**") % 2 == 1
        segment = _segment(rest).rstrip(" →.,:;)")
        if bold:
            ok = segment in known
        else:
            ok = any(step.startswith(k) and not re.match(r"[\w&'’-]| &", step[len(k):]) for k in known)
        # The line wraps inside the step: what there is starts a known one.
        ok = ok or (segment == step.rstrip(" →") and any(k.startswith(segment) and k != segment for k in known))
        if not ok:
            yield f"{name} has no tab {_segment(rest)!r} (its tabs: {', '.join(tabs)})"


def _markdown_lines(text: str) -> Iterator[tuple[int, str]]:
    fenced = False
    for number, line in enumerate(text.splitlines(), 1):
        if line.lstrip().startswith(("```", "~~~")):
            fenced = not fenced
            continue
        if not fenced:
            yield number, re.sub(r"`[^`]*`", "", line)


def check_file(path: Path, sections: dict[str, list[str]], root: Path = ROOT) -> Iterator[str]:
    rel = path.resolve().relative_to(root.resolve()).as_posix()
    pattern = _starts(sections)
    if path.suffix == ".md":
        for number, line in _markdown_lines(path.read_text("utf-8")):
            for problem in problems(line, sections, pattern):
                yield f"{rel}:{number}: {problem}"
    elif path.suffix == ".json":
        for key, value in json.loads(path.read_text("utf-8")).items():
            if isinstance(value, str):
                for problem in problems(value, sections, pattern):
                    yield f"{rel}: {key}: {problem}"


def checked(rel: str) -> bool:
    """A file whose words give directions in the admin."""
    if rel == "README.md":
        return True
    if rel.startswith("docs/") and rel.endswith(".md"):
        return not SKIP.search(rel)
    return rel.startswith(f"{CATALOGS}/") and rel.endswith(".json")


def every_file(root: Path = ROOT) -> list[Path]:
    paths = [root / "README.md", *sorted((root / "docs").rglob("*.md")), *sorted((root / CATALOGS).rglob("*.json"))]
    return [p for p in paths if checked(p.relative_to(root).as_posix())]


def run(paths: Iterable[str], root: Path = ROOT) -> list[str]:
    given = [p for p in paths]
    whole = not given or any(p in (SHELL, "scripts/menu_paths.py") or p.startswith(f"{CATALOGS}/admin/nav")
                             for p in given)
    files = every_file(root) if whole else [root / p for p in given if checked(p) and (root / p).is_file()]
    if not files or not (root / SHELL).is_file():
        return []  # nothing that gives directions, or no admin to check them against
    sections = nav(root)
    out: list[str] = []
    for path in files:
        out.extend(check_file(path, sections, root))
    return out


def main(argv: list[str]) -> int:
    if not argv or argv[0] != "check":
        print(__doc__)
        return 2
    found = run(argv[1:])
    for line in found:
        print(line)
    if found:
        print(f"menu-paths: {len(found)} direction(s) name a menu the admin does not have "
              "(scripts/menu_paths.py); fix them to the admin's own labels", file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
