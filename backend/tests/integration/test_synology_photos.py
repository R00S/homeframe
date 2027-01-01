"""Synology Photos as a picture source (pictures/synology.py), against a stand-in
NAS whose answers are recorded from Synology's API references
(tests/doubles/fake_synology.py): no real NAS has been asked."""

from __future__ import annotations

import pytest
from PIL import Image

from homeframe.integrations.model import Memory
from homeframe.integrations.services import SynologyPhotos
from homeframe.pictures import library, remote, synology
from tests.doubles.fake_synology import ACCOUNT, BASE, PASSWORD, FakeSynology


@pytest.fixture(autouse=True)
def tv_data(tmp_path, monkeypatch):
    monkeypatch.setenv("HOMEFRAME_TV_DATA", str(tmp_path / "tv"))
    remote._index.clear()
    remote._albums.clear()
    synology._sessions.clear()


@pytest.fixture
def nas(app, monkeypatch) -> FakeSynology:
    stand_in = FakeSynology()
    monkeypatch.setattr(synology, "transport", stand_in.transport())
    return stand_in


def connect(admin_client, **over):
    body = {"base_url": f"{BASE}/photo", "account": ACCOUNT, "password": PASSWORD, **over}
    return admin_client.post("/api/pictures/synology", json=body)


def test_nothing_is_asked_of_a_nas_until_one_is_connected(admin_client, nas) -> None:
    assert admin_client.get("/api/pictures/synology").json() == {
        "configured": False, "base_url": "", "account": "", "verified": False,
        "has_password": False,
    }
    assert admin_client.get("/api/pictures/synology/albums").json() == {"albums": [], "error": ""}
    assert nas.requests == []


def test_connecting_signs_in_and_never_gives_the_password_back(admin_client, nas, app) -> None:
    answer = connect(admin_client).json()
    assert answer["ok"] is True and answer["albums"] == 2
    assert answer["connection"] == {"configured": True, "base_url": BASE, "account": ACCOUNT,
                                    "verified": True, "has_password": True}
    login = nas.calls("SYNO.API.Auth")[0]
    assert login["passwd"] == PASSWORD and login["method"] == "login"
    # The password goes in the body, never in an address; and only to the NAS.
    assert all(PASSWORD not in str(r.url) for r in nas.requests)
    assert {r.url.host for r in nas.requests} == {"nas.test"}
    shown = admin_client.get("/api/pictures/synology").text
    assert PASSWORD not in shown
    assert app.state.ctx.secrets.get(synology.PASSWORD) == PASSWORD
    # Saving again without a password keeps the stored one.
    again = connect(admin_client, password=None).json()
    assert again["ok"] is True


@pytest.mark.parametrize(("code", "words"), [
    (400, "refused the account name or password"),
    (403, "2-step verification"),
    (407, "blocked this server"),
])
def test_a_refused_sign_in_says_why_in_plain_words(admin_client, nas, code, words) -> None:
    nas.login_error = code
    answer = connect(admin_client).json()
    assert answer["ok"] is False and words in answer["error"]
    assert answer["connection"]["verified"] is False


def test_a_nas_that_does_not_answer_is_said(admin_client, nas) -> None:
    nas.down = True
    answer = connect(admin_client).json()
    assert answer["ok"] is False and "Could not reach Synology" in answer["error"]


def test_an_address_that_is_not_one_is_refused(admin_client, nas) -> None:
    assert connect(admin_client, base_url="ftp://nas").status_code == 422
    assert nas.requests == []


def test_the_admin_lists_the_albums_to_pick_from(admin_client, nas) -> None:
    connect(admin_client)
    assert admin_client.get("/api/pictures/synology/albums").json() == {"albums": [
        {"id": "7", "name": "Family frame", "count": 3},
        {"id": "9", "name": "Trips", "count": 0},
    ], "error": ""}


def _album(admin_client, source: str, name: str = "Synology") -> str:
    made = admin_client.post("/api/tv-hub/albums", json={"name": name, "kind": "synology",
                                                          "source": source})
    assert made.status_code == 200, made.text
    return made.json()["id"]


def test_an_album_needs_a_connection_and_a_source_it_understands(admin_client, nas) -> None:
    refused = admin_client.post("/api/tv-hub/albums", json={"name": "S", "kind": "synology",
                                                             "source": "album:7"})
    assert refused.status_code == 422 and "Connect Synology Photos" in refused.text
    connect(admin_client)
    for source in ("album:", "album:../7", "everything", ""):
        bad = admin_client.post("/api/tv-hub/albums", json={"name": "S", "kind": "synology",
                                                             "source": source})
        assert bad.status_code == 422, source


