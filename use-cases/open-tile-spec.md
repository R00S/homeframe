# Requirements spec: open tile on an outside page

Date: 2027-01-01. Status: draft for build and review.

Use cases: `use-cases/open-tile.md` at commit `fdea53c1` (branch `buffy-framework`), agreed 2027-01-01. They are locked and this spec does not change them. Where this spec names a decision inside the use cases, it says so.

## 1. What is already known

### 1.1 Accepted code (read 2027-01-01)

Upstream `homeframe/homeframe` on `main` (`6f477555`):

- **Custom links (#339, `2ad250ec`).** A board holds up to 12 links (`Dashboard.links`, `CustomLink`, `backend/homeframe/models/dashboard.py`): `{id, label, url, icon, kids, guests}`. Addresses are validated by `check_link_url`, canonicalised by `canonical_link_url`, and the admin says the same rules in `linkUrlProblem` / `linkHref` (`frontend/src/core/custom-links.js`). The house menu opens a link in the page viewer `frontend/src/pages/window-link.js` (`openLink`), a detail screen (`detail/screen.js`) with a sandboxed frame. Before the frame is drawn, the screen asks `GET /api/links/framing` (`backend/homeframe/api/custom_links.py`, `backend/homeframe/core/framing.py`), which reads the page's own `X-Frame-Options` and `frame-ancestors` headers and answers `true`, `false` or `null`. `false` draws the plain "This page can't be shown here" message with the address; `null` shows the frame. Links are edited in Design → Boards → board → Settings → Links (`BoardLinks.tsx`).
- **Open link tiles (#409, `aa15706b`).** An `open` tile with `path: link:<id>` opens a board link in the same viewer (`window-open.js` → `openPath` → `openLink`), and `status_entity` shows a compact live status (`window-tiles.js`). Tiles are edited in the room/screen tile editor (`frontend/admin/components/RoomWindow.tsx`, reached from a screen's Edit button and from the board editor's Tiles tab), which already edits a tile's label; Arrange mode (`BoardArrange.tsx`) edits order, size, rules and device swap.

Fork branch `buffy-open-tile-url` (not in upstream `main`):

- `59cce852` adds an optional `url` on an `open` tile, validated by `check_link_url`, opening in the same viewer and framing route, with no board link or menu entry; a tile without `url` keeps opening its `path`. It keeps the url on a room republish (`api/window.py` `_keep_unmatched`, `core/window_plan.py` `Candidate`).
- `e1227d3a` stores the url in canonical form, checks handheld tiles, drops tile urls on Kid and Guest boards and refuses their framing questions, and fixes the missing-parameter error text.
- `4803f436` gates tile urls on the `custom_links` feature (hello strips them, the tap falls back to `path`), matches the framing query to the stored url, and documents Kid/Guest.
- `cf4e140f` canonicalises with browser `URL.href` rules, sends the canonical url to the framing route and opens that same url, treats a 404 from the framing route as do not open, and reloads screens when `custom_links` is switched.

Other code read and ruled out:

- The existing server-owned address allow-list is `allowed_embed_hosts` ("Sites a board may embed", `backend/homeframe/core/settings.py`, admin Settings → Network & sign-in in `frontend/admin/components/Network.tsx`, sent to the runtime by `api/runtime.py`). Today it gates only the legacy iFrame widget (`frontend/src/widgets/system.js`, `runtime/boot-surface.js` `isUrlAllowed`, which allows the screen's own host or a listed host). It is not used by custom links or open tiles.
- `backend/homeframe/api/frames.py` is photo Frame settings, not link framing. Link framing is `core/framing.py` and `api/custom_links.py`.
- `docs/CUSTOM-TILES.md` describes sandboxed third-party tile packages. That is a different feature and is not part of this fix.

### 1.2 Live state (checked 2027-01-01, given in the brief)

- The running test add-on is build `0.5.0-test.59cce852`, which is commit `59cce852` only. The later three fork commits are not on it.
- The kitchen tablet at `192.168.1.98` loads Homeframe from `https://homeframe.svenskamuskler.com` with a fresh panel token.
- The Homeframe admin is at `https://homeframe.svenskamuskler.com/admin`.
- The house menu's weather and air quality items open Homeframe's own screens and work.
- The Väder and pollen tiles open a Home Assistant page and show "Den här sidan kan inte visas här" because Home Assistant refuses to be framed from another address (its own `X-Frame-Options` / `frame-ancestors` rule, described in `docs/help/custom-links.md`). The accepted framing path reads that rule and answers refused.

**Constraint from the live state.** No code in Homeframe can make a browser frame a page that refuses framing. The Väder and pollen tiles will show inside Homeframe from `https://homeframe.svenskamuskler.com` only after Home Assistant allows framing (for example `http: use_x_frame_options: false` in `configuration.yaml`) or the tablet loads Homeframe from Home Assistant's own address. The fix must not try to bypass this; it keeps the accepted refusal path and makes the other cases (address not allowed, page does not load) work as the use cases say.

### 1.3 What must be found out and what done looks like

Gaps between the accepted code and the use cases:

1. No admin choice sets a tile's outside page (A1).
2. No address allow-list gates pages opened from tiles (A2); the existing `allowed_embed_hosts` is used only by the iFrame widget.
3. A tile whose page is not allowed does not tell the user and keep them on the board; the accepted code has no "not allowed" case (M1 alternative 1, A1 alternative 2).
4. There is no "the page did not load" message in the page area (M1 alternative 2).
5. The live build is `59cce852` only; the three later review-fix commits are not deployed.

Done looks like: every test below for M1, M1.1, A1 and A2 passes on a new fork test add-on build (not `59cce852`) on the kitchen tablet and the admin, and then the upstream rule in section 4 is met.

## 2. Smallest change that makes the use cases hold

Build on the accepted code and the four fork commits. Do not reimplement any of it. The change is:

1. **Address list (A2) = the existing server-owned `allowed_embed_hosts`.** Use the setting already shown in admin Settings → Network & sign-in as "Sites a board may embed" as the list of addresses open tiles may show. Its label/hint (and the custom-links help) must say it also covers tiles that open outside pages. No new settings store and no new admin page. The existing framing route `GET /api/links/framing` checks the current list (server-side, so it cannot be widened by board JSON) for outside pages opened from a tile, and answers whether the address is allowed separately from whether the page permits framing.
2. **Gate at the existing tile tap path.** In `window-open.js` → the existing `openLink` / framing route in `window-link.js`, ask the existing framing route before the page viewer opens for an open tile's target address. The target address is the tile's own `url`, or the address of the board link named by `path: link:<id>`. Outcomes:
   - host not on the list → plain message on the board, stay on the screen, no viewer;
   - allowed, page refuses framing → existing viewer with the existing refusal message and address;
   - allowed, page does not answer (existing route's `null`) → viewer with the page area saying it did not load and Back;
   - allowed and frameable → existing viewer frame.
   The route needs to know the open came from a tile (for the `link:<id>` case) so menu custom links keep their accepted behavior.
3. **Admin tile editor (A1).** In the existing tile editor reached from a screen (the Tiles tab / Tiles & scenes tile list that already edits a tile's name), an `open` tile gets an "Opens an outside page" choice, the existing name field, and an address field. Saving/publishing goes through the existing board/room publish path; validation reuses `linkUrlProblem` in the admin and `check_link_url` / `canonical_link_url` on the server. The room window pick API (`TilePick` in `api/window.py`, `core/window_plan.py`) carries the tile's `url` so the room publish saves it and keeps `path`, `status_entity`, icon and the keep-unmatched rule. The choice is hidden while `custom_links` is off. No new tile kind, no new editor page.
4. **Keep the accepted behavior.** Keep the three later fork commits (canonical form, feature-off gating, Kid/Guest, handheld tiles, reload on feature switch), the accepted menu custom-link behavior, and a tile without an outside page opening its `path` as today.

Explicitly not part of the change: a proxy, a new URL parser, a second framing route, a new tile kind, a new settings store, a new tile editor page, or bypassing a site's `X-Frame-Options` / `frame-ancestors`.

## 3. Requirements

- **R1 Address list (A2).** The existing server-owned setting `allowed_embed_hosts`, shown in the admin as "Sites a board may embed" under Settings → Network & sign-in, is the list of addresses open tiles may show. Its label and hint say it covers tiles that open outside pages. Entries are hosts (site name, optional port), comma-separated, as today.
- **R2 Allow rule.** An outside page opened from an open tile is allowed only when the page's host (hostname, plus the port when not the scheme default) matches an entry in the list, case-insensitive. This applies to the tile's own `url` and to a board link the tile's `path` names (`link:<id>`). An empty list refuses every outside page from a tile. There is no implicit same-host allowance for open tiles.
- **R3 List changes apply on the next tap.** Adding or removing an entry and saving in admin changes the result of the next tile tap on a screen that is already open, without a reload. The server checks the current list in the existing framing path.
- **R4 Not allowed (M1 alternative 1, A1 alternative 2).** When an open tile's page is not allowed by the list, tapping the tile shows a short plain message on the board that the page cannot be opened here, does not open the page viewer, and leaves the board as it was. The tile stays on the screen and refuses when tapped.
- **R5 Allowed page (M1 basic, M1.1).** When the page is allowed and permits framing by the screen's origin, tapping the tile opens the existing page viewer full screen, titled with the tile's name, showing the page in the existing sandboxed frame. Back, the corner close, Escape and the tablet's Back return to the board as it was left. When already back, the same back action changes nothing.
- **R6 Page refuses framing (live HA case).** When the page is allowed but its own response headers refuse framing (the existing `core/framing.py` answer `false`), the existing viewer shows the existing plain refusal message and the address, as accepted custom links do. The fix does not bypass or alter this.
- **R7 Page does not load (M1 alternative 2).** When the page is allowed but does not answer or load (the existing framing route cannot reach it), the page viewer opens and its page area shows a plain message that it did not load; Back returns to the board. No bare browser error frame is left without words.
- **R8 Tile without an outside page (M1 alternative 3, A1 alternative 3).** An open tile without `url` and without a `link:` path keeps today's behavior and opens its `path`. While `custom_links` is off: the tile editor does not offer the outside-page choice; the server does not send tile urls; a tap opens the tile's `path` as today.
- **R9 Admin tile editor (A1 basic).** In the existing tile editor reached from a screen (Screens → the screen → Edit shows, the Tiles tab / Tiles & scenes list that already edits the tile's name), an `open` tile has an "Opens an outside page" choice, the existing name field and an address field. Saving/publishing saves the address on the tile and publishes the board as today; the screen shows the tile with its name. The choice is offered only while `custom_links` is on.
- **R10 Address validation (A1 alternative 1).** A missing or badly written address (empty, not http or https, no site, spaces, name or password in it, secret query key, too long) is refused on save with a clear message saying what is wrong; nothing is saved. Reuse `linkUrlProblem` / `linkHref` in the admin and `check_link_url` / `canonical_link_url` on the server. A valid address that is not on the A2 list saves and stays on the tile; it refuses when tapped (R4).
- **R11 Kept behavior.** Kid and Guest screens never get open tile urls and their framing questions are refused. Open tile urls do not open on Homeframe for TV, the e-ink pictures or the basic view. Custom links in the house menu keep the accepted behavior; the A2 list gates pages opened from tiles only. The `custom_links` feature switch still reloads screens. Homeframe's own menu screens (weather, air quality) keep working.
- **R12 No reimplementation.** Use `check_link_url`, `canonical_link_url`, `linkUrlProblem`, `linkHref`; `core/framing.py`, `GET /api/links/framing`, `window-link.js` / `openLink` / `detail/screen.js`; the existing tile editor and board save/publish; `allowed_embed_hosts`. No new URL parser, no new framing route or proxy, no new tile kind, no new settings store.
- **R13 Upstream-ready code.** No device names, entity ids, IP addresses, personal paths or user names in the code or the diff. User-visible words in every shipped language (`frontend/src/i18n`), following `docs/TRANSLATING.md`. Docs updated (`docs/BOARDS.md`, `docs/help/custom-links.md`, the admin field hint). Changelog entry in `changelog.d/`. Unit and integration tests extended or added.
- **R14 Upstream PR rule (U1).** See section 4.

## 4. Upstream PR rule (U1)

- **No PR until the problem is solved on the fork.** Open the PR only after a new fork test add-on build (not `59cce852`) passes every test for M1, M1.1, A1 and A2 on the kitchen tablet and the admin, and the Reviewer records `PASS`.
- **One PR, built on the accepted code.** One PR to `homeframe/homeframe`, from a branch cut from upstream `main` (which has custom links #339 and open link tiles #409), built on that accepted tile code and changing it in place with the smallest change that makes the use cases hold.
- **No reimplementation in the PR.** No new URL parser, no new framing route or proxy, no new tile kind, no new settings store, no replacement of the existing framing path.
- **Zero framework files.** The PR has no `AGENTS.md`, `REPO_FRAMEWORK.md`, `use-cases/`, spec, branch timeline or other framework files. Fork `main` stays byte-identical to upstream `main`.
- **No personal data in the diff.** Search the diff for device names, entity ids, IP addresses, personal paths and user names; any hit fails the review (see `BUILD_LOOP.md`).
- **Normal upstream requirements.** Docs, changelog entry, tests, all shipped languages, and the project rules (`CONTRIBUTING.md`, `docs/UI-STANDARDS.md`, `docs/TRANSLATING.md`).
- If the problem is not solved yet, no PR is opened.

## 5. Use-case tests

Each test names the device and the method. The Reviewer runs them on the new fork test add-on build (not `59cce852`). Restore any admin settings changed by a test after it passes.

### M1 Open an outside page from a tile

**T-M1-1 (basic: allowed page opens inside Homeframe).**
- Device: Homeframe admin at `https://homeframe.svenskamuskler.com/admin`; kitchen tablet at `192.168.1.98`, Homeframe loaded from `https://homeframe.svenskamuskler.com`.
- Method: In admin Settings → Network & sign-in → "Sites a board may embed", make sure `example.com` is listed (keep other entries). In the tile editor, set the kitchen board's open tile "Väder" to open `https://example.com/` with the name "Väder"; save and publish. On the kitchen tablet, tap the "Väder" tile.
- Pass: the page loads inside Homeframe in the page viewer titled "Väder"; the frame shows `https://example.com/` (no browser error page); the viewer covers the board.

**T-M1-2 (alternative: page is not allowed).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: In Settings → Network & sign-in → "Sites a board may embed", make sure the tile's page host is not listed (for example use `https://example.org/` and do not list `example.org`); save. Set/publish the tile to that address. On the kitchen tablet, tap the tile.
- Pass: the board stays visible; a plain message on the board says the page cannot be opened here; no page viewer or frame opens; the tile stays on the screen.

**T-M1-3 (alternative: page does not load).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: Add `192.0.2.1` (TEST-NET-1, never answers) to "Sites a board may embed" and save. Set the tile address to `http://192.0.2.1/`; publish. On the kitchen tablet, tap the tile and wait up to 10 seconds.
- Pass: the page viewer opens; the page area shows a plain message that the page did not load; Back returns to the board; no bare browser error frame is shown.

**T-M1-4 (alternative: tile has no outside page; feature off).**
- Device: kitchen tablet at `192.168.1.98`; admin.
- Method: On the kitchen tablet, tap an open tile with no outside page (a `path` tile such as the shopping list, or the Väder tile with the outside-page choice off). Then turn Features → Custom links off in admin and tap a tile that has an outside page (its url is kept in the board). Turn Custom links on again afterwards.
- Pass: the tile opens its normal path/screen as today; with the feature off no page viewer opens and the tile opens its `path`; turning the feature on reloads the screens and restores the choice and behavior.

**T-M1-5 (site refuses framing: the live Home Assistant case).**
- Device: kitchen tablet at `192.168.1.98`, Homeframe loaded from `https://homeframe.svenskamuskler.com`; admin.
- Method: With the Väder or pollen tile pointing at the Home Assistant page (the live board's current setup) and that page's host listed in "Sites a board may embed" (so R2 allows it), tap the tile on the kitchen tablet.
- Pass: the existing page viewer shows the existing plain message "Den här sidan kan inte visas här" with the address; no frame is shown; Back returns to the board; nothing bypasses Home Assistant's refusal. Note: the page shows inside Homeframe only after Home Assistant allows framing or the tablet loads Homeframe from Home Assistant's own address (see 1.2); that is outside this code fix.

### M1.1 Go back to my screen

**T-M1.1-1 (back returns to the screen as left).**
- Device: kitchen tablet at `192.168.1.98`.
- Method: From T-M1-1 with the page viewer open, tap Back. Repeat with the corner close, with Escape on a keyboard, and with the tablet's Back on another open.
- Pass: the kitchen screen shows again in the same place (same tile order, page and scroll as before the tile was tapped).

**T-M1.1-2 (already back: nothing changes).**
- Device: kitchen tablet at `192.168.1.98`.
- Method: After returning to the board with no viewer open, trigger the same back action again (for example the tablet's Back).
- Pass: the board stays as it is, in the same place; no other page or viewer opens and nothing changes.

### A1 Make a tile open an outside page

**T-A1-1 (basic: set name and address, see it on the tablet).**
- Device: Homeframe admin at `https://homeframe.svenskamuskler.com/admin`; kitchen tablet at `192.168.1.98`.
- Method: Ensure `example.com` is in Settings → Network & sign-in → "Sites a board may embed" (T-A2-1). Open Screens → the kitchen screen → Edit shows (the board editor's Tiles tab / Tiles & scenes tile list) → pick the open tile "Väder" → choose "Opens an outside page" → name "Väder", address `https://example.com/` → save and publish. Look at the kitchen tablet and tap the tile.
- Pass: save and publish succeed; the kitchen tablet shows the tile named "Väder"; a tap opens `https://example.com/` inside Homeframe under the tile's name (T-M1-1).

**T-A1-2 (alternative: missing or badly written address).**
- Device: Homeframe admin at `https://homeframe.svenskamuskler.com/admin`.
- Method: In the same tile editor, choose "Opens an outside page" and try to save with an empty address, then with `not-an-address`, `javascript:alert(1)`, `ftp://example.com/` and `http://user:pw@example.com/`.
- Pass: each Save refuses and shows a clear message saying what is wrong; the board is not saved with that address.

**T-A1-3 (alternative: address not allowed by A2).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: Make sure the address's host (for example `example.org`) is not in "Sites a board may embed". In the tile editor save the tile with `https://example.org/` and publish. On the kitchen tablet, tap the tile.
- Pass: the save succeeds; the tile stays on the kitchen screen; a tap refuses with the plain message and stays on the board (T-M1-2); no viewer opens.

**T-A1-4 (alternative: feature switched off).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: Turn Features → Custom links off. Open the tile editor and look for the outside-page choice. On the kitchen tablet, tap the tile. Turn Custom links on again.
- Pass: the outside-page choice is not offered; the tile stays on the screen and a tap opens its normal path as today; turning the feature on brings the choice and behavior back after the screens reload.

### A2 Choose which addresses tiles may open

**T-A2-1 (basic: add and remove an address).**
- Device: Homeframe admin at `https://homeframe.svenskamuskler.com/admin`; kitchen tablet at `192.168.1.98`.
- Method: Settings → Network & sign-in → "Sites a board may embed": add `example.com`, save. With the tile set to `https://example.com/` (T-A1-1), tap the tile on the kitchen tablet. Then remove `example.com`, save, and tap the tile again without reloading the tablet.
- Pass: after adding and saving, the next tap opens the page (T-M1-1); after removing and saving, the next tap refuses and stays on the board (T-M1-2), with no reload of the tablet.

**T-A2-2 (alternative: empty list refuses every outside page).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: Clear the whole "Sites a board may embed" list and save. On the kitchen tablet, tap an open tile with its own address (`https://example.com/`) and an open tile that opens a board link (`path: link:<id>` with a different host).
- Pass: every outside page from a tile is refused with the stay-on-screen message; no viewer opens.

**T-A2-3 (alternative: remove an address in use).**
- Device: admin; kitchen tablet at `192.168.1.98`.
- Method: With a tile opening `https://example.com/` (T-A1-1), remove `example.com` from "Sites a board may embed" and save. Tap the tile on the kitchen tablet.
- Pass: the tile stays on the screen and refuses when tapped; the board stays visible.

### U1 Review a fix to the tile code they accepted

**T-U1-1 (alternative: no PR while the problem is not solved).**
- Device: fork repo `R00S/homeframe` branches and upstream `homeframe/homeframe` pull requests, read in a browser.
- Method: While any M1, M1.1, A1 or A2 test fails on the fork build, check the upstream pull request list for a PR from `R00S/homeframe` for this fix.
- Pass: no such PR exists.

**T-U1-2 (basic: one PR, built on the accepted code, smallest change).**
- Device: the pull request in `homeframe/homeframe`, read in a browser; the fork branch diff.
- Method: After the Reviewer records `PASS` for M1, M1.1, A1 and A2 on a new fork test add-on build on the kitchen tablet and admin, inspect the PR's base, files and diff.
- Pass: exactly one PR; its base is upstream `main` (contains custom links #339 and open link tiles #409); the diff builds on that accepted tile/link code and changes it in place (smallest change, no new URL parser, no new framing route or proxy, no reimplementation); zero framework files (`AGENTS.md`, `REPO_FRAMEWORK.md`, `use-cases/`, spec, timelines); no device names, entity ids, IP addresses, personal paths or user names in the diff; docs, changelog entry, tests and all shipped languages are present.

## 6. Decisions made in this spec

- **"The page is not allowed" (M1 alternative 1) means the A2 address list**, as A1 alternative 2 says ("the address is not allowed (A2)"). A site's own refusal to be framed (the live Home Assistant case) is not the A2 refusal; it keeps the accepted viewer message with the address (R6, T-M1-5).
- **The address settings in A2 are the existing "Sites a board may embed" setting** (`allowed_embed_hosts`). Reusing it is the smallest change and keeps one server-owned allow-list.
- **The admin flow in A1 uses the existing screen/board tile editor** (the Tiles tab / Tiles & scenes list reached from the screen), not a new editor page.
- **The A2 list gates pages opened from tiles only**, not custom links opened from the house menu, which keep their accepted behavior.
- **The "did not load" case uses the existing framing route's `null` answer** (the page does not answer from the server). A page that only the tablet cannot reach is not covered by this signal.

## 7. Method note

How the spec was derived: from the locked use cases `use-cases/open-tile.md` at `fdea53c1`; the accepted code on upstream `main` (`custom_links.py`, `core/framing.py`, `window-link.js`, `window-open.js`, `window-menu.js`, `core/custom-links.js`, `models/dashboard.py`, `api/window.py`, `api/panel_ws/hello.py`, `api/features.py`, `permissions/service.py`, `core/settings.py`, `api/runtime.py`, `docs/BOARDS.md`, `docs/help/custom-links.md`, `docs/CUSTOM-TILES.md`, `frontend/admin/components/RoomWindow.tsx`, `BoardArrange.tsx`, `BoardLinks.tsx`, `Network.tsx`); the four fork commits `59cce852`, `e1227d3a`, `4803f436`, `cf4e140f`; and the live-state facts in the brief. `api/frames.py` is photo Frame settings, not link framing; `docs/CUSTOM-TILES.md` is the separate sandboxed package-tile feature; both were read and ruled out.

Risks and edge cases checked: URL validation and canonical comparison (fixed by `e1227d3a`, `4803f436`, `cf4e140f`, kept); feature-off gating in hello and on the tile tap; Kid and Guest stripping and framing refusal; handheld tiles; room republish keeping a tile's `url`; menu custom-link behavior unchanged; server-owned list cannot be widened from board JSON; list changes apply without a screen reload; empty list; removing an entry in use; missing/bad address messages; tile without an outside page falling back to `path`; the live Home Assistant refusal (site rule, not bypassed); `https://example.com/` checked today with curl and sends no `X-Frame-Options` or CSP frame rule, so it is a frameable test page.

What was not checked: the live board JSON (whether the Väder and pollen tiles use a tile `url` or `path: link:<id>`; this spec covers both); the current entries of `allowed_embed_hosts` on the live server; whether Home Assistant has `use_x_frame_options` set (the live fact says it refuses framing from `https://homeframe.svenskamuskler.com`); the exact new message words and translations (the Coder's choice, all shipped languages); a load failure that only the tablet has and the server does not (R7 uses the server's `null` answer).

Sources: `(läst)` for code and docs read on 2027-01-01; `(testat)` for the `https://example.com/` response headers checked with curl on 2027-01-01; `(extrapolerat)` for the chosen admin path and list reuse; live-state facts are taken from the brief and not re-checked by the Planner.
