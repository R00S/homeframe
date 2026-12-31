"""iPhone photos (HEIC) on every screen: decoded on the server, served as an
upright WebP at the size asked for, with only its date kept (pictures/heif.py).

The fixtures are two tiny HEICs made for these tests (64x32, the left half
red, the right half blue): `plain.heic`, and `rotated.heic`, which says to
turn it a quarter clockwise (as a phone held upright does), when it was taken
(2024-03-14 09:26:53) and a GPS position that must never reach a screen.
"""

from __future__ import annotations

import io
import os
from pathlib import Path

import pytest
from PIL import Image

from homeframe.pictures import heif, library, remote, shape

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "heic"
GPS_IFD = 0x8825


def _red(pixel: tuple[int, ...]) -> bool:
    return pixel[0] > 150 and pixel[2] < 100


def _blue(pixel: tuple[int, ...]) -> bool:
    return pixel[2] > 150 and pixel[0] < 100


def _upright_and_dated(path: str) -> None:
    """The rotated fixture as it is seen: tall, red on top, blue below, dated, no GPS."""
    with Image.open(path) as image:
        assert image.format == "WEBP"
        assert image.size == (32, 64)
        rgb = image.convert("RGB")
        assert _red(rgb.getpixel((16, 8))) and _blue(rgb.getpixel((16, 56)))
        exif = image.getexif()
        assert exif.get(heif.ORIENTATION) in (None, 1)
        assert exif.get_ifd(heif.EXIF_IFD).get(heif.DATE_TIME_ORIGINAL) == "2024:03:14 09:26:53"
        assert not exif.get_ifd(GPS_IFD)
        assert b"GPS" not in (image.info.get("exif") or b"")
        assert "xmp" not in image.info


def test_a_heic_is_known_by_its_first_bytes_and_its_name() -> None:
    head = (FIXTURES / "rotated.heic").read_bytes()[:12]
    assert heif.looks_heif(head)
    assert not heif.looks_heif(b"\xff\xd8\xff\xe0" + b"\0" * 8)
    assert not heif.looks_heif(b"\0\0\0\x1cftypavif")  # AVIF is Pillow's own
    assert heif.is_heif_name("IMG_0042.HEIC") and heif.is_heif_name("a.heif")
    assert not heif.is_heif_name("a.jpg")


def test_open_picture_reads_a_heic_upright() -> None:
    image = library.open_picture((FIXTURES / "rotated.heic").read_bytes())
    assert image.format == "HEIF"
    picture, when = heif.upright(image)
    assert picture.size == (32, 64)
    assert _red(picture.getpixel((16, 8))) and _blue(picture.getpixel((16, 56)))
    assert when == "2024:03:14 09:26:53"


def test_a_heic_rendition_is_an_upright_webp_with_only_its_date(tmp_path: Path) -> None:
    out = str(tmp_path / "r.webp")
    assert heif.rendition(str(FIXTURES / "rotated.heic"), out, 1920) == out
    _upright_and_dated(out)
    # Made once: asked again, the same file is not written again.
    made = os.path.getmtime(out)
    assert heif.rendition(str(FIXTURES / "rotated.heic"), out, 1920) == out
    assert os.path.getmtime(out) == made


def test_a_rendition_is_no_wider_than_asked(tmp_path: Path) -> None:
    out = str(tmp_path / "small.webp")
    heif.rendition(str(FIXTURES / "plain.heic"), out, 16)
    with Image.open(out) as image:
        assert image.size == (16, 8)
        assert not image.getexif()  # no date in that one: no EXIF at all


