"""The installed custom tiles in the backup (#394), for api/backup.py.

A board pins a custom tile by its content hash (models/dashboard.py
`CustomTilePlacement`), and the code lives beside the store under
data/custom_tiles, so a backup of the boards alone restored a board with a
gap where the tile was and nothing saying why. The export now carries each
installed version's three files and, for one installed from the gallery, the
signature it came with.

A restore never trusts the file about what the code is:

- Each version is rebuilt from its files (tiles/package.py `build`, the same
  checks an upload gets) and kept only when the hash it computes is the hash
  the file names. A board's placement is its approval, and it runs exactly
  that hash, so a file whose code was edited cannot borrow a board's
  approval: its hash no longer matches and it is skipped and named.
- A signature is kept only when it verifies for exactly that id, version and
  hash against this release's keys (store `keep_signature`); otherwise the
  tile comes back as "from a file", never as reviewed.
- A version the gallery withdrew stays refused (store `install`).
- It only adds. Tiles installed here and absent from the file are left: a
  tile is removed under Custom tiles, where its boards are named first.

After the restore, every placement on a board whose version is not installed
is named (`missing`), so the admin knows which tile to install again.
"""

from __future__ import annotations

import base64
from typing import Any

from homeframe.core.logging import get_logger
from homeframe.tiles import package as packages
from homeframe.tiles.package import PackageRefused
from homeframe.tiles.store import tiles_of

log = get_logger(__name__)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def export_tiles(ctx: Any) -> list[dict[str, Any]]:
    """Every installed version the gallery has not withdrawn."""
    store = tiles_of(ctx)
    out: list[dict[str, Any]] = []
    for versions in store.list():
        for package in versions:
            if store.revoked(package.hash) is not None:
                continue
            row: dict[str, Any] = {
                "id": package.manifest.id,
                "version": package.manifest.version,
                "hash": package.hash,
                "manifest": _b64(package.manifest_bytes),
                "js": _b64(package.js),
                "css": _b64(package.css),
            }
            signature = store.signature(package)
            if signature is not None:
                row["signature"] = signature
            out.append(row)
    return out


def restore_tiles(
    ctx: Any, rows: list[dict[str, Any]], counts: dict[str, int], problems: list[str]
) -> None:
    store = tiles_of(ctx)
    for row in rows:
        name = row.get("id") if isinstance(row, dict) else None
        try:
            package = packages.build(
                base64.b64decode(row["manifest"], validate=True),
                base64.b64decode(row["js"], validate=True),
                base64.b64decode(row.get("css") or "", validate=True),
            )
            if package.hash != row.get("hash") or package.manifest.id != row.get("id"):
                raise PackageRefused(
                    "its code does not match the fingerprint the file names, so it was "
                    "not installed"
                )
            store.install(package)
            signature = row.get("signature")
            if isinstance(signature, dict):
                store.keep_signature(package, signature)
            counts["custom_tiles"] += 1
        except (KeyError, TypeError, ValueError) as exc:
            # PackageRefused is a ValueError, and so is bad base64.
            unreadable = "the file's copy is unreadable"
            reason = str(exc) if isinstance(exc, PackageRefused) else unreadable
            problems.append(f"custom tile {name!r}: {reason}")
            log.warning("backup_custom_tile_skipped", tile=name)


def missing(ctx: Any) -> list[dict[str, str]]:
    """Each board's custom tile whose approved version is not installed here."""
    store = tiles_of(ctx)
    out: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    for board in (*ctx.dashboards.list_published(), *ctx.dashboards.list_drafts()):
        for placement in board.custom_tiles:
            key = (board.id, placement.tile, placement.hash)
            if key in seen:
                continue
            seen.add(key)
            if store.get(placement.tile, placement.hash) is None:
                out.append({
                    "board": board.name or board.id,
                    "tile": placement.label or placement.tile,
                })
    return out
