"""A person signed in where the API refuses them gets a page (#385).

Add a person, leave their board on "choose later", scan the invite: the phone
opened on `{"detail":"A panel device token is required"}`, and `/` and
`/admin` said `{"detail":"Admin role required"}`. A browser gets a page that
says they are signed in and what happens next, with their account; a program
asking for JSON still gets the JSON."""

from __future__ import annotations

from tests.conftest import AdminClient, without_session
from tests.doubles.boards import window_board
from tests.doubles.html_scripts import scripts
from tests.integration.test_enroll import VIEWER, VIEWER_NAME, create_viewer, mint, redeem

HTML = {"Accept": "text/html,application/xhtml+xml"}
JSON = {"Accept": "application/json"}
PASSWORD = "chosen-on-the-phone-1"


def _enrolled(admin_client: AdminClient):
    create_viewer(admin_client)
    code, _path, _body = mint(admin_client)
    assert redeem(admin_client, code).status_code == 200


def test_no_board_yet_is_a_page_that_says_so_and_looks_again(admin_client: AdminClient) -> None:
    create_viewer(admin_client)
    code, _path, _body = mint(admin_client)
    with without_session(admin_client) as phone:
        assert phone.post("/api/auth/enroll", json={
            "code": code, "password": "chosen-on-the-phone-1",
        }).json()["landing"] == "/panel"
        for path in ("/panel", "/admin", "/"):
            page = phone.get(path, headers=HTML)
            assert page.status_code == 403, path
            assert page.headers["content-type"].startswith("text/html"), path
            assert f"<strong>{VIEWER_NAME}</strong>" in page.text, path
            assert 'href="/account"' in page.text, path
        panel = phone.get("/panel", headers=HTML).text
        assert 'id="no-board" hidden' not in panel and 'id="no-board"' in panel
        assert 'content="30;url=/panel"' in panel
        assert all("src" in s for s in scripts(panel))
        # A program keeps its answers.
        assert phone.get("/panel", headers=JSON).status_code == 401
        refused = phone.get("/admin", headers=JSON)
        assert refused.status_code == 403
        assert refused.json() == {"detail": "Admin role required"}


def test_with_a_board_the_admin_page_points_at_it(admin_client: AdminClient) -> None:
    admin_client.put("/api/dashboards/phone", json=window_board("phone"))
    admin_client.post("/api/dashboards/phone/publish", params={"force": True})
    _enrolled(admin_client)
    linked = admin_client.patch(f"/api/users/{VIEWER}", json={"dashboard_id": "phone"})
    assert linked.status_code == 200, linked.text
    with without_session(admin_client) as phone:
        phone.post("/api/auth/login", json={"username": VIEWER, "password": PASSWORD})
        page = phone.get("/admin", headers=HTML).text
        assert 'id="not-admin"' in page and 'id="not-admin" hidden' not in page
        assert 'id="board" href="/panel"' in page and 'href="/panel" hidden' not in page
        assert "http-equiv" not in page
        assert phone.get("/panel", headers=HTML, follow_redirects=False).status_code == 303


def test_the_account_page_is_anyone_s_and_signed_out_is_sent_to_sign_in(
    admin_client: AdminClient,
) -> None:
    _enrolled(admin_client)
    with without_session(admin_client) as phone:
        away = phone.get("/account", headers=HTML, follow_redirects=False)
        assert away.status_code == 307 and away.headers["location"] == "/login?next=/account"
        assert phone.get("/account", headers=JSON).status_code == 401
        phone.post("/api/auth/login", json={"username": VIEWER, "password": PASSWORD})
        page = phone.get("/account", headers=HTML)
        assert page.status_code == 200
        assert f"<strong>{VIEWER_NAME}</strong>" in page.text
        assert f'value="{VIEWER}"' in page.text
        assert "/pages/account.js" in page.text
    assert admin_client.get("/account", headers=HTML).status_code == 200


def test_a_person_s_own_language_is_the_page_s(admin_client: AdminClient) -> None:
    _enrolled(admin_client)
    with without_session(admin_client) as phone:
        phone.post("/api/auth/login", json={"username": VIEWER, "password": PASSWORD})
        csrf = phone.cookies.get("hadash_csrf")
        assert phone.put("/api/auth/me/locale", json={"locale": "de-DE"},
                         headers={"X-CSRF-Token": csrf}).status_code == 200
        page = phone.get("/panel", headers=HTML).text
        assert 'lang="de"' in page and "Dein Konto" in page
