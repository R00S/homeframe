"""The status board's words for the admin (#332, core/dependency_status.py).

Each status the server reports carries a word id (`message_id`, `fix_id`) and
its `params`, which the admin says in its own language from
frontend/src/i18n/<lang>/admin/status.json; `message` and `fix` stay the
English for an older admin and for support logs. These hold the two together:
every id the server names is in the catalog (and nothing else is), German and
Arabic say every one with the same values, and the catalog's English, filled
in, is exactly what the server says.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from homeframe.api import features as features_api
from homeframe.core import degraded_checks as checks
from homeframe.core import reprobe
from homeframe.core.dependency_status import StatusBoard, status, word
from homeframe.features import detect
from homeframe.pictures import library
from homeframe.standalone import health

ROOT = Path(__file__).resolve().parents[3]
BACKEND = ROOT / "backend/homeframe"
CATALOG = "frontend/src/i18n/{lang}/admin/status.json"


def _catalog(lang: str = "en") -> dict[str, str]:
    return json.loads((ROOT / CATALOG.format(lang=lang)).read_text())


EN = _catalog()


# --- a little of ICU MessageFormat, English only: enough for these words -------

def _split(text: str, start: int) -> int:
    """The index of the brace closing the one before `start`."""
    depth = 1
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ValueError(text)


def _value(value: Any) -> str:
    if isinstance(value, dict):
        return render(value["id"], value.get("params", {}))
    if isinstance(value, list):
        items = [_value(v) for v in value]
        return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]
    return str(value)


def _fill(message: str, params: dict[str, Any]) -> str:
    out, i = "", 0
    while i < len(message):
        if message[i] != "{":
            out += message[i]
            i += 1
            continue
        end = _split(message, i + 1)
        body = message[i + 1:end]
        if ", plural," in body:
            name, rest = body.split(", plural,", 1)
            branches = dict(re.findall(r"(\w+) \{([^{}]*)\}", rest))
            out += _fill(branches["one" if params[name] == 1 else "other"], params)
        else:
            out += _value(params[body])
        i = end + 1
    return out


def render(message_id: str, params: dict[str, Any]) -> str:
    return _fill(EN[message_id], params)


def _placeholders(message: str) -> set[str]:
    """The values a message puts in, its plural branches' own text left out."""
    found: set[str] = set()
    i = 0
    while i < len(message):
        if message[i] != "{":
            i += 1
            continue
        end = _split(message, i + 1)
        name, _, rest = message[i + 1:end].partition(",")
        found.add(name.strip())
        kind, _, branches = rest.partition(",")
        if kind.strip() in ("plural", "select"):
            j = 0
            while (start := branches.find("{", j)) != -1:
                close = _split(branches, start + 1)
                found |= _placeholders(branches[start + 1:close])
                j = close + 1
        i = end + 1
    return found


def said_right(found: Any) -> None:
    """The catalog's English, filled in, is what the server said."""
    assert found.message_id, f"{found.key}: no word id for {found.message!r}"
    assert render(found.message_id, found.params) == found.message
    if found.fix:
        assert found.fix_id, f"{found.key}: no word id for {found.fix!r}"
        assert render(found.fix_id, found.params) == found.fix


# --- the catalog and the code name the same ids --------------------------------

def _ids_in_code() -> set[str]:
    found: set[str] = set()
    for path in BACKEND.rglob("*.py"):
        text = path.read_text()
        found |= set(re.findall(r"\"(admin\.status\.[\w.]+[\w])\"", text))
        if path.name == "degraded_checks.py":
            found |= {"admin.status." + i for i in re.findall(r"S \+ \"([\w.]+)\"", text)}
        if path.name == "health.py" and path.parent.name == "standalone":
            found |= {health.W + i for i in re.findall(r"W \+ \"(\w+)\"", text)}
        if path.name == "reprobe.py":
            found |= {f"admin.status.service.{i}" for i in re.findall(r"\"(\w+Fix)\"\)", text)}
    return found


def test_every_id_the_server_names_is_in_the_catalog_and_none_is_left_over() -> None:
    named = _ids_in_code()
    assert named - set(EN) == set(), "named by the server, missing from status.json"
    assert set(EN) - named == set(), "in status.json, named by no status"


