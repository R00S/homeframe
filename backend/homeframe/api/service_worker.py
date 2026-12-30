"""The panel's service worker (homeframe/pages/sw.js) — the board survives the server being away.

Without one, a panel that boots (power cut, kiosk restart, agent recovery)
while the server is down or unreachable gets the browser's own error page, and
stays on it until something reloads it. The runtime already caches the board
and its last states in localStorage; what was missing is the page itself.

The worker:
  - serves `/dashboards/<id>` network-first, falling back to the last shell it
    saw for that path, or to a small "waiting for the server" page that retries
    (homeframe/pages/offline.*, kept in the shell cache from install);
  - serves the hashed bundle (`/assets/*`) and fonts cache-first (immutable),
    and on activation drops the files of builds before the last two
    (`build_assets`, written into the worker);
  - keeps the last picture of each camera (`/api/frigate/snapshot/<cam>`) so a
    cold board shows cameras, not black boxes, until Frigate answers.

It never touches the API, the websocket or anything that is not a GET.

Service workers need a secure context: https, or localhost — or Chromium's
`--unsafely-treat-insecure-origin-as-secure` for the kiosk until panels are on
TLS. On plain-http LAN origins the runtime simply does not register it.

Stamped with the build id, so every deploy is a new worker and the old caches
are dropped on activation.

MediaPipe's recognizer for a wall's hand gestures (`/assets/vendor/mediapipe/`,
about 22 MB, #241) has a cache of its own, named for the pinned package
version and the model's hash (`version.json`, written by the build:
frontend/scripts/mediapipe-files.mjs). A deploy that does not change them
keeps it; one that does drops the old one on activation.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from homeframe.api.pages import page_html
from homeframe.core.compress import HASHED_NAME

#: Where the build says which recognizer it copied (frontend/scripts/mediapipe-files.mjs).
MEDIAPIPE_VERSION = "assets/vendor/mediapipe/version.json"


def _safe(value: str, default: str) -> str:
    return "".join(ch for ch in value if ch.isalnum() or ch in "-_.")[:64] or default


def service_worker_source(build: str, mediapipe: str = "", assets: tuple[str, ...] = ()) -> str:
    """`assets`: the build's hashed files (`build_assets`), the ones its
    assets cache keeps on activation (with the build before's)."""
    names = sorted(f"/assets/{name}" for name in assets
                   if HASHED_NAME.search(name) and _safe(name, "") == name)
    return (page_html("sw.js").replace("__BUILD__", _safe(build, "dev"))
            .replace("__MEDIAPIPE__", _safe(mediapipe, "none"))
            .replace("'__ASSETS__'", json.dumps(names)))


#: The files a build's page may load (its own, not the .br/.gz copies beside them).
_SERVED = (".js", ".css", ".woff2", ".woff", ".wasm",
           ".png", ".jpg", ".jpeg", ".webp", ".svg", ".json")


@lru_cache(maxsize=4)
def _listed(assets: str, _stamp: float) -> tuple[str, ...]:
    try:
        return tuple(sorted(path.name for path in Path(assets).iterdir()
                            if path.is_file() and path.suffix in _SERVED))
    except OSError:
        return ()


def build_assets(runtime_dir: Path) -> tuple[str, ...]:
    """The hashed files of the bundle on disk (`assets/`), read again when it changes."""
    index = runtime_dir / "index.html"
    try:
        stamp = index.stat().st_mtime
    except OSError:
        return ()
    return _listed(str(runtime_dir / "assets"), stamp)


def mediapipe_key(runtime_dir: Path) -> str:
    """The recognizer's cache key from the build (`key` in its version.json):
    empty when the build has none or it cannot be read."""
    try:
        data = json.loads((runtime_dir / MEDIAPIPE_VERSION).read_text())
    except (OSError, ValueError):
        return ""
    key = data.get("key") if isinstance(data, dict) else None
    return key if isinstance(key, str) else ""