@pytest.fixture
def _house(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A bundled folder with an iPhone photo in it, and a picture cache."""
    own = tmp_path / "bundled"
    own.mkdir()
    (own / "IMG_0042.HEIC").write_bytes((FIXTURES / "rotated.heic").read_bytes())
    (own / "garden.jpg").write_bytes(b"")
    cache = tmp_path / "cache"
    monkeypatch.setenv("HOMEFRAME_TV_BUNDLED", str(own))
    monkeypatch.setattr(library, "cache_dir", lambda: str(cache))
    return cache


async def test_a_heic_in_the_bundled_folder_is_served_as_webp_at_every_size(_house: Path) -> None:
    assert library.bundled() == ["IMG_0042.HEIC", "garden.jpg"]
    hd = await library.image_path("b", "IMG_0042.HEIC", "hd")
    assert hd and hd.startswith(str(_house)) and hd.endswith(".webp")
    _upright_and_dated(hd)
    four_k = await library.image_path("b", "IMG_0042.HEIC", "4k")
    assert four_k and four_k != hd and four_k.endswith(".webp")
    for size in ("sd", "blur"):
        made = await library.image_path("b", "IMG_0042.HEIC", size)
        assert made and made.endswith(".webp")
        with Image.open(made) as image:
            assert image.height > image.width  # made from the upright one
    # Asked again: the kept file, not a new decode.
    assert await library.image_path("b", "IMG_0042.HEIC", "hd") == hd


async def test_a_bundled_heic_s_shape_is_upright_and_dated(_house: Path) -> None:
    found = shape.shapes_for(str(_house), ["b/IMG_0042.HEIC"])["b/IMG_0042.HEIC"]
    assert found is not None
    assert (found["w"], found["h"]) == (32, 64)
    assert found["taken"] == "2024-03-14T09:26:53"


def test_an_uploaded_heic_is_kept_upright(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from homeframe.tv import store as db

    rows: list[tuple] = []
    monkeypatch.setattr(library, "img_dir", lambda: str(tmp_path))
    monkeypatch.setattr(db, "x", lambda sql, *args: rows.append(args))
    saved = library.save_upload("album", (FIXTURES / "rotated.heic").read_bytes())
    assert (saved["width"], saved["height"]) == (32, 64)
    with Image.open(tmp_path / f"{saved['id']}-hd.webp") as image:
        assert image.size == (32, 64)
        assert not image.getexif().get_ifd(GPS_IFD)


@pytest.fixture
def _remote_cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(remote, "cache_dir", lambda: str(tmp_path))
    return tmp_path


async def test_a_downloaded_heic_is_kept_upright_with_its_date(_remote_cache: Path) -> None:
    data = (FIXTURES / "rotated.heic").read_bytes()
    out = await remote._keep(data, str(_remote_cache / "r-x.webp"))
    assert out
    _upright_and_dated(out)


async def test_a_downloaded_jpeg_turned_only_by_its_exif_is_kept_upright(
        _remote_cache: Path) -> None:
    """A camera's JPEG says how to turn it in its EXIF alone; the WebP, which
    keeps no orientation, is turned already (it was kept sideways before)."""
    image = Image.new("RGB", (64, 32), (220, 30, 30))
    image.paste((30, 30, 220), (32, 0, 64, 32))
    exif = Image.Exif()
    exif[heif.ORIENTATION] = 6
    data = io.BytesIO()
    image.save(data, "JPEG", exif=exif.tobytes())
    out = await remote._keep(data.getvalue(), str(_remote_cache / "r-y.webp"))
    assert out
    with Image.open(out) as kept:
        assert kept.size == (32, 64)
        rgb = kept.convert("RGB")
        assert _red(rgb.getpixel((16, 8))) and _blue(rgb.getpixel((16, 56)))


def test_without_the_decoder_a_heic_is_skipped_as_before(monkeypatch: pytest.MonkeyPatch) -> None:
    """A source checkout without pi-heif: `ensure` says so and nothing raises;
    the picture is then one this server cannot read, as a HEIC was before."""
    import builtins

    real_import = builtins.__import__

    def no_pi_heif(name: str, *args, **kwargs):  # noqa: ANN002, ANN003
        if name == "pi_heif":
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(heif, "_ready", None)
    monkeypatch.setattr(builtins, "__import__", no_pi_heif)
    assert heif.ensure() is False