# Japanese and Chinese are machine drafts (their folders' MACHINE-TRANSLATED.md).
@pytest.mark.parametrize("lang", ["de", "ar", "ja", "zh", "zh-Hant"])
def test_every_language_says_every_status_with_the_same_values(lang: str) -> None:
    words = _catalog(lang)
    assert set(words) == set(EN)
    for key, english in EN.items():
        # A language may choose no plural where English does ("count" only picks one).
        assert _placeholders(words[key]) - {"count"} == _placeholders(english) - {"count"}, key
        assert _placeholders(words[key]) <= _placeholders(english), key
        if lang != "en" and english not in {"{name} ({maker})"}:
            assert words[key] != english, f"{lang}: {key} is still English"


# --- the board carries them --------------------------------------------------

def test_the_board_keeps_a_reports_words_and_sends_them() -> None:
    board = StatusBoard()
    board.report("immich", "degraded", "Immich is not answering (ConnectError). Screens show "
                 "the bundled pictures and uploads until it is back.",
                 message_id="admin.status.immich.down", params={"why": "ConnectError"})
    sent = board.get("immich").public()
    assert sent["message_id"] == "admin.status.immich.down"
    assert sent["params"] == {"why": "ConnectError"} and sent["fix_id"] == ""
    board.ok("immich", "Immich is answering.", message_id="admin.status.immich.ok")
    assert board.get("immich").public()["params"] == {}


def test_a_word_inside_params_is_an_id_and_its_own_params() -> None:
    assert word("admin.status.sensor.missing") == {"id": "admin.status.sensor.missing"}
    assert word("admin.status.battery.tablet", name="Hall", maker="lenovo") == {
        "id": "admin.status.battery.tablet", "params": {"name": "Hall", "maker": "lenovo"}}


def test_a_dependency_and_a_feature_problem_pass_the_words_to_the_admin() -> None:
    board = StatusBoard()
    board.report("mqtt", "degraded", "The MQTT broker is set up but not connected.",
                 message_id="admin.status.mqtt.down", fix_id="admin.status.mqtt.downFix")
    probe = SimpleNamespace(ctx=SimpleNamespace(status=board))
    found = detect._with_board(probe, detect.DependencyState("mqtt", "configured")).public()
    assert found["state"] == "not_working"
    assert found["message_id"] == "admin.status.mqtt.down"
    assert found["fix_id"] == "admin.status.mqtt.downFix" and "params" not in found

    board.check("feature.meal_plan", lambda: checks.status(
        "feature.meal_plan", "needs", "x", message_id="admin.status.mealPlan.listGone",
        params={"entity": "todo.shop"}))
    problem = features_api._board_feature(SimpleNamespace(status=board), "meal_plan")
    assert problem["message_id"] == "admin.status.mealPlan.listGone"
    assert problem["params"] == {"entity": "todo.shop"}
    feature = SimpleNamespace(id="meal_plan", name="Meal plan", help_article="")
    said = features_api._board_attention(feature, problem)["said"]
    assert said["message_id"] == "admin.status.mealPlan.listGone"
    assert said["params"] == {"entity": "todo.shop"}


# --- each report site: its English is the catalog's ---------------------------

def person(pid: str, *, where: bool = False, face: str | None = None,
           travel: str | None = None) -> SimpleNamespace:
    return SimpleNamespace(
        id=pid, display_name=pid.title(), frigate_face=face,
        where=SimpleNamespace(configured=where),
        brief=SimpleNamespace(travel_time=travel, sleep_duration=None))


def _house(people: list, *, mqtt: bool = True, face_recognition: bool | None = None,
           states: dict | None = None, registry: tuple = ()) -> SimpleNamespace:
    reg = SimpleNamespace(is_synced=True, search=lambda domains: [],
                          get_entity=lambda e: SimpleNamespace() if e in registry else None)
    return SimpleNamespace(
        people=SimpleNamespace(list=lambda: people),
        mqtt_config=SimpleNamespace(is_configured=mqtt), mqtt=SimpleNamespace(connected=mqtt),
        frigate=SimpleNamespace(face_recognition=face_recognition),
        registry=reg, states=SimpleNamespace(get=lambda e: (states or {}).get(e)))


