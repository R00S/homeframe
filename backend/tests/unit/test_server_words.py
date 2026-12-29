"""What the server says beside the status board, in the admin's language (#332).

A screen's status line (core/screen_status.py), a rule's reasons
(rules/engine.py, rules/camera.py) and each TV's update result
(tv/deploy.py) carry their English, for an older admin and the logs, and a
word id with its values, which the admin says from
frontend/src/i18n/<lang>/admin/<group>.json. These hold the code and the
catalogs together: every id the server names is in English's catalog,
German and Arabic say every one with the same values, and English's,
filled in, is what the server said (the sentences themselves are checked
where they are made: test_screen_status.py, test_camera_rule.py,
test_rule_shapes.py, and below).
"""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import pytest

from homeframe.core.said import Said, and_list
from homeframe.rules.history import RuleHistory
from homeframe.tv import deploy
from homeframe.tv import store as db
from tests.doubles.icu_en import catalog, placeholders, says_its_english

BACKEND = Path(__file__).resolve().parents[2] / "homeframe"

#: group -> (its ids' prefix, the files that name them, how a file names one)
GROUPS = {
    "screenStatus": ("admin.screenStatus.", ["core/screen_status.py"],
                     r"_say\(\s*(?:f?\"(?:[^\"\\]|\\.)*\"\s*)+,\s*\"([\w.]+)\""),
    "engine": ("admin.engine.reason.", ["rules/engine.py", "rules/camera.py"],
               r"R \+ \"([\w.]+)\""),
    "tvs": ("admin.tvs.result.", ["tv/deploy.py"],
            r"(?<![\w.])_result\([^\n]*?\"(\w+)\"(?:,|\))"),
}


def _named(group: str) -> set[str]:
    prefix, files, pattern = GROUPS[group]
    found: set[str] = set()
    for name in files:
        text = (BACKEND / name).read_text()
        found |= {prefix + i for i in re.findall(pattern, text)}
    return found


def test_the_patterns_find_the_ids() -> None:
    # A pattern that finds nothing would make the checks below pass on nothing.
    assert "admin.screenStatus.tv.watching" in _named("screenStatus")
    assert "admin.screenStatus.monitor.onMany" in _named("screenStatus")
    assert "admin.engine.reason.camera.shownAnd" in _named("engine")
    assert "admin.engine.reason.reached" in _named("engine")
    assert {"admin.tvs.result.store", "admin.tvs.result.failed"} <= _named("tvs")


@pytest.mark.parametrize("group", sorted(GROUPS))
def test_every_id_the_server_names_is_in_english(group: str) -> None:
    assert _named(group) - set(catalog(group)) == set()


def test_no_server_word_is_left_over() -> None:
    # The screen status's state words are named by state, and the admin's own
    # ("Checking…", the seen sentences with their time, a result's line).
    admin_own = {
        "admin.screenStatus.unavailable", "admin.screenStatus.checking",
        "admin.screenStatus.seen.lastSeen", "admin.screenStatus.seen.checkedInAt",
        "admin.tvs.result.line",
    } | {f"admin.screenStatus.state.{state}"
         for state in ("working", "asleep", "offline", "attention", "setup")}
    for group, (prefix, _files, _pattern) in GROUPS.items():
        words = {key for key in catalog(group) if key.startswith(prefix)}
        assert words - _named(group) - admin_own == set(), group


@pytest.mark.parametrize("lang", ["de", "ar"])
@pytest.mark.parametrize("group", sorted(GROUPS))
def test_german_and_arabic_say_every_server_word_with_the_same_values(
    group: str, lang: str
) -> None:
    prefix = GROUPS[group][0]
    english = {k: v for k, v in catalog(group).items() if k.startswith(prefix)}
    words = catalog(group, lang)
    assert set(english) - set(words) == set()
    same = {"admin.engine.reason.rooms", "admin.engine.reason.house",
            "admin.engine.reason.how.frigate", "admin.tvs.result.line",
            "admin.screenStatus.state.offline"}
    for key, text in english.items():
        # A language may need no plural where English has one ("count" only picks).
        assert placeholders(words[key]) - {"count"} == placeholders(text) - {"count"}, key
        if key not in same:
            assert words[key] != text, f"{lang}: {key} is still English"


