"""GET/PUT /api/features and the help articles (api/features.py, ADMIN-UX-PLAN §16.2)."""

from __future__ import annotations

import pytest

from homeframe.features import help as help_articles
from homeframe.features import registry
from tests.conftest import AdminClient, without_session


def test_the_catalog_has_every_feature_with_its_needs(admin_client: AdminClient) -> None:
    body = admin_client.get("/api/features").json()
    reg = registry.load()
    assert {f["id"] for f in body["features"]} == set(reg.features)
    assert {d["id"] for d in body["dependencies"]} == set(reg.dependencies)
    music = next(f for f in body["features"] if f["id"] == "music_mode")
    assert music["tier"] == "optional"
    need = next(n for n in music["needs"] if "music_assistant" in n["ids"])
    assert need["required"] is True
    assert need["dependency"]["state"] in {"missing", "found"}
    assert need["explanation"]
    assert need["help"]
    # Maturity passes through: the admin's "Beta" badge and its note.
    assert music["maturity"] == "stable" and music["maturity_note"] == ""
    counts = next(f for f in body["features"] if f["id"] == "tablet_presence")
    assert counts["maturity"] == "beta"
    assert counts["maturity_note"] == reg.features["tablet_presence"].maturity_note


def test_a_fresh_install_is_opt_in(admin_client: AdminClient) -> None:
    body = admin_client.get("/api/features").json()
    assert body["migrated"] == "fresh"
    on = {f["id"] for f in body["features"] if f["enabled"]}
    assert on == {f.id for f in registry.load().features.values() if f.tier == "core"}
    # Nothing is "broken" on a house with nothing set up: only things to add.
    assert body["attention"] == []


def test_switching_a_feature_on_and_off(admin_client: AdminClient) -> None:
    admin_client.get("/api/features")
    assert admin_client.put("/api/features/chores", json={"enabled": True}).status_code == 200
    chores = next(
        f for f in admin_client.get("/api/features").json()["features"] if f["id"] == "chores"
    )
    assert chores["enabled"] is True
    admin_client.put("/api/features/chores", json={"enabled": False})
    chores = next(
        f for f in admin_client.get("/api/features").json()["features"] if f["id"] == "chores"
    )
    assert chores["enabled"] is False


def test_the_core_cannot_be_switched_off(admin_client: AdminClient) -> None:
    response = admin_client.put("/api/features/boards", json={"enabled": False})
    assert response.status_code == 409
    assert "always on" in response.json()["detail"]


def test_an_unknown_feature_is_404(admin_client: AdminClient) -> None:
    assert admin_client.put("/api/features/nope", json={"enabled": True}).status_code == 404


def test_the_catalog_is_for_admins(admin_client: AdminClient) -> None:
    with without_session(admin_client) as anonymous:
        assert anonymous.get("/api/features").status_code == 401
        assert anonymous.get("/api/help").status_code == 401


needs_help = pytest.mark.skipif(
    not help_articles.articles(), reason="no docs/help in this checkout"
)


@needs_help
def test_help_articles_are_listed_read_and_searched(admin_client: AdminClient) -> None:
    listed = admin_client.get("/api/help").json()["articles"]
    assert any(a["name"] == "music-assistant" for a in listed)
    article = admin_client.get("/api/help/music-assistant").json()
    assert article["title"].startswith("What Music Assistant adds")
    assert article["markdown"].startswith("# ")
    # The in-browser demo searches by them too (frontend/demo/shim/help.js, #396).
    assert isinstance(article["keywords"], list)
    results = admin_client.get("/api/help/search", params={"q": "music assistant token"}).json()[
        "results"
    ]
    assert results and results[0]["name"] == "music-assistant"


