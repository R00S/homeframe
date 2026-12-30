"""Several reads in one request (core/batch.py, runtime/api.js getJson).

Each read in a batch is answered exactly as it would be on its own, with the
page's own rights: the same status and the same body, a refusal included.
"""

from __future__ import annotations

import json

import pytest

from homeframe.core.batch import MAX_ITEMS, _line
from tests.conftest import AdminClient, without_session


def _lines(response) -> dict[int, dict]:
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("application/x-ndjson")
    assert response.headers["cache-control"] == "no-store"
    out = {}
    for line in response.text.splitlines():
        if line.strip():
            item = json.loads(line)
            out[item["i"]] = item
    return out


def test_each_read_is_answered_as_it_would_be_on_its_own(admin_client: AdminClient) -> None:
    paths = ["/api/dashboards", "/api/panels", "/api/messages/here", "/api/nothing-here"]
    got = _lines(admin_client.get("/api/batch", params=[("p", p) for p in paths]))
    assert sorted(got) == [0, 1, 2, 3]
    for index, path in enumerate(paths):
        alone = admin_client.get(path)
        assert got[index]["s"] == alone.status_code, path
        assert got[index]["b"] == alone.json(), path


def test_a_query_rides_with_its_read(admin_client: AdminClient) -> None:
    path = "/api/dashboards?x=1&y=a%20b"
    got = _lines(admin_client.get("/api/batch", params={"p": path}))
    assert got[0]["s"] == 200
    assert got[0]["b"] == admin_client.get(path).json()


def test_a_read_the_page_may_not_make_is_refused_as_it_would_be(admin_client: AdminClient) -> None:
    with without_session(admin_client) as anonymous:
        alone = anonymous.get("/api/panels")
        got = _lines(anonymous.get("/api/batch", params={"p": "/api/panels"}))
    assert alone.status_code in (401, 403)
    assert got[0]["s"] == alone.status_code
    assert got[0]["b"] == alone.json()


def test_gzip_still_reads_line_by_line(admin_client: AdminClient) -> None:
    response = admin_client.get(
        "/api/batch",
        params=[("p", "/api/dashboards"), ("p", "/api/panels")],
        headers={"Accept-Encoding": "gzip"},
    )
    assert response.headers.get("content-encoding") == "gzip"
    assert sorted(_lines(response)) == [0, 1]


@pytest.mark.parametrize(
    "items",
    [
        [],
        ["/pages/favicon.svg"],
        ["/api/batch?p=/api/panels"],
        ["/api/../pages/x"],
        ["/api/%2e%2e/pages/x"],
        ["//api/panels"],
        ["/api/panels#x"],
        ["/api/a b"],
        ["/api/panels"] * (MAX_ITEMS + 1),
    ],
)
def test_only_api_reads_and_not_too_many(admin_client: AdminClient, items: list[str]) -> None:
    response = admin_client.get("/api/batch", params=[("p", p) for p in items])
    assert response.status_code == 400


def test_only_a_read(admin_client: AdminClient) -> None:
    assert admin_client.post("/api/batch", params={"p": "/api/panels"}).status_code == 405


def test_what_a_line_cannot_carry_is_fetched_on_its_own() -> None:
    json_type = [(b"content-type", b"application/json")]
    assert json.loads(_line(0, 200, json_type, b'{"a":\n1}')) == {"i": 0, "s": 200, "b": {"a": 1}}
    assert json.loads(_line(1, 204, [], b"")) == {"i": 1, "s": 204, "b": None}
    # Not JSON, a redirect, a cookie the batch's headers cannot carry, no answer at all.
    assert json.loads(_line(2, 200, [(b"content-type", b"image/jpeg")], b"\xff\xd8")) == {
        "i": 2,
        "x": 1,
    }
    assert json.loads(_line(3, 307, [(b"location", b"/x")], b"")) == {"i": 3, "x": 1}
    assert json.loads(_line(4, 200, [*json_type, (b"set-cookie", b"a=b")], b"{}")) == {
        "i": 4,
        "x": 1,
    }
    assert json.loads(_line(5, None, [], None)) == {"i": 5, "x": 1}
