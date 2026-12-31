"""scripts/menu_paths.py: directions in the docs name the admin's real menu."""

from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("menu_paths", ROOT / "scripts/menu_paths.py")
assert spec and spec.loader
menu_paths = importlib.util.module_from_spec(spec)
spec.loader.exec_module(menu_paths)

NAV = {
    "Settings": ["Connections", "Network & sign-in", "Advanced"],
    "People": ["People", "Permissions"],
    "Design": ["Boards", "Look"],
    "Rooms": [],
}


def said(text: str) -> list[str]:
    return list(menu_paths.problems(text, NAV))


class MenuPathsTest(unittest.TestCase):
    def test_the_real_menu_reads_from_the_shell(self) -> None:
        nav = menu_paths.nav(ROOT)
        self.assertGreaterEqual(len(nav), 8)
        self.assertIn("Connections", nav["Settings"])
        self.assertIn("Permissions", nav["People"])

    def test_a_real_path_passes(self) -> None:
        self.assertEqual(said("Open **Settings → Connections → Plex**."), [])
        self.assertEqual(said("under Design → Boards → the board"), [])
        self.assertEqual(said("Rooms → a room → Tiles & scenes"), [])
        self.assertEqual(said("Screens → the TV"), [])

    def test_an_old_name_or_a_tab_alone_is_reported(self) -> None:
        self.assertTrue(said("**Rooms & people → Permissions**"))
        (problem,) = said("open **Boards → a board**")
        self.assertIn("Design → Boards", problem)
        self.assertTrue(said("**Permissions → Scoped voice**"))

    def test_a_tab_the_section_lacks_is_reported(self) -> None:
        self.assertTrue(said("**Settings → Network → Home network**"))
        self.assertTrue(said("under Settings → Network: the outside name"))
        self.assertTrue(said("**Settings → Network and sign-in**"))

    def test_another_apps_menu_and_a_wrapped_line_pass(self) -> None:
        self.assertEqual(said("in Home Assistant, Settings → **Devices & services**"), [])
        self.assertEqual(said("open Settings → Devices &"), [])
        self.assertEqual(said("**Settings → Network &"), [])
        self.assertEqual(said("Settings → Network (menu-paths: ignore)"), [])

    def test_the_tree_is_clean(self) -> None:
        self.assertEqual(menu_paths.run([], ROOT), [])


if __name__ == "__main__":
    unittest.main()
