"""The few pages the server hands out before any bundle is involved (homeframe/pages).

Sign-in, enroll, the expired-invite page, the panel's service worker with its
"waiting for the server" page, and the wall shell's boot script. They are
plain files — markup, a stylesheet and a script each — rather than strings in
Python, so they are read, linted and edited like the rest of the frontend. They
are not built by Vite on purpose: a first-time installer whose bundle failed to
build still needs a sign-in page that works and an error they can read.

Everything here is public: it is code and markup, and holds nothing.
"""

from __future__ import annotations

import html
import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse

from homeframe.auth.deps import current_user, get_context
from homeframe.core.context import AppContext
from homeframe.core.languages import direction
from homeframe.core.locale import house_locale
from homeframe.eink.words import WORDS, language

PAGES_DIR = Path(__file__).resolve().parent.parent / "pages"

router = APIRouter(tags=["pages"], include_in_schema=False)


def icon_links(prefix: str = "") -> str:
    """The tab icon, home-screen icon and web manifest, rooted where the page
    is served (Home Assistant's ingress prefix, or nothing). The files live
    beside these pages (favicon.svg, favicon-32.png, apple-touch-icon.png,
    manifest.json), so they are public and there before any bundle is."""
    return (
        f'<link rel="icon" href="{prefix}/pages/favicon.svg" type="image/svg+xml">'
        f'<link rel="icon" href="{prefix}/pages/favicon-32.png" sizes="32x32" type="image/png">'
        f'<link rel="apple-touch-icon" href="{prefix}/pages/apple-touch-icon.png">'
        f'<link rel="manifest" href="{prefix}/pages/manifest.json">'
    )


@lru_cache
def page_html(name: str) -> str:
    return (PAGES_DIR / name).read_text(encoding="utf-8")


#: The words of the pages that are said in the house's language (eink/words.py):
#: the ones in the page's markup, and the ones its script says (handed to it
#: in `data-words`; the script keeps the English for itself).
PAGE_WORDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "pair.html": (
        ("pair_title", "pair_new", "pair_sub", "pair_asking", "pair_basic"),
        ("pair_waiting", "pair_refused", "pair_unreachable", "pair_retry", "pair_paired",
         "pair_lost", "pair_too_old"),
    ),
    "login.html": (("login_wall",), ()),
    "signed-in.html": (
        ("me_title", "me_signed_in", "me_no_board", "me_not_admin", "me_admin_pick",
         "me_open_board", "me_open_admin", "me_account"),
        (),
    ),
    "account.html": (
        ("acct_title", "me_signed_in", "acct_current", "acct_new", "acct_again", "acct_hint",
         "acct_change", "me_open_board", "acct_sign_out"),
        ("acct_short", "acct_mismatch", "acct_changed", "acct_wrong", "acct_failed",
         "acct_offline"),
    ),
    "unsupported.html": (
        ("old_title", "old_this", "old_sub", "old_needs", "old_newer", "old_older",
         "old_android", "old_after"),
        (),
    ),
}


def said(name: str, locale: str | None) -> str:
    """One of PAGE_WORDS' pages in the language of `locale`.

    The file is the English page, whole and working as it is (the demo site
    serves the pairing page's markup as a plain file). For another language
    each English run in it gives way to that language's, the longest first (a
    title can begin a sentence), and `<html>` says the language and the way it
    is written. The words are Homeframe's own, markup included: nothing a
    person typed is ever put in.
    """
    page = page_html(name)
    lang = language(locale)
    if lang == "en":
        return page
    in_markup, in_script = PAGE_WORDS[name]
    table = WORDS[lang]
    for key in sorted(in_markup, key=lambda k: -len(WORDS["en"][k])):
        page = page.replace(WORDS["en"][key], table.get(key) or WORDS["en"][key])
    words = {key: table[key] for key in in_script if key in table}
    opening = f'<html lang="{html.escape(lang, quote=True)}" dir="{direction(locale)}"'
    if words:
        opening += f' data-words="{html.escape(json.dumps(words, ensure_ascii=False), quote=True)}"'
    return page.replace('<html lang="en"', opening, 1)


def said_for_house(name: str, ctx: AppContext) -> str:
    """`said` in the house's own language: these pages are for a screen that
    is not paired yet, so there is no screen's or person's choice to ask."""
    try:
        locale = house_locale(ctx.appearance.get())
    except Exception:  # noqa: BLE001 - the page must be served without the record
        locale = "en-US"
    return said(name, locale)


def _person_locale(ctx: AppContext, user: Any) -> str:
    """The person's own language, else the house's."""
    own = getattr(user, "locale", None)
    if isinstance(own, str) and own:
        return own
    try:
        return house_locale(ctx.appearance.get())
    except Exception:  # noqa: BLE001 - the page must be served without the record
        return "en-US"