@needs_help
def test_help_articles_are_grouped_by_the_index_headings(admin_client: AdminClient) -> None:
    listed = admin_client.get("/api/help").json()["articles"]
    by_name = {a["name"]: a for a in listed}
    # The index is the grouping, not an article in it; every other article is listed once.
    assert "index" not in by_name
    assert len(by_name) == len(listed) == len(help_articles.articles()) - 1
    assert by_name["getting-started"]["group"] == "Start here"
    assert by_name["raspberry-pi"]["group"] == "Set up a screen"
    # In three parts: Start, Do and Look up, in that order.
    assert by_name["getting-started"]["part"] == "Start"
    assert by_name["raspberry-pi"]["part"] == "Do"
    assert by_name["server-updates"]["part"] == "Look up"
    seen = [a["part"] for a in listed if a["part"]]
    runs_of_parts = [p for i, p in enumerate(seen) if i == 0 or seen[i - 1] != p]
    assert runs_of_parts == ["Start", "Do", "Look up"]
    # In the index's order: a group's articles sit together, Start here first.
    order = [a["group"] for a in listed]
    assert order[0] == "Start here"
    runs = [g for i, g in enumerate(order) if i == 0 or order[i - 1] != g]
    assert len(runs) == len(set(runs))


@needs_help
def test_a_help_name_that_is_not_an_article_is_404(admin_client: AdminClient) -> None:
    assert admin_client.get("/api/help/no-such-article").status_code == 404
    assert admin_client.get("/api/help/..%2Fetc").status_code == 404


@needs_help
def test_every_article_a_feature_or_dependency_links_to_exists() -> None:
    reg = registry.load()
    names = set(help_articles.articles())
    for dep in reg.dependencies.values():
        assert dep.help_article in names, dep.id
    for feature in reg.features.values():
        if feature.help_article:
            assert feature.help_article in names, feature.id


def test_the_catalog_says_which_features_need_a_connection(admin_client: AdminClient) -> None:
    # #332: Settings folds a connection only optional needs name (Kroger for
    # Lists) under More connections; the server says which, not the admin.
    admin_client.get("/api/features")
    for feature in ("todo_lists", "meal_plan"):
        response = admin_client.put(f"/api/features/{feature}", json={"enabled": True})
        assert response.status_code == 200
    deps = {d["id"]: d for d in admin_client.get("/api/features").json()["dependencies"]}
    assert "todo_lists" in deps["kroger"]["used_by"]
    assert deps["kroger"]["required_by"] == []
    assert "meal_plan" in deps["mealie"]["used_by"]
    assert "meal_plan" in deps["mealie"]["required_by"]
    # Off is off: a feature that is off neither uses nor needs anything.
    admin_client.put("/api/features/meal_plan", json={"enabled": False})
    deps = {d["id"]: d for d in admin_client.get("/api/features").json()["dependencies"]}
    assert "meal_plan" not in deps["mealie"]["required_by"]


def _hydrate(body: dict) -> dict:
    """What the admin's client does with the slim form (admin/api/features.ts)."""
    by_id = {
        d["id"]: {k: v for k, v in d.items() if k not in ("used_by", "required_by")}
        for d in body["dependencies"]
    }
    for f in body["features"]:
        for n in f["needs"]:
            if "dependency_id" in n:
                n["dependency"] = by_id[n.pop("dependency_id")]
    return body


def test_the_slim_catalog_names_each_dependency_once(admin_client: AdminClient) -> None:
    import gzip

    full = admin_client.get("/api/features")
    slim = admin_client.get("/api/features?slim=true")
    body = slim.json()
    needs = [n for f in body["features"] for n in f["needs"]]
    # One or the other, never both; most needs say only an id.
    assert all(("dependency" in n) != ("dependency_id" in n) for n in needs)
    assert sum("dependency_id" in n for n in needs) > len(needs) // 2
    # Filled in from the top-level list it is the full form, exactly.
    assert _hydrate(body) == full.json()
    assert len(slim.content) < len(full.content) * 0.8
    assert len(gzip.compress(slim.content)) < len(gzip.compress(full.content))


def test_a_need_its_feature_checks_itself_is_sent_whole(
    admin_client: AdminClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from homeframe.api import features as api
    from homeframe.features.gates import NeedState

    real = api.need_state

    def differs(probe, need, deps):  # type: ignore[no-untyped-def]
        ns = real(probe, need, deps)
        if need.ids[0] == "music_assistant":
            from dataclasses import replace

            return NeedState(need, replace(ns.best, message="checked by the feature"))
        return ns

    monkeypatch.setattr(api, "need_state", differs)
    body = admin_client.get("/api/features?slim=true").json()
    music = next(f for f in body["features"] if f["id"] == "music_mode")
    need = next(n for n in music["needs"] if n["ids"][0] == "music_assistant")
    assert "dependency_id" not in need
    assert need["dependency"]["message"] == "checked by the feature"
