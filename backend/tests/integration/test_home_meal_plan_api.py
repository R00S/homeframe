"""The household's own meal plan (#398, mealie/home_plan.py, api/mealplan.py).

What matters: it is off until somebody plans a dish, and planning one turns it
on; the screens then read it through Mealie's routes, in Mealie's shapes, as
`source: "home"`; a recipe link is a web address or nothing; a Mealie that is
connected wins; and only an admin writes it.
"""

from __future__ import annotations

import pytest

from homeframe.mealie import home_plan
from homeframe.mealie.boards import without_mealie
from tests.conftest import AdminClient, without_session

TOKEN = "eyJhbGciOi.not-a-real-one.signature"  # noqa: S105 - a fake, on purpose
TODAY = "2026-11-02"


class FakeMealie:
    def __init__(self) -> None:
        self.asked: list[tuple[str, str]] = []

    async def mealplans(self, start, end):
        self.asked.append((start, end))
        return {
            "items": [{"id": "m", "date": start, "entryType": "dinner", "title": "Mealie's chili"}]
        }


@pytest.fixture
def mealie(app):
    fake = FakeMealie()
    app.state.ctx.mealie = fake
    return fake


def plan(client: AdminClient, day: str, title: str, url: str = ""):
    return client.put(
        f"/api/mealie/home-plan/{day}", params={"today": TODAY}, json={"title": title, "url": url}
    )


def test_off_until_a_dish_is_planned_and_on_once_one_is(admin_client: AdminClient, mealie) -> None:
    assert admin_client.get("/api/mealie/mealplan", params={"start": TODAY}).json() == {
        "available": False
    }
    shown = admin_client.get("/api/mealie/home-plan", params={"start": TODAY}).json()
    assert shown["enabled"] is False and shown["mealie"] is False
    assert len(shown["days"]) == 14 and shown["days"][0] == {"date": TODAY, "title": "", "url": ""}

    saved = plan(admin_client, "2026-11-03", "  Tacos   night ", "https://recipes.example/tacos")
    assert saved.status_code == 200, saved.text
    assert saved.json() == {
        "date": "2026-11-03",
        "title": "Tacos night",
        "url": "https://recipes.example/tacos",
        "enabled": True,
    }
    features = {f["id"]: f for f in admin_client.get("/api/features").json()["features"]}
    assert features[home_plan.FEATURE]["enabled"] is True

    week = admin_client.get("/api/mealie/mealplan", params={"start": TODAY}).json()
    assert week["available"] is True and week["source"] == "home"
    assert week["slots"] == ["dinner"]
    assert len(week["days"]) == 7 and week["days"][0]["meals"] == []
    dish = week["days"][1]["meals"][0]
    assert dish["title"] == "Tacos night" and dish["slot"] == "dinner"
    assert dish["url"] == "https://recipes.example/tacos" and dish["recipe"] is None
    tonight = admin_client.get("/api/mealie/tonight", params={"date": "2026-11-03"}).json()
    assert tonight == {"available": True, "dinner": dish}
    assert admin_client.get("/api/mealie/tonight", params={"date": TODAY}).json() == {
        "available": True,
        "dinner": None,
    }
    assert mealie.asked == [], "Mealie is never asked"


def test_clearing_a_day_and_switching_it_off(admin_client: AdminClient, mealie) -> None:
    plan(admin_client, "2026-11-03", "Soup")
    plan(admin_client, "2026-11-04", "Pizza")
    assert plan(admin_client, "2026-11-03", "").json()["title"] == ""
    days = admin_client.get("/api/mealie/home-plan", params={"start": TODAY}).json()["days"]
    assert [d["title"] for d in days[:3]] == ["", "", "Pizza"]
    off = admin_client.put(f"/api/features/{home_plan.FEATURE}", json={"enabled": False})
    assert off.status_code == 200
    assert admin_client.get("/api/mealie/mealplan", params={"start": TODAY}).json() == {
        "available": False
    }
    # Kept while off; planning again turns it back on.
    assert (
        admin_client.get("/api/mealie/home-plan", params={"start": TODAY}).json()["days"][2][
            "title"
        ]
        == "Pizza"
    )
    assert plan(admin_client, "2026-11-05", "Curry").json()["enabled"] is True


@pytest.mark.parametrize(
    "url", ["javascript:alert(1)", "recipes.example/tacos", "https://", "https://a b.example"]
)
def test_a_recipe_link_is_a_web_address(admin_client: AdminClient, mealie, url: str) -> None:
    response = plan(admin_client, "2026-11-03", "Tacos", url)
    assert response.status_code == 422
    assert (
        admin_client.get("/api/mealie/home-plan", params={"start": TODAY}).json()["enabled"]
        is False
    )


def test_a_day_too_far_away_or_a_name_too_long_is_refused(
    admin_client: AdminClient, mealie
) -> None:
    assert plan(admin_client, "2028-01-01", "Tacos").status_code == 422
    assert plan(admin_client, "2026-01-01", "Tacos").status_code == 422
    assert plan(admin_client, "2026-11-03", "x" * 121).status_code == 422
    assert plan(admin_client, "not-a-day", "Tacos").status_code == 422


def test_mealie_connected_wins(admin_client: AdminClient, mealie) -> None:
    plan(admin_client, "2026-11-02", "Tacos")
    admin_client.put(
        "/api/mealie/config", json={"base_url": "https://recipes.example", "token": TOKEN}
    )
    week = admin_client.get("/api/mealie/mealplan", params={"start": TODAY}).json()
    assert "source" not in week
    assert week["days"][0]["meals"][0]["title"] == "Mealie's chili"
    assert admin_client.get("/api/mealie/home-plan").json()["mealie"] is True


def test_only_an_admin_writes_it(admin_client: AdminClient, mealie) -> None:
    with without_session(admin_client) as anon:
        assert plan(anon, "2026-11-03", "Tacos").status_code in (401, 403)
        assert anon.get("/api/mealie/home-plan").status_code in (401, 403)


def test_the_screens_menu_keeps_meals_for_the_households_plan() -> None:
    board = {"pages": [{"widgets": [{"type": "window", "config": {"menu_hide": ["chores"]}}]}]}
    hidden = lambda record: record["pages"][0]["widgets"][0]["config"]["menu_hide"]  # noqa: E731
    assert hidden(without_mealie(board)) == ["chores", "recipes", "meals"]
    assert hidden(without_mealie(board, keep=("meals",))) == ["chores", "recipes"]


def test_days_long_past_are_let_go(tmp_path) -> None:
    from datetime import date

    from homeframe.storage.json_store import JsonStore

    class Ctx:
        store = JsonStore(tmp_path)

    kept = home_plan.HomePlan(Ctx())
    kept.set_day(date(2026, 9, 1), "Old soup", today=date(2026, 9, 2))
    kept.set_day(date(2026, 11, 3), "Tacos", today=date(2026, 11, 2))
    assert [e["title"] for e in kept.entries(date(2026, 1, 1), date(2026, 12, 31))] == ["Tacos"]