async def test_an_album_shows_its_photos_and_live_photos_not_its_videos(admin_client, nas) -> None:
    connect(admin_client)
    album_id = _album(admin_client, "album:7")
    refs = await library.album_items([album_id])
    assert len(refs) == 3 and all(ref.startswith("r/") for ref in refs)
    listed = nas.calls("SYNO.Foto.Browse.Item")[-1]
    assert listed["album_id"] == "7" and listed["additional"] == '["thumbnail"]'

    heic, live, jpeg = (ref[2:] for ref in refs)
    # The iPhone photo: its original, a HEIC, decoded here and kept upright.
    path = await remote.image_path(heic)
    assert path and path.endswith(".webp")
    with Image.open(path) as image:
        assert image.size == (32, 64)
    download = nas.calls("SYNO.Foto.Download")[-1]
    assert download["unit_id"] == "[101]" and download["cache_key"] == "101_1710408500"
    # A Live Photo: Synology's own picture of it, never the picture-and-film original.
    asked = len(nas.calls("SYNO.Foto.Download"))
    assert await remote.image_path(live)
    assert len(nas.calls("SYNO.Foto.Download")) == asked
    assert nas.calls("SYNO.Foto.Thumbnail")[-1]["size"] == "xl"
    assert await remote.image_path(jpeg)
    # Kept: asked again, the NAS is not.
    before = len(nas.requests)
    assert await remote.image_path(heic) == path
    assert len(nas.requests) == before


async def test_an_original_that_will_not_come_falls_back_to_synology_s_picture(admin_client,
                                                                               nas) -> None:
    connect(admin_client)
    refs = await library.album_items([_album(admin_client, "album:7")])
    nas.no_original = True
    path = await remote.image_path(refs[0][2:])
    assert path
    with Image.open(path) as image:
        assert image.size == (48, 64)


async def test_the_shared_and_personal_spaces_are_read_with_their_own_apis(admin_client,
                                                                          nas) -> None:
    connect(admin_client)
    shared = await library.album_items([_album(admin_client, "shared")])
    assert len(shared) == 2
    assert nas.calls("SYNO.FotoTeam.Browse.Item")
    assert await remote.image_path(shared[0][2:])
    assert nas.calls("SYNO.FotoTeam.Download")[-1]["unit_id"] == "[301]"
    personal = await library.album_items([_album(admin_client, "personal")])
    assert len(personal) == 1
    assert "album_id" not in nas.calls("SYNO.Foto.Browse.Item")[-1]


async def test_an_ended_session_signs_in_again_once(admin_client, nas) -> None:
    connect(admin_client)
    logins = len(nas.calls("SYNO.API.Auth"))
    nas.expire = True
    refs = await library.album_items([_album(admin_client, "album:7")])
    assert len(refs) == 3
    assert len(nas.calls("SYNO.API.Auth")) == logins + 1


async def test_a_nas_that_goes_away_keeps_the_photos_already_kept(admin_client, nas, app) -> None:
    connect(admin_client)
    album_id = _album(admin_client, "album:7")
    refs = await library.album_items([album_id])
    path = await remote.image_path(refs[0][2:])
    nas.down = True
    assert await remote.read_now({"id": album_id, "kind": "synology", "source": "album:7"})
    assert remote.cached_keys(album_id) == [ref[2:] for ref in refs]
    assert await remote.image_path(refs[0][2:]) == path
    # Integrations says so, without the password.
    status = SynologyPhotos().integration_status(app.state.ctx, Memory())
    assert status.state == "problem"
    assert PASSWORD not in str(status)


def test_forgetting_drops_the_password(admin_client, nas, app) -> None:
    connect(admin_client)
    assert admin_client.delete("/api/pictures/synology").json() == {"ok": True}
    assert app.state.ctx.secrets.get(synology.PASSWORD) is None
    assert admin_client.get("/api/pictures/synology").json()["configured"] is False


def test_the_feature_registry_knows_it(admin_client, nas) -> None:
    from homeframe.features import registry

    reg = registry.load()
    assert reg.features["synology_albums"].tier == "optional"
    assert "synology_photos" in reg.dependencies
