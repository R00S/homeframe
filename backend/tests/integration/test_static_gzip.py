"""The shell's scripts and the bundle leave compressed (core/compress.py); the API does not."""
from __future__ import annotations

from fastapi.testclient import TestClient


def test_static_scripts_are_gzipped_for_a_browser_that_asks(app) -> None:
    with TestClient(app) as client:
        page = client.get("/pages/wall-boot.js", headers={"Accept-Encoding": "gzip"})
        assert page.status_code == 200
        assert page.headers.get("content-encoding") == "gzip"
        assert "hd-wall-last" in page.text  # decoded by the client as a browser would
        plain = client.get("/pages/wall-boot.js", headers={"Accept-Encoding": "identity"})
        assert plain.headers.get("content-encoding") is None


def test_the_api_is_left_alone(app) -> None:
    with TestClient(app) as client:
        r = client.get("/healthz", headers={"Accept-Encoding": "gzip"})
        assert r.headers.get("content-encoding") is None


def test_the_admins_chunks_leave_compressed_and_are_kept(tmp_path) -> None:
    """`/admin-assets/` is the admin's bundle and its chunks: compressed (it was
    left out by a wrong prefix) and kept by the browser, every name being its
    content's hash, so moving between pages never asks for one again."""
    from homeframe.app import create_app
    from homeframe.core.logging import configure_logging
    from homeframe.core.settings import Settings

    assets = tmp_path / "admin" / "admin-assets"
    assets.mkdir(parents=True)
    shell = '<div id="admin-root"></div>'
    (tmp_path / "admin" / "index.html").write_text(shell, encoding="utf-8")
    chunk_body = "export const words = 1;\n" * 200
    (assets / "admin-rooms-AbCd1234.js").write_text(chunk_body, encoding="utf-8")
    settings = Settings(data_dir=tmp_path / "data", admin_dir=tmp_path / "admin")
    configure_logging(settings)
    with TestClient(create_app(settings)) as client:
        path = "/admin-assets/admin-rooms-AbCd1234.js"
        chunk = client.get(path, headers={"Accept-Encoding": "gzip"})
        assert chunk.status_code == 200
        assert chunk.headers.get("content-encoding") == "gzip"
        assert chunk.headers.get("cache-control") == "public, max-age=31536000, immutable"
        assert chunk.text.startswith("export const words")
        again = client.get(path, headers={"If-None-Match": chunk.headers["etag"]})
        assert again.status_code == 304
        assert again.headers.get("cache-control") == "public, max-age=31536000, immutable"
        # The shell itself is never kept: it names the chunks of the version installed.
        assert client.get("/admin-assets/missing-AbCd1234.js").status_code == 404
