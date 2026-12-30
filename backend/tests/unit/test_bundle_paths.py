"""The admin's read-together lists (frontend/admin/api/bundles.ts) and the
server's allow-list (api/bundle.py ALLOWED) say the same addresses: one the
server would refuse makes the whole page's bundle fail and read each alone,
which is right but slow, and would go unnoticed."""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urlsplit

from homeframe.api.bundle import ALLOWED, MAX_PATHS

BUNDLES = Path(__file__).resolve().parents[3] / "frontend" / "admin" / "api" / "bundles.ts"


def _lists() -> dict[str, list[str]]:
    text = BUNDLES.read_text(encoding="utf-8")
    found = {}
    for name, body in re.findall(r"export const (\w+_READS) = \[(.*?)\] as const;", text, re.S):
        found[name] = re.findall(r"'([^']+)'", body)
    return found


def test_every_list_is_allowed_and_fits() -> None:
    lists = _lists()
    assert set(lists) >= {"SETTINGS_READS", "SYSTEM_READS", "CHORES_READS", "HOME_READS"}
    for name, paths in lists.items():
        assert 2 <= len(paths) <= MAX_PATHS, name
        assert len(set(paths)) == len(paths), name
        refused = [p for p in paths if urlsplit(p).path not in ALLOWED]
        assert not refused, f"{name}: {refused}"


def test_nothing_allowed_that_no_list_reads() -> None:
    read = {urlsplit(p).path for paths in _lists().values() for p in paths}
    assert ALLOWED == read
