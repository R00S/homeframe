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
        assert chunk.headers.get("vary") == "Accept-Encoding"
        assert chunk.text.startswith("export const words")
        again = client.get(path, headers={"If-None-Match": chunk.headers["etag"]})
        assert again.status_code == 304
        assert again.headers.get("cache-control") == "public, max-age=31536000, immutable"
        # The shell itself is never kept: it names the chunks of the version installed.
        assert client.get("/admin-assets/missing-AbCd1234.js").status_code == 404


def _built(tmp_path):
    """An admin and a runtime build, each script with the build's own .gz and .br beside it."""
    import gzip as gzip_module

    from homeframe.app import create_app
    from homeframe.core.logging import configure_logging
    from homeframe.core.settings import Settings

    body = "export const words = 1;\n" * 200
    admin = tmp_path / "admin" / "admin-assets"
    runtime = tmp_path / "runtime" / "assets"
    for folder in (admin, runtime, runtime / "vendor"):
        folder.mkdir(parents=True)
    (tmp_path / "admin" / "index.html").write_text('<div id="admin-root"></div>', encoding="utf-8")
    for folder, name in ((admin, "admin-rooms-AbCd1234.js"), (runtime, "runtime-AbCd1234.js")):
        (folder / name).write_text(body, encoding="utf-8")
        (folder / f"{name}.gz").write_bytes(gzip_module.compress(body.encode(), 9))
        (folder / f"{name}.br").write_bytes(b"not really brotli, but only this file says br")
    (runtime / "vendor" / "bundle.mjs").write_text(body, encoding="utf-8")
    settings = Settings(
        data_dir=tmp_path / "data", admin_dir=tmp_path / "admin", runtime_dir=tmp_path / "runtime"
    )
    configure_logging(settings)
    return create_app(settings), body


def test_the_builds_own_compressed_files_go_to_a_browser_that_takes_them(tmp_path) -> None:
    """#383: the .br, else the .gz the build wrote, never compressed again; the
    plain file to a browser that takes neither."""
    app, body = _built(tmp_path)
    with TestClient(app) as client:
        for path in ("/admin-assets/admin-rooms-AbCd1234.js", "/assets/runtime-AbCd1234.js"):
            br = client.get(path, headers={"Accept-Encoding": "br, gzip"})
            assert br.status_code == 200
            assert br.headers["content-encoding"] == "br"
            assert br.headers["content-type"].startswith("text/javascript")
            fake_br = b"not really brotli, but only this file says br"
            assert int(br.headers["content-length"]) == len(fake_br)
            assert br.headers["cache-control"] == "public, max-age=31536000, immutable"
            assert br.headers["vary"] == "Accept-Encoding"
            gz = client.get(path, headers={"Accept-Encoding": "gzip, br;q=0"})
            assert gz.headers["content-encoding"] == "gzip"
            assert gz.text == body  # once: the middleware leaves an encoded answer alone
            plain = client.get(path, headers={"Accept-Encoding": "identity"})
            assert plain.headers.get("content-encoding") is None
            assert plain.text == body
            again = {"If-None-Match": gz.headers["etag"], "Accept-Encoding": "gzip"}
            assert client.get(path, headers=again).status_code == 304
        # A runtime file without a hashed name (MediaPipe's) is not kept for a year.
        vendor = client.get("/assets/vendor/bundle.mjs", headers={"Accept-Encoding": "gzip"})
        assert vendor.status_code == 200
        assert vendor.headers.get("content-encoding") == "gzip"  # on the way out, as before
        assert vendor.headers.get("cache-control") is None


def test_the_tab_icons_are_kept_a_day_and_the_pages_scripts_are_not(app) -> None:
    with TestClient(app) as client:
        icon = client.get("/pages/favicon.svg")
        assert icon.status_code == 200
        assert icon.headers["cache-control"] == "public, max-age=86400"
        assert client.get("/pages/wall-boot.js").headers.get("cache-control") is None
        # The wall's boot script as its page names it, with its version: kept for good.
        named = client.get("/pages/wall-boot.js?v=0123456789abcdef")
        assert named.headers["cache-control"] == "public, max-age=31536000, immutable"
        assert client.get("/pages/offline.js?v=1").headers.get("cache-control") is None


def test_the_admins_big_reads_go_compressed(admin_client) -> None:
    """The feature catalog (224 KB on a big house) leaves at about a fifth (#383)."""
    response = admin_client.get("/api/features", headers={"Accept-Encoding": "gzip"})
    assert response.status_code == 200
    assert response.headers.get("content-encoding") == "gzip"
    assert "features" in response.json()
    small = admin_client.get("/api/auth/me", headers={"Accept-Encoding": "gzip"})
    assert small.headers.get("content-encoding") is None