def test_mqtt_and_the_features_that_need_it_say_the_catalogs_english() -> None:
    for configured, connected in ((False, False), (True, False), (True, True)):
        c = SimpleNamespace(mqtt_config=SimpleNamespace(is_configured=configured),
                            mqtt=SimpleNamespace(connected=connected))
        said_right(checks.mqtt_status(c))
    said_right(checks.greeting_by_name(_house(people=[person("alex", face="alex")], mqtt=False)))
    said_right(checks.greeting_by_name(
        _house(people=[person("alex", face="alex")], face_recognition=False)))
    c = _house(people=[], mqtt=False)
    c.mqtt_config = SimpleNamespace(is_configured=True)
    c.registry.search = lambda domains: [1]
    said_right(checks.intercom_by_voice(c))


def test_presence_brief_and_battery_say_the_catalogs_english() -> None:
    said_right(checks.room_presence(_house(people=[person("alex", where=True), person("sam")])))
    said_right(checks.room_presence(
        _house(people=[person("alex", where=True), person("sam"), person("robin")])))
    people = [person("alex", travel="sensor.alex_commute")]
    people[0].brief.commutes = [SimpleNamespace(name="Work", sensor="sensor.work")]
    said_right(checks.morning_brief(_house(
        people=people, registry=("sensor.alex_commute",),
        states={"sensor.alex_commute": {"state": "unavailable"}})))

    def tablet(pid: str, maker: str) -> SimpleNamespace:
        return SimpleNamespace(id=pid, name=pid.title(), battery_care="builtin", platform="android",
                               android=SimpleNamespace(charge_limit="unsupported",
                                                       manufacturer=maker))

    for panels in ([tablet("hall", "lenovo")], [tablet("hall", "lenovo"), tablet("den", "")]):
        house = SimpleNamespace(panels=SimpleNamespace(list=lambda p=panels: p))
        said_right(checks.battery_care(house))


def test_speakers_say_the_catalogs_english(monkeypatch: pytest.MonkeyPatch) -> None:
    def ctx(hosts: str) -> SimpleNamespace:
        settings = SimpleNamespace(port=8080, allowed_hosts_list=hosts.split(","))
        registry = SimpleNamespace(is_synced=True, search=lambda domains: [1])
        return SimpleNamespace(settings=settings, registry=registry)

    monkeypatch.setattr(checks, "_lan_address", lambda: "192.0.2.7")
    said_right(checks.speakers_status(ctx("homeframe.example.com")))
    said_right(checks.speakers_status(ctx("homeframe.example.com,192.0.2.7:8080")))


def test_a_service_reprobe_and_immich_say_the_catalogs_english() -> None:
    board = StatusBoard()
    c = SimpleNamespace(status=board)
    reprobe._note(c, "frigate", {"ok": False, "error": "Could not reach it"}, "Frigate", "frigate",
                  "Check that Frigate is running and its address in Connections.", "frigateFix")
    said_right(board.get("frigate"))
    reprobe._note(c, "frigate", {"ok": False}, "Frigate", "frigate",
                  "Check that Frigate is running and its address in Connections.", "frigateFix")
    said_right(board.get("frigate"))
    reprobe._note(c, "frigate", {"ok": True}, "Frigate", "frigate", "", "frigateFix")
    said_right(board.get("frigate"))

    library.note_probe(board, {"ok": False})
    said_right(board.get("immich"))
    library.note_probe(board, {"ok": True})
    said_right(board.get("immich"))
    library.note_probe(board, {"ok": False, "error": "401 Unauthorized"})
    found = board.get("immich")
    assert found.message == "401 Unauthorized", "a library's error as it came"
    assert found.message_id == ""


def test_the_camera_rules_status_carries_its_word() -> None:
    from homeframe.rules.camera import CameraRules

    rules = CameraRules.__new__(CameraRules)
    rules._ctx = SimpleNamespace(frigate_config=SimpleNamespace(is_configured=False))
    found = rules.status()
    assert render(found["message_id"], found.get("params", {})) == found["message"]


def test_a_connection_with_nothing_added_says_the_catalogs_english() -> None:
    item = health.Connection(id="todoist", kind="todoist", name="Todoist", state="needs",
                             message="Connected, with no list linked yet.",
                             fix="Link a list under Settings, Calendars & weather.",
                             message_id=health.W + "noList", fix_id=health.W + "linkList")
    said_right(item.status())
    assert item.public()["message_id"] == health.W + "noList"
    assert status("x", "ok").public()["params"] == {}
