"""The board's page preloads the faces of the theme the screen wears
(api/runtime.py `font_preloads`, frontend/tools/runtime-chunks.js
`fontManifest`): asked for with the page, not once text set in them is laid out."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from homeframe.core.logging import configure_logging
from homeframe.core.settings import Settings
from tests.conftest import AdminClient
from tests.doubles.boards import window_board
from tests.integration.test_send_page import SHELL

FILES = {
    "plus-jakarta-sans": "assets/runtime-Jakarta1.woff2",
    "geist": "assets/runtime-Geist123.woff2",
    "geist-mono": "assets/runtime-GeistMo1.woff2",
    "newsreader": "assets/runtime-Newsrea1.woff2",
    "atkinson-hyperlegible-next": "assets/runtime-Atkinso1.woff2",
    "fredoka": "assets/runtime-Fredoka1.woff2",
    "cormorant-garamond": "assets/runtime-Cormora1.woff2",
}


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    runtime = tmp_path / "runtime"
    runtime.mkdir()
    (runtime / "index.html").write_text(SHELL, encoding="utf-8")
    (runtime / "fonts.json").write_text(json.dumps(FILES), encoding="utf-8")
    s = Settings(data_dir=tmp_path, runtime_dir=runtime)
    configure_logging(s)
    return s


def _published(admin: AdminClient) -> None:
    assert admin.put(
        "/api/dashboards/kitchen-window", json=window_board("kitchen-window")
    ).status_code in (200, 201)
    assert (
        admin.post("/api/dashboards/kitchen-window/publish", params={"force": True}).status_code
        == 200
    )


def _preloaded(html: str) -> list[str]:
    return re.findall(
        r'<link rel="preload" as="font" type="font/woff2" crossorigin href="/(assets/[^"]+)">', html
    )


def test_the_page_preloads_the_faces_of_the_theme_it_wears(admin_client: AdminClient) -> None:
    _published(admin_client)
    ctx = admin_client.raw.app.state.ctx
    faces = ctx.themes.for_panel(panel_id=None, room_id=None)["fonts"]
    assert faces
    page = admin_client.get("/dashboards/kitchen-window")
    assert page.status_code == 200, page.text
    assert _preloaded(page.text) == [FILES[face] for face in dict.fromkeys(faces)]
    # In the head, before the page's own scripts.
    assert page.text.index('rel="preload" as="font"') < page.text.index("</head>")


def test_without_a_manifest_nothing_is_preloaded(
    admin_client: AdminClient, settings: Settings
) -> None:
    (settings.resolved_runtime_dir / "fonts.json").unlink()
    _published(admin_client)
    page = admin_client.get("/dashboards/kitchen-window")
    assert page.status_code == 200
    assert _preloaded(page.text) == []


def _config(html: str) -> dict:
    blob = re.search(r'<script type="application/json" id="hd-config">(.*?)</script>', html, re.S)
    assert blob, html
    return json.loads(blob.group(1))


def test_the_page_is_set_in_the_theme_s_faces_from_its_first_paint(
    admin_client: AdminClient,
) -> None:
    """Not the stylesheet's default (Plus Jakarta Sans) until the hello: the boot
    screen fetched a face nothing else on the board used."""
    _published(admin_client)
    theme = admin_client.raw.app.state.ctx.themes.for_panel(panel_id=None, room_id=None)
    page = admin_client.get("/dashboards/kitchen-window")
    rule = re.search(r'<style id="hd-boot-faces">:root\{(.*?)\}</style>', page.text)
    assert rule, page.text
    assert f"--hd-font-family:{theme['base']['--hd-font-family']}" in rule.group(1)
    # After the stylesheet, so its `:root` default gives way.
    assert page.text.index('id="hd-boot-faces"') < page.text.index("</head>")


def test_an_admin_preview_carries_the_theme_it_wears(admin_client: AdminClient) -> None:
    """The gallery's frame (`?theme=`): compiled into the page, its faces
    preloaded, so the frame reads no `/api/themes/<id>` of its own."""
    _published(admin_client)
    ctx = admin_client.raw.app.state.ctx
    worn = ctx.themes.compiled("paper")
    page = admin_client.get(
        "/dashboards/kitchen-window?phase=day&theme=paper&device=wall&preview=1")
    assert page.status_code == 200, page.text
    config = _config(page.text)
    assert config["preview_theme"]["id"] == "paper"
    assert config["preview_theme"]["compiled"]["fonts"] == worn["fonts"]
    assert _preloaded(page.text) == [FILES[face] for face in dict.fromkeys(worn["fonts"])]
    assert f"--hd-font-family:{worn['base']['--hd-font-family']}" in page.text
    # A draft, an unknown id or a malformed one: the frame reads it itself, as before.
    for query in ("theme=draft", "theme=no-such-theme", "theme=%3C%2Fscript%3E"):
        other = admin_client.get(f"/dashboards/kitchen-window?{query}")
        assert other.status_code == 200
        assert "preview_theme" not in _config(other.text)


def test_the_page_s_config_cannot_end_its_script() -> None:
    """What the page carries is JSON that no value can close its `<script>` in."""
    from homeframe.api.runtime import _inline_json

    text = _inline_json({"name": "</script><b>x & y"})
    assert "<" not in text and ">" not in text and "&" not in text
    assert json.loads(text) == {"name": "</script><b>x & y"}
