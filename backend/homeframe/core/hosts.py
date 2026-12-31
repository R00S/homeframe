"""The names this server answers to (security-6): the Host check, and the list.

With the list set (Settings → Network & sign-in, "Names this server answers
to"), a request whose Host is not on it is refused (400), so a web page that
rebinds its own name to this server's address gets nothing. Empty, any Host is
accepted, as before, and Home says the list is still to finish.

`HostGuard` reads the list at each request, so filling it applies at once.
Always let through, list or no list:

  - loopback names (127.0.0.1, localhost, ::1): the container's own health
    check, and a rebinding page cannot arrive under them;
  - Home Assistant's ingress and the Supervisor itself, as the add-on
    (auth/ingress.py decides that from the real socket, never a header).

The names used so far are noted (`HostsSeen`): the Host of every request an
admin's session or a paired screen's token made, never an anonymous one, so a
rebinding page's name is never among them. They are what the list is filled
with at the end of setup (`fill`), with the server's own home-network
addresses, so every screen and TV already paired keeps working when it is
turned on.
"""

from __future__ import annotations

import ipaddress
import threading
from typing import Any

from homeframe.core.logging import get_logger

log = get_logger(__name__)

LOOPBACK_NAMES: frozenset[str] = frozenset({"127.0.0.1", "localhost", "::1"})
SEEN_ID = "hosts_seen"
#: How many names are kept: a house has a few, never hundreds.
MAX_SEEN = 32


def hostname_of(host_header: str | None) -> str:
    """A Host header's name, lower case, without its port (`[::1]:8080` → `::1`)."""
    host = (host_header or "").strip().lower()
    if host.startswith("["):
        return host[1:].split("]", 1)[0]
    if host.count(":") == 1:
        return host.split(":", 1)[0]
    return host


def host_allowed(host: str, patterns: list[str]) -> bool:
    """Exact, or `*.example` by suffix (auth/deps.py has the same rule)."""
    for pattern in patterns:
        if host == pattern:
            return True
        if pattern.startswith("*.") and host.endswith(pattern[1:]):
            return True
    return False


def _header(scope: dict[str, Any], name: bytes) -> str:
    for key, value in scope.get("headers") or []:
        if key == name:
            return value.decode("latin1")
    return ""


def _trusted_ingress(scope: dict[str, Any]) -> bool:
    from homeframe.auth.ingress import INGRESS_SCOPE_KEY, SUPERVISOR_PEER, in_addon
    from homeframe.core.forwarded import peer_host

    if scope.get(INGRESS_SCOPE_KEY):
        return True
    return in_addon() and peer_host(scope) == SUPERVISOR_PEER


class HostGuard:
    """The Host check, read from the settings at each request."""

    def __init__(self, app, settings: Any) -> None:
        self.app = app
        self.settings = settings

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        allowed = list(getattr(self.settings, "allowed_hosts_list", None) or [])
        host = hostname_of(_header(scope, b"host"))
        if (not allowed or host in LOOPBACK_NAMES or host_allowed(host, allowed)
                or _trusted_ingress(scope)):
            await self.app(scope, receive, send)
            return
        log.warning("host_refused", host=host[:255], path=str(scope.get("path"))[:200])
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        from starlette.responses import PlainTextResponse

        await PlainTextResponse("Invalid host header", status_code=400)(scope, receive, send)


class HostsSeen:
    """The names an admin or a paired screen has reached this server by."""

    def __init__(self, collection: Any) -> None:
        self._col = collection
        self._lock = threading.Lock()
        try:
            record = self._col.get(SEEN_ID)
            self._names: list[str] = [str(n) for n in record.get("names") or []][:MAX_SEEN]
        except Exception:  # noqa: BLE001 - never noted yet
            self._names = []

    def note(self, host_header: str | None) -> None:
        host = hostname_of(host_header)
        if not host or host in LOOPBACK_NAMES or host in self._names or len(host) > 253:
            return
        with self._lock:
            if host in self._names or len(self._names) >= MAX_SEEN:
                return
            self._names.append(host)
            try:
                self._col.put(SEEN_ID, {"id": SEEN_ID, "names": list(self._names)})
            except Exception:  # noqa: BLE001 - a note is never worth a request
                log.exception("hosts_seen_unsaved")

    def names(self) -> list[str]:
        return list(self._names)


def note(ctx: Any, request: Any) -> None:
    """Note the Host an authenticated request used (auth/deps.py, api/panels.py)."""
    seen = getattr(ctx, "hosts_seen", None)
    if seen is None:
        return
    try:
        from homeframe.auth.ingress import ingress_path

        if ingress_path(request.scope):
            # Home Assistant's address, with a path only its browser has.
            return
        seen.note(request.headers.get("host"))
    except Exception:  # noqa: BLE001
        log.debug("hosts_seen_note_failed")


def _own_names(ctx: Any) -> list[str]:
    """The server's own addresses on the home network."""
    try:
        from homeframe.announce import lan_addresses

        return list(lan_addresses())
    except Exception:  # noqa: BLE001 - none found
        log.debug("hosts_lan_addresses_unread")
        return []


def suggested(ctx: Any, request: Any | None = None) -> list[str]:
    """What the list would be filled with: the name this admin is using, every
    name noted, the server's own addresses. Loopback names are left out: they
    are always let through."""
    names: list[str] = []
    if request is not None:
        from homeframe.auth.ingress import ingress_path

        if not ingress_path(request.scope):
            names.append(hostname_of(request.headers.get("host")))
    seen = getattr(ctx, "hosts_seen", None)
    names += seen.names() if seen is not None else []
    names += _own_names(ctx)
    out: list[str] = []
    for name in names:
        if name and name not in LOOPBACK_NAMES and name not in out and _plausible(name):
            out.append(name)
    return out


def _plausible(name: str) -> bool:
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        pass
    return all(part and len(part) <= 63 and part.replace("-", "").replace("_", "").isalnum()
               for part in name.split("."))


def fill(ctx: Any, request: Any | None = None, *, actor: str | None = None) -> list[str]:
    """At the end of setup: an empty list filled with `suggested`, saved.
    A list already set is left as it is. The names in force are returned."""
    settings = ctx.settings
    if settings.allowed_hosts_list:
        return settings.allowed_hosts_list
    if request is not None:
        from homeframe.auth.ingress import ingress_path

        if (not ingress_path(request.scope)
                and hostname_of(request.headers.get("host")) in LOOPBACK_NAMES):
            # Set up from the server itself (a test bench, a demo): no name a
            # screen uses is known yet, and a list of guesses would refuse them.
            return []
    names = suggested(ctx, request)
    if not names:
        return []
    network = ctx.network
    network.save(network.current().model_copy(update={"allowed_hosts": ",".join(names)}))
    log.info("allowed_hosts_filled", names=names)
    if actor is not None:
        try:
            ctx.audit.record(actor=actor, action="network.hosts_filled",
                             detail={"names": names}, request=request)
        except Exception:  # noqa: BLE001
            log.exception("allowed_hosts_fill_unrecorded")
    return settings.allowed_hosts_list
