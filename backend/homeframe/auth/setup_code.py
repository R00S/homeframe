"""The one-time setup code a new server asks for before its first account.

Until the first account exists, the form that makes it is the server's only
way in without one. From the home network (a private address, or one of the
house's trusted networks) and through Home Assistant's own ingress, it works
as before. From anywhere else, it also asks for this code: printed in the
server's log when it starts (`docker logs homeframe` shows it), so only
whoever runs the server can read it.

  code_for(ctx)            the code, made the first time it is asked for
  announce(ctx)            print it, at start, while there is no account
  needs_code(request, ctx) whether this request must give it
  check(request, ctx, typed)  None when it may go ahead, else why not

The code lives in memory: a restart prints a new one. Wrong codes are counted
per address (ten in ten minutes).
"""

from __future__ import annotations

import ipaddress
import secrets
import sys
from typing import Any

from homeframe.core.forwarded import peer_host
from homeframe.core.logging import get_logger
from homeframe.core.ratelimit import RateLimiter

log = get_logger(__name__)

#: No 0/O, 1/I/L: read off a terminal and typed on a phone.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
GROUPS = 3
GROUP = 4

WRONG_CODES = RateLimiter(max_events=10, window_seconds=600)

#: Headers a proxy in front of the server adds. When one arrives and the
#: server was not told to trust that proxy, the socket's address is the
#: proxy's, which says nothing about where the person is.
_FORWARDED = (b"x-forwarded-for", b"forwarded", b"x-real-ip")


def _make() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(GROUPS * GROUP))
    return "-".join(raw[i:i + GROUP] for i in range(0, len(raw), GROUP))


def _normal(value: str) -> str:
    return "".join(ch for ch in (value or "").upper() if ch.isalnum())


def code_for(ctx: Any) -> str:
    code = getattr(ctx, "_setup_code", None)
    if code is None:
        code = _make()
        ctx._setup_code = code  # noqa: SLF001
    return code


def announce(ctx: Any) -> None:
    """At start, with no account yet: the code, where `docker logs` shows it,
    as a plain line a person can read as well as in the structured log."""
    if not ctx.is_first_run:
        return
    code = code_for(ctx)
    print(
        "\n"
        "  Homeframe has no account yet.\n"
        f"  Setup code: {code}\n"
        "  Open Homeframe in a browser and make the first account now. From outside\n"
        "  your home network the setup page asks for this code.\n",
        file=sys.stderr,
        flush=True,
    )
    log.warning("setup_code", code=code,
                hint="the first account's setup page asks for it from outside the home network")


def _private(host: str | None, trusted: list) -> bool:
    if not host:
        return False
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return False
    mapped = getattr(address, "ipv4_mapped", None)
    if mapped is not None:
        address = mapped
    if any(address in network for network in trusted or []):
        return True
    return address.is_private or address.is_loopback or address.is_link_local


def _forwarded_unapplied(request: Any) -> bool:
    """A proxy's headers that were not applied: the client is the proxy."""
    scope = request.scope
    headers = scope.get("headers") or []
    if not any(key in _FORWARDED for key, _value in headers):
        return False
    client = scope.get("client")
    return client is None or peer_host(scope) == client[0]


def _via_ingress(request: Any) -> bool:
    from homeframe.auth.ingress import INGRESS_SCOPE_KEY

    return bool(request.scope.get(INGRESS_SCOPE_KEY))


def needs_code(request: Any, ctx: Any) -> bool:
    """Whether this request must give the setup code to make the first account."""
    if _via_ingress(request):
        return False
    if _forwarded_unapplied(request):
        return True
    host = request.client.host if request.client else None
    try:
        trusted = ctx.settings.trusted_local_networks
    except Exception:  # noqa: BLE001 - none named: the private ranges alone
        trusted = []
    return not _private(host, trusted)


def check(request: Any, ctx: Any, typed: str | None) -> str | None:
    """None when the first account may be made, else the refusal's code:
    `setup_code_needed`, `setup_code_wrong` or `rate_limited`."""
    if not needs_code(request, ctx):
        return None
    host = (request.client.host if request.client else None) or "unknown"
    key = f"setup-code:{host}"
    if not WRONG_CODES.allows(key):
        return "rate_limited"
    if not typed:
        return "setup_code_needed"
    if secrets.compare_digest(_normal(typed), _normal(code_for(ctx))):
        return None
    WRONG_CODES.check(key)
    log.warning("setup_code_wrong", client=host)
    return "setup_code_wrong"
