"""iPhone photos (HEIC, HEIF) on every screen: decoded here, served as WebP.

An iPhone saves its photos as HEIC, and most screens' browsers (Chromium on a
Pi, the TVs' WebView, Firefox) cannot draw one. So the server decodes it, with
pi-heif (libheif and libde265 in its wheel; licensing/allowlist.toml), and
every screen gets the same WebP it gets for any other picture, at the size it
asks for, made once and kept in the picture cache.

- **Lazily.** The decoder is registered with Pillow the first time a HEIF
  picture is met (`ensure`), never at start-up: a house without iPhone photos
  never loads it.
- **Upright.** libheif turns the picture by its own rotation and mirror boxes
  and pi-heif then sets the EXIF orientation to 1; a HEIF whose EXIF alone
  says how to turn it is turned by `ImageOps.exif_transpose`, as every other
  picture is (`upright`).
- **Its date, and nothing else.** The WebP carries one piece of the photo's
  EXIF: when it was taken (`taken`), so its shape knows the date
  (pictures/shape.py) as an Immich photo's does. The phone's position (GPS),
  its make and its XMP stay behind, as they do for an upload.
"""

from __future__ import annotations

import os
import threading
import uuid

from PIL import Image, ImageOps

from homeframe.core.logging import get_logger

log = get_logger(__name__)

#: What a HEIF file says it is, in the four bytes after `ftyp` (ISO/IEC 23008-12):
#: HEVC pictures and sequences, and the general image brands. AVIF (`avif`) is
#: Pillow's own.
BRANDS = frozenset({b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"hevm", b"hevs",
                    b"mif1", b"mif2", b"msf1"})
NAMES = (".heic", ".heif", ".hif")

#: EXIF tags: the picture's turn, and when it was taken.
ORIENTATION = 0x0112
DATE_TIME = 0x0132
EXIF_IFD = 0x8769
DATE_TIME_ORIGINAL = 0x9003

_lock = threading.Lock()
_ready: bool | None = None


def looks_heif(head: bytes) -> bool:
    """Whether the first bytes of a file are a HEIF picture's."""
    return len(head) >= 12 and head[4:8] == b"ftyp" and head[8:12] in BRANDS


def is_heif_name(name: str) -> bool:
    return name.lower().endswith(NAMES)


def ensure() -> bool:
    """Teach Pillow to open HEIF, once. False when the decoder is not installed
    (a source checkout without it): the picture is then skipped, as before."""
    global _ready
    if _ready is not None:
        return _ready
    with _lock:
        if _ready is None:
            try:
                import pi_heif  # noqa: PLC0415 - only when a HEIF picture is met

                pi_heif.register_heif_opener()
                _ready = True
            except ImportError:
                log.warning("heif_decoder_missing")
                _ready = False
    return _ready


def ensure_for(head: bytes) -> None:
    """`ensure`, when these bytes are a HEIF picture's."""
    if looks_heif(head):
        ensure()


def taken(image: Image.Image) -> str:
    """When the photo was taken, as EXIF writes it ("2024:03:14 09:26:53"), or ""."""
    try:
        exif = image.getexif()
        when = exif.get_ifd(EXIF_IFD).get(DATE_TIME_ORIGINAL) or exif.get(DATE_TIME)
    except Exception:  # noqa: BLE001 - a broken EXIF block: no date
        return ""
    when = when.decode("ascii", "ignore") if isinstance(when, bytes) else str(when or "")
    when = when.strip("\x00 ")
    return when if len(when) >= 19 and when[4] == ":" else ""


def only_the_date(when: str) -> bytes | None:
    """An EXIF block holding nothing but when the photo was taken."""
    if not when:
        return None
    exif = Image.Exif()
    exif[DATE_TIME] = when
    exif.get_ifd(EXIF_IFD)[DATE_TIME_ORIGINAL] = when
    return exif.tobytes()


def upright(image: Image.Image) -> tuple[Image.Image, str]:
    """(the picture turned the way it is seen, as RGB; when it was taken)."""
    when = taken(image)
    turned = ImageOps.exif_transpose(image)
    turned = turned.convert("RGB")
    turned.info.clear()
    return turned, when


def save_webp(image: Image.Image, out: str, *, when: str = "", quality: int = 85) -> None:
    """Write `image` as WebP at `out` (atomically), with only its date as EXIF."""
    tmp = f"{out}.{uuid.uuid4().hex[:6]}.tmp"
    exif = only_the_date(when)
    if exif:
        image.save(tmp, "WEBP", quality=quality, method=4, exif=exif)
    else:
        image.save(tmp, "WEBP", quality=quality, method=4)
    os.replace(tmp, out)


def rendition(source: str, out: str, width: int) -> str:
    """A HEIF file as an upright WebP at most `width` wide (made once; made
    again when the source is newer). Seconds of CPU: callers use a thread."""
    if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(source):
        return out
    if not ensure():
        raise OSError("no HEIF decoder")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with Image.open(source) as image:
        image.load()
        picture, when = upright(image)
    if picture.width > width:
        picture.thumbnail((width, width * 2), Image.LANCZOS)
    save_webp(picture, out, when=when, quality=88)
    return out