# --- a rule's reasons -------------------------------------------------------------


def test_a_said_reason_is_kept_with_its_words_and_a_plain_one_as_before() -> None:
    history = RuleHistory(clock=lambda: 1.0)
    how = Said("Frigate's score (AI unavailable)", "admin.engine.reason.how.scoreBecause",
               why=Said("AI unavailable", "admin.engine.reason.why.unavailable"))
    where = Said(and_list(["Lounge", "Kitchen", "Den"]), "admin.engine.reason.rooms",
                 rooms=["Lounge", "Kitchen", "Den"])
    reason = Said(f"shown in {where}, confirmed by {how}", "admin.engine.reason.camera.shown",
                  where=where, how=how)
    entry = history.record("r", "fired", reason, rooms=["lounge"])
    assert entry["reason"] == (
        "shown in Lounge, Kitchen and Den, confirmed by Frigate's score (AI unavailable)")
    assert type(entry["reason"]) is str
    assert entry["reason_id"] == "admin.engine.reason.camera.shown"
    assert entry["params"]["how"] == {
        "id": "admin.engine.reason.how.scoreBecause",
        "params": {"why": {"id": "admin.engine.reason.why.unavailable"}},
    }
    says_its_english("engine", entry["reason"], entry["reason_id"], entry["params"])
    json.dumps(entry)
    # A reason given as plain text (a plugin, an older caller) is as it was.
    plain = history.record("r", "skipped", "something else")
    assert "reason_id" not in plain and plain["reason"] == "something else"


@pytest.mark.parametrize("delivered", [1, 3])
def test_reached_says_its_count(delivered: int) -> None:
    screens = "screen" if delivered == 1 else "screens"
    says_its_english("engine", f"reached {delivered} {screens}", "admin.engine.reason.reached",
                     {"count": delivered})


# --- each TV's update result ----------------------------------------------------------


@pytest.fixture
def five_tvs(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    for tv_id, state in (("den", {"distribution": "amazon"}), ("office", {"platform": "tvos"}),
                         ("living", {}), ("garage", {}), ("hall", {})):
        db.x(
            "insert into tvs (id, room, name, token_hash, config, created, last_ip, state) "
            "values (?,?,?,?,?,?,?,?)",
            tv_id, tv_id, tv_id.title(), "x" + tv_id, "{}", 1.0, "192.0.2.20", json.dumps(state),
        )
    return db


def test_every_tvs_result_says_its_words(five_tvs, monkeypatch) -> None:
    from homeframe.core.errors import Conflict

    async def install(tv_id, _body):
        if tv_id == "garage":
            raise Conflict("ADB said: device offline")
        if tv_id == "hall":
            return {"migrated": True, "token_handover": {"confirmed": False}}
        return {"token_handover": {"confirmed": True}}

    monkeypatch.setattr(deploy, "deploy", install)
    out = asyncio.run(deploy.deploy_all())
    assert out["results"] == {
        "den": "updated by the Amazon Appstore",
        "office": "updated on the Apple TV",
        "living": "updated",
        "garage": "failed: ADB said: device offline",
        "hall": "moved to the new TV app (not back with its new token yet; still on the old one)",
    }
    assert out["outcomes"]["den"] == {"id": "admin.tvs.result.store", "params": {"store": "amazon"}}
    assert out["outcomes"]["garage"]["params"] == {"detail": "ADB said: device offline"}
    for room, english in out["results"].items():
        word = out["outcomes"][room]
        says_its_english("tvs", english, word["id"], word.get("params"))
