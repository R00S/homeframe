"""The wrong-PIN setting and a screen's Unlock (api/pin_lockout.py, api/panels.py)."""

from __future__ import annotations

from tests.conftest import AdminClient


def test_the_setting_is_read_saved_checked_and_used(admin_client: AdminClient) -> None:
    assert admin_client.get("/api/admin/pin-lockout").json() == {
        "enabled": True, "tries": 5, "minutes": 15}
    saved = admin_client.put("/api/admin/pin-lockout",
                             json={"enabled": True, "tries": 3, "minutes": 60})
    assert saved.status_code == 200
    assert admin_client.get("/api/admin/pin-lockout").json()["minutes"] == 60
    assert admin_client.put("/api/admin/pin-lockout",
                            json={"enabled": True, "tries": 3, "minutes": 2000}).status_code == 422
    # The count reads it at the next wrong PIN.
    tries = admin_client.raw.app.state.ctx.services.pin_tries
    for _ in range(2):
        assert tries.failed("panel:hall") == 0
    assert 3500 < tries.failed("panel:hall") <= 3600


def test_a_screens_page_says_its_wait_and_unlock_ends_it(admin_client: AdminClient) -> None:
    made = admin_client.post("/api/panels", json={"id": "hall", "name": "Hall"})
    assert made.status_code in (200, 201)
    tries = admin_client.raw.app.state.ctx.services.pin_tries
    for _ in range(5):
        tries.failed("panel:hall")
    assert admin_client.get("/api/panels/hall/screen").json()["pin_locked_for"] > 0
    unlocked = admin_client.delete("/api/panels/hall/pin-lock")
    assert unlocked.status_code == 200 and unlocked.json()["pin_locked_for"] == 0
    assert tries.locked_for("panel:hall") == 0
    assert any(e["action"] == "panel.pin_unlock"
               for e in admin_client.raw.app.state.ctx.audit.tail(20))
    assert admin_client.delete("/api/panels/nowhere/pin-lock").status_code == 404