def signed_in_page(ctx: AppContext, user: Any, *, has_board: bool) -> HTMLResponse:
    """What a person's browser gets where the API refuses them (#385): `/panel`
    with no board of theirs yet, and `/admin` (so `/`) when they do not run
    the house. It was the JSON refusal, raw on a phone that had just scanned
    its invite. Without a board it looks at `/panel` again every 30 seconds,
    so the board picked in the admin opens by itself. A 403 still: a program
    asking with `Accept: application/json` gets the JSON as before."""
    page = said("signed-in.html", _person_locale(ctx, user))
    if has_board:
        page = page.replace('id="not-admin" hidden', 'id="not-admin"', 1)
        page = page.replace('id="board" href="/panel" hidden', 'id="board" href="/panel"', 1)
    elif getattr(user, "role", None) == "admin":
        # The one who runs it, at `/panel` with no board of their own: where to pick one.
        page = page.replace('id="admin-pick" hidden', 'id="admin-pick"', 1)
        page = page.replace('id="admin" href="/admin#/people/accounts" hidden',
                            'id="admin" href="/admin#/people/accounts"', 1)
    else:
        page = page.replace('id="no-board" hidden', 'id="no-board"', 1)
        page = page.replace(
            "<!--__REFRESH__-->", '<meta http-equiv="refresh" content="30;url=/panel">', 1
        )
    page = page.replace("__NAME__", html.escape(getattr(user, "name", "") or user.id))
    return HTMLResponse(page, status_code=403, headers={"Cache-Control": "no-store"})


def account_page(ctx: AppContext, user: Any) -> HTMLResponse:
    """Anyone's own account (#385): a new password and signing out, for a
    person the admin's Account page is closed to."""
    page = said("account.html", _person_locale(ctx, user))
    page = page.replace("__NAME__", html.escape(getattr(user, "name", "") or user.id))
    page = page.replace("__ID__", html.escape(user.id, quote=True))
    return HTMLResponse(page, headers={"Cache-Control": "no-store"})


def wants_html(request: Any) -> bool:
    """A browser asking for a page, not a program asking for JSON."""
    return "text/html" in (request.headers.get("accept") or "")


@router.get("/account", response_class=HTMLResponse, response_model=None)
def account(
    request: Request,
    ctx: AppContext = Depends(get_context),
    user: Any = Depends(current_user),
) -> Response:
    """Your own account, whoever you are (`account_page`); signed out, the
    sign-in form and back."""
    if user is None:
        if wants_html(request):
            return RedirectResponse(
                url="/login?next=/account", status_code=307, headers={"Cache-Control": "no-store"}
            )
        raise HTTPException(status_code=401, detail="Authentication required")
    return account_page(ctx, user)


@router.get("/pages/unsupported.html", response_class=HTMLResponse)
def unsupported_page(ctx: AppContext = Depends(get_context)) -> Response:
    """The "too old" page, in the house's language (the file is the English one)."""
    return HTMLResponse(
        said_for_house("unsupported.html", ctx), headers={"Cache-Control": "no-store"}
    )


@router.get("/pages/font.css")
def font_css(ctx: AppContext = Depends(get_context)) -> Response:
    """The wall's face for these pages, when the bundle is there to serve it.

    The runtime vendors Plus Jakarta Sans and Vite emits it under `/assets/`
    with a content hash in its name, so the only honest way to name it from a
    page outside the bundle is to look. Nothing is fetched from anywhere else —
    these pages must work on a phone over a bad link — and with no bundle built
    the stylesheet is empty and the system fallback carries the page.
    """
    assets = ctx.settings.resolved_runtime_dir / "assets"
    try:
        fonts = sorted(path.name for path in assets.glob("*.woff2"))
    except OSError:
        fonts = []
    rule = (
        "@font-face { font-family: 'Plus Jakarta Sans'; font-style: normal; "
        "font-weight: 200 800; font-display: swap; "
        f"src: url('/assets/{fonts[0]}') format('woff2'); }}\n"
        if fonts else ""
    )
    return Response(rule, media_type="text/css", headers={"Cache-Control": "no-cache"})


def mount_pages(app: FastAPI) -> None:
    # After the router, so /pages/font.css and /pages/unsupported.html are
    # answered above rather than looked for on disk.
    from homeframe.core.compress import PrecompressedFiles

    # The icons a browser asks for on every page of the admin (#383): kept a
    # day. The pages' scripts keep their names across versions and are asked
    # again each time, as before, but for the wall's boot script, which the
    # wall's page names with its version (api/runtime.py `wall_boot_version`).
    app.mount(
        "/pages",
        PrecompressedFiles(
            directory=PAGES_DIR, cache_control=icon_cache, versioned=frozenset({"wall-boot.js"})
        ),
        name="pages",
    )


#: The icons served from /pages (icon_links), kept for a day.
ICON_FILES = frozenset({"favicon.svg", "favicon-32.png", "apple-touch-icon.png"})


def icon_cache(path: str) -> str | None:
    return "public, max-age=86400" if path in ICON_FILES else None
