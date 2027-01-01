# Requirements spec: open tiles, the house menu, weather and air quality screens

Date: 2027-01-01. Status: draft for build and review.

Actors: household member (at the kitchen tablet), household admin (Roos in the Homeframe admin), Homeframe upstream devs.

Use cases covered (11, all locked and untouched):

- `use-cases/open-tile.md` at `fdea53c1`, with the agreed M2 added at `dc5fb387` (branch `buffy-framework`): M1, M1.1, M2, A1, A2, U1 (6).
- `use-cases/menu-tiles-air.md` at `0039ce76` on branch `buffy-framework` (agreed 2027-01-01; the same file as `84b463ab` with the agreed update that makes M1 include the air quality screen and drops the weather-days use case that already works): M1, M2, M3, A1, A2 (5).

The use case files are locked. This spec does not change them. Where this spec settles a meaning inside a use case, it says so.

## 1. What is already known

### 1.1 Current build and round 3 evidence

- Code branch `buffy-open-tile-url` at `efd16f5b`, base upstream `homeframe/homeframe` `main` at `6f477555`.
- A fresh Reviewer round 3 gave **PASS** on `efd16f5b` for every use case in `use-cases/open-tile.md`, on the kitchen tablet at `192.168.1.98` and in the Homeframe admin. The review is `research/2027-01-01-open-tile-build-review.md`; the test protocol is `use-cases/test-protocol-open-tile.md`. Both are in the working folder.
- Round 3 left these checks open: M2 alternative (live value has no data), M1.1 corner close, Escape and tablet Back, M1.1 already back, and U1 PR inspection (no PR is opened yet).
- Test add-on `0.5.0-test.efd16f5b` is installed and started. Live add-on `0.5.0` is untouched and stopped.
- The kitchen tablet loads Homeframe from `https://homeframe.svenskamuskler.com`; the admin is at `https://homeframe.svenskamuskler.com/admin`; Home Assistant is at `https://hemmapaj.svenskamuskler.com`.
- The live board `kitchen-window` is restored to version 54: open tiles Väder (`path: link:weather`, `status_entity: weather.forecast_home`) and Pollen (`path: link:pollen`, `status_entity: sensor.dagens_pollen`), no tile `url`; `allowed_embed_hosts` is `example.com`; `custom_links` is on.
- On the tablet, Väder shows a weather icon and `0°`; Pollen shows a fan icon and `Låg`. Neither shows `Öppna`.
- Homeframe's own weather screen opens from the menu and shows today and the coming days. That is why the earlier weather-days use case was dropped at `0039ce76`; it needs no work.
- The house menu today also lists the board's custom links at the end of the menu. There is no Luftkvalitet item in the menu and no Homeframe air quality screen today.
- The air quality feature and its admin page exist: Settings → Calendars & weather → Air, pollen and UV, and the `air_quality` feature switch.
- Round 3 test T-M1-5 showed that with `hemmapaj.svenskamuskler.com` allowed, tapping the live Väder tile (`path: link:weather`) opens the viewer with the refusal message `Den här sidan kan inte visas här` and the Home Assistant address, and no frame. Home Assistant sends `X-Frame-Options: SAMEORIGIN`; the Homeframe page and the Home Assistant page are on different addresses, so the browser refuses the frame. Nothing bypasses this.

### 1.2 Accepted code (read 2027-01-01)

Upstream `homeframe/homeframe` `main` (`6f477555`):

- **Custom links (#339, `2ad250ec`).** A board holds up to 12 links (`Dashboard.links`, `CustomLink`, `backend/homeframe/models/dashboard.py`): `{id, label, url, icon, kids, guests}`. Addresses are validated by `check_link_url`, canonicalised by `canonical_link_url`, and the admin says the same rules in `linkUrlProblem` / `linkHref` (`frontend/src/core/custom-links.js`). The house menu opens a link in the page viewer `frontend/src/pages/window-link.js` (`openLink`), a detail screen (`detail/screen.js`) with a sandboxed frame. Before the frame is drawn, the screen asks `GET /api/links/framing` (`backend/homeframe/api/custom_links.py`, `backend/homeframe/core/framing.py`), which reads the page's own `X-Frame-Options` and `frame-ancestors` headers and answers `true`, `false` or `null`. `false` draws the plain "This page can't be shown here" message with the address; `null` shows the frame. Links are edited in Design → Boards → board → Settings → Links (`BoardLinks.tsx`).
- **Open link tiles (#409, `aa15706b`).** An `open` tile with `path: link:<id>` opens a board link in the same viewer (`window-open.js` → `openPath` → `openLink`), and `status_entity` shows a compact live status (`window-tiles.js`). Tiles are edited in the room/screen tile editor (`frontend/admin/components/RoomWindow.tsx`, reached from a screen's Edit button and from the board editor's Tiles tab), which already edits a tile's label; Arrange mode (`BoardArrange.tsx`) edits order, size, rules and device swap.
- **Air quality (#350).** `backend/homeframe/air/` finds the house's air, pollen, UV, CO2 and humidity sensors in Home Assistant (`service.py`), reads them (`levels.py`) and holds the settings and limits (`settings.py`). `GET /api/air/now` is the screens' route: it returns only the notices worth saying when a reading is bad or a room is stuffy, damp or dry; `[]` when the feature is off or all is fine. `GET /api/air` and `PUT /api/air` are admin routes: settings, found sensors and readings, and the `on` switch (the `air_quality` feature). The admin page is `frontend/admin/components/AirQuality.tsx`. There is no screen route for the current readings and no air quality screen in the house menu.
- **Weather screen.** The house menu's weather entry (`frontend/src/pages/window-menu.js`, `openWeather`) opens `weatherSheet` (`frontend/src/pages/window-house-sheets.js`) with today and the next days. The menu currently also adds `...boardLinks().map(...)` to `houseEntries()`, so outside pages appear in the menu.

Fork branch `buffy-open-tile-url` (not in upstream `main`):

- `59cce852` adds an optional `url` on an `open` tile, validated by `check_link_url`, opening in the same viewer and framing route, with no board link or menu entry; a tile without `url` keeps opening its `path`. It keeps the url on a room republish (`api/window.py` `_keep_unmatched`, `core/window_plan.py` `Candidate`).
- `e1227d3a` stores the url in canonical form, checks handheld tiles, drops tile urls on Kid and Guest boards and refuses their framing questions, and fixes the missing-parameter error text.
- `4803f436` gates tile urls on the `custom_links` feature (hello strips them, the tap falls back to `path`), matches the framing query to the stored url, and documents Kid/Guest.
- `cf4e140f` canonicalises with browser `URL.href` rules, sends the canonical url to the framing route and opens that same url, treats a 404 from the framing route as do not open, and reloads screens when `custom_links` is switched.
- `f6c11dd0` gates open tile pages (the tile's own url and a board link its `path` names) by the server-owned `allowed_embed_hosts` list, adds the "Opens an outside page" choice and address field to the existing tile editor, and keeps the accepted framing refusal path.
- `2482ce35` keeps an open tile's `icon`, `status_entity`, `path` and `url` through the tile editor save and room publish; a second open tile is kept too.
- `efd16f5b` keeps the board name through a room tile save.

Other code read and ruled out:

- The existing server-owned address allow-list is `allowed_embed_hosts` ("Sites a board may embed", `backend/homeframe/core/settings.py`, admin Settings → Network & sign-in in `frontend/admin/components/Network.tsx`). Today it gates pages opened from tiles through `GET /api/links/framing`; menu custom links are not gated by it.
- `backend/homeframe/api/frames.py` is photo Frame settings, not link framing. Link framing is `core/framing.py` and `api/custom_links.py`.
- `docs/CUSTOM-TILES.md` describes sandboxed third-party tile packages. That is a different feature and is not part of this spec.
- `window-tiles.js` `statusValue` returns `{value: '—', compact, icon: own}` when a tile's `status_entity` is missing, unavailable or unknown. That is not the tile's normal text.

### 1.3 The M3 conflict and the condition for M3 to pass on the kitchen tablet

Locked M3 (menu-tiles-air) says the Väder or Pollen tile opens the Home Assistant page inside Homeframe under the tile's name, with no "cannot be shown" message. Round 3 showed that the live Väder tile with `path: link:weather` does **not** open the Home Assistant page on the kitchen tablet when Homeframe is loaded from `https://homeframe.svenskamuskler.com`: Home Assistant sends `X-Frame-Options: SAMEORIGIN`, Home Assistant is at `https://hemmapaj.svenskamuskler.com`, and the two are different sites. The browser refuses the frame, and Homeframe's viewer correctly shows `Den här sidan kan inte visas här`.

The cause is outside Homeframe. No Homeframe code can make a browser frame a page that refuses framing. This spec adds no app-side workaround: no proxy, no server fetch of the page, and no bypass or removal of the page's framing headers. The refusal path stays as tested in T-OT-M1-5.

M3 can pass on the named device (kitchen tablet at `192.168.1.98`) only when all of these are true:

1. **The Home Assistant page's host is on the allowed list.** Add `hemmapaj.svenskamuskler.com` in admin Settings → Network & sign-in → Sites a board may embed and save. Without this, a tile tap refuses as "not allowed" before framing is checked. This is test setup; restore the list after tests unless the household keeps it.
2. **One of these two conditions holds (Roos's decision):**
   - **Home Assistant allows framing from Homeframe's address.** Add
     ```yaml
     http:
       use_x_frame_options: false
     ```
     to Home Assistant's `configuration.yaml` and restart Home Assistant (the same two ways in `docs/help/custom-links.md`). This lets any site frame Home Assistant and has a security trade-off. It changes production Home Assistant, so it is Roos's decision and needs his yes.
   - **The kitchen tablet loads Homeframe from Home Assistant's own address.** Open the Homeframe add-on page at `https://hemmapaj.svenskamuskler.com` (the same scheme, host and port as Home Assistant), so Homeframe and Home Assistant are the same site and `SAMEORIGIN` allows the frame. This changes the tablet's Homeframe address, so it is also Roos's decision.
3. **The tile points at the Home Assistant page.** With the live board that is `path: link:weather` or `path: link:pollen`; with the admin tile editor it is the tile's own address set in A1 (MT-A1). Both are covered by this spec.

If Roos chooses neither condition, M3 cannot pass on the named device. It stays a known external block; it is not a build failure and no app workaround is added. The test that proves M3 is **T-MT-M3-1**; the load-failure alternative is **T-MT-M3-2**. The Reviewer records the chosen condition in the test protocol. If a condition is chosen, the refusal path still stays for other sites that refuse framing (T-OT-M1-5).

### 1.4 What the current build satisfies and what needs code

Current build = fork branch `buffy-open-tile-url` at `efd16f5b`.

| Area | Use case | Current build `efd16f5b` | Needs code? |
|---|---|---|---|
| Tile's optional outside address | open-tile A1 | Satisfied: the tile editor has "Opens an outside page", name and address; validation reuses `linkUrlProblem` / `linkHref` and `check_link_url` / `canonical_link_url`; save/publish keeps board name, icon, live status, path and url; the url is stored in canonical form. Tested T-A1-1..4 and round 3 Step 2. | No. Keep and retest. |
| Allowed hosts | open-tile A2 | Satisfied: `allowed_embed_hosts` ("Sites a board may embed") gates pages opened from tiles (own url and `path: link:<id>`); host and non-default port match; empty list refuses all; removing an entry in use refuses on the next tap; changes apply without a tablet reload. Tested T-A2-1..3 and T-M1-2. | No. Keep and retest. |
| Custom links feature on or off | open-tile A1/M1 | Satisfied: with `custom_links` off the tile editor hides the outside-page choice and address field, the server does not send tile urls, no page viewer opens and the tile stays on the board; turning it on reloads screens and restores the choice and address. With a tile whose `path` names a board link, no board links are sent while the feature is off, so no menu link screen opens (existing base behavior). Tested T-M1-4 and T-A1-4. | No for the tile gate. Menu change is below. |
| Back and close step | open-tile M1.1 | Built: the accepted detail screen has the in-app Back pill, the corner close, Escape and the tablet's Back. Round 3 tested the Back pill only (T-M1.1-1 PASS); corner close, Escape, tablet Back and T-M1.1-2 (already back) were not device-tested because the round 3 brief allowed only the Back pill. | No code expected; Reviewer must test the remaining exits. Fix only if a test fails. |
| Live status the tile keeps | open-tile M2 | Basic satisfied: Väder shows a weather icon and `0°`, Pollen shows a fan icon and `Låg`, after open/Back and after a tile-editor save. Not satisfied for the no-data alternative: `statusValue` shows `—`, while locked M2 says the tile shows its normal text. | Yes: small fallback in `window-tiles.js` when `status_entity` is missing, unavailable or unknown: return the tile's normal text (its configured value, else `Öppna`) with its own icon; restore the forecast when data returns. |
| Menu shows only Homeframe's own pages | menu-tiles-air M1 | Partly: the weather entry and Homeframe weather screen work. The menu still lists board custom links (outside pages). There is no Luftkvalitet entry. | Yes: remove board custom link entries from the house menu; add the Luftkvalitet entry opening Homeframe's own air quality screen; hide Luftkvalitet when `air_quality` is off. Keep board links as tile path targets and in the admin Links editor. |
| Air quality screen | menu-tiles-air M2 | Not built: the air service, sensors, readings, bands, limits and admin page exist, but no screen shows outdoor air, pollen, UV and indoor air with values and meaning. `GET /api/air` is admin-only; `GET /api/air/now` returns only notices when something is bad. | Yes: new air quality screen opened from Luftkvalitet using the existing air service and limits, plus a screen-readable route for the current readings that is not admin-only. Show every category with its value and meaning; say what is missing when a reading is absent. Back returns. |
| Air quality feature on or off | menu-tiles-air A2 | Partly: the `air_quality` switch and settings exist in Settings → Calendars & weather → Air, pollen and UV and in Features; sensors and limits are kept when off. The menu item does not exist yet. | Yes as part of M1/M2: the Luftkvalitet menu entry and screen follow the switch; screens refresh when it changes, using the existing feature-switch behavior. |
| HA page on a tile without a menu item | menu-tiles-air A1 | Satisfied by the tile's own address path (see open-tile A1); setting a tile address adds no menu item. The menu must first stop listing board links (M1) for "the menu does not change" to hold with the live board's links. Tile keeps its icon and mini forecast through save/publish (round 3 fix). | No extra code beyond M1; test on the tablet and admin. |
| Open a Home Assistant page from a tile | menu-tiles-air M3 | App behavior satisfied for an allowed page that permits framing: the existing viewer opens `https://example.com/` (T-OT-M1-1) and correctly refuses HA while HA refuses framing (T-OT-M1-5). On the named device the live HA page is blocked by HA's `X-Frame-Options: SAMEORIGIN`, outside the app. | No app workaround. M3 passes only with a condition in 1.3 (Roos's decision), then test T-MT-M3-1. |
| Upstream PR rule | open-tile U1 | No PR exists (T-U1-1 PASS). No PR opens while the problem is unsolved. | No code; follow section 4 and T-OT-U1-1/2. |

## 2. Smallest change that makes all the use cases hold

Build on the accepted code and the fork commits; do not reimplement any of it.

1. **House menu (MT-M1).** In `frontend/src/pages/window-menu.js`, stop adding `boardLinks()` to `houseEntries()`. Add a Luftkvalitet entry, shown only while `air_quality` is on, that opens Homeframe's own air quality screen; keep the weather entry and Homeframe's weather screen. Other Homeframe-own menu entries stay as they are. Board links stay in the board data and in Design → Boards → Settings → Links, and an open tile's `path: link:<id>` still resolves to its board link. Update the custom-links help and feature text that says links are in the menu, and the air-quality help, to match M1/M2. No new link store and no new menu system.
2. **Air quality screen (MT-M2).** Add Homeframe's own air quality screen, opened from Luftkvalitet, on the existing house sheet/page path and Back behavior. It shows outdoor air, pollen, UV and indoor air, each with its value and what it means (using the existing `backend/homeframe/air/` discovery, `levels.py` bands/notices and the household's limits), and says what is missing when a reading is absent while showing the readings it has. It needs a screen-readable route for the current readings that is not admin-only; reuse the air service rather than duplicating sensor discovery or limits. Add the screen's words in every shipped language (`frontend/src/i18n`) and unit tests.
3. **Air quality switch (MT-A2).** Keep the existing `air_quality` switch and its settings page; make the Luftkvalitet menu entry and screen follow the switch, and refresh open screens when the switch changes, as other feature switches do. No new switch and no new settings store.
4. **Keep open tile behavior (OT-M1, M1.1, A1, A2, U1).** Keep the four fork behavior commits and the round 2/3 fixes: optional tile url, canonical form, `custom_links` gating, Kid/Guest stripping and framing refusal, handheld tiles, room publish keeping `url`/`path`/`icon`/`status_entity` and board name, canonical framing query, 404 = do not open, reload on feature switch, allowed-hosts gate, tile editor. Keep the accepted menu custom-link viewer behavior and framing refusal path for sites that refuse framing.
5. **Live mini forecast fallback (OT-M2 alternative).** In `frontend/src/pages/window-tiles.js`, when an open tile's `status_entity` is missing, unavailable or unknown, show the tile's normal text (the tile's configured value, else `"Öppna"`) with its own icon instead of `—`; when the entity has data again, show the live mini forecast again. Add a unit test.
6. **M3 condition.** No app code. M3 on the kitchen tablet uses the condition chosen by Roos in 1.3; the app keeps the existing allowed-hosts gate and framing refusal path.

Explicitly not part of the change: a proxy, a new URL parser, a new framing route, a new tile kind, a new settings store, a new tile editor page, bypassing or removing a site's `X-Frame-Options` / `frame-ancestors`, a new air sensor discovery path, new air limits or a new admin air page, or a second weather screen.

## 3. Requirements

- **R1 House menu shows only Homeframe's own pages (MT-M1).** The house menu lists Homeframe's own entries only. Väder opens Homeframe's own weather screen; Luftkvalitet opens Homeframe's own air quality screen. No outside page appears in the menu: no board custom link and no address from a tile or a board link. Setting a tile's outside address adds nothing to the menu. When the `air_quality` feature is off, Luftkvalitet is not in the menu.
- **R2 Air quality screen (MT-M2).** Tapping Luftkvalitet opens Homeframe's own air quality screen. It shows outdoor air, pollen, UV and indoor air with their values and what they mean, from the house's Home Assistant sensors and the household's air settings. When a reading is missing, the screen shows what it has and says what is missing. Back returns to the menu/screen the user came from. The screen follows the same language and accessibility standards as other house sheets.
- **R3 Air quality screen on or off (MT-A2).** The existing `air_quality` switch in Settings → Calendars & weather → Air, pollen and UV and in Features turns the air quality screen on or off. The Luftkvalitet menu entry follows: when on, it shows and opens the screen; when off, it is gone from the menu. Turning it off keeps the sensors, levels and other air settings for when it is turned on again.
- **R4 Open a Home Assistant page from a tile (MT-M3).** When the tile's page is allowed by the address list and the page permits framing by the screen's origin, tapping the Väder or Pollen tile opens the Home Assistant page inside Homeframe in the page viewer, under the tile's name, with no "cannot be shown" message. Back returns to the kitchen screen as it was left, with the tile's mini forecast. When the page does not load, the page area says it did not load and Back returns. On the named device (kitchen tablet at `192.168.1.98`), this passes only with the conditions in 1.3; Roos decides between Home Assistant allowing framing and loading Homeframe from Home Assistant's address. No app-side workaround is added.
- **R5 Put a Home Assistant page on a tile without a menu item (MT-A1).** In the existing screen/tile editor, the household admin gives an open tile a name and the page's address, saves, and the tile opens the page (R4). The tile keeps its icon and live mini forecast, and the menu does not change. Missing, badly written or rejected addresses are refused on save with a clear message saying what is wrong. When `custom_links` is off, the outside-page choice is not offered. A valid address that is not on the allowed list saves and stays on the tile; it refuses when tapped.
- **R6 Open an outside page from a tile (OT-M1).** Tapping an open tile whose page is allowed opens the page inside Homeframe in the existing page viewer under the tile's name, with Back (R7). A page that is not allowed by the address list shows a short plain message on the screen that the page cannot be opened here, does not open the viewer, and leaves the screen as it was. A page that is allowed but does not load opens the page viewer with a plain message that it did not load and Back. An open tile with no outside page behaves as today and opens its normal path/view.
- **R7 Back and close step (OT-M1.1).** Back, the corner close, Escape on a keyboard and the tablet's Back return to the board as it was left (same place, order, page and scroll). When already back, the same back action changes nothing. The existing viewer provides these; the Reviewer tests the exits not device-tested in round 3.
- **R8 Keep the tile's live mini forecast (OT-M2).** An open tile with a live status keeps showing its live mini forecast, such as the weather icon and temperature or the pollen level, instead of the word "Öppna", after opening and going back and after a tile-editor save. When the live value has no data right now, the tile shows its normal text (its configured value, else "Öppna") and the forecast returns when data comes back. The current build shows `—`; 2.5 fixes that.
- **R9 Allowed addresses for tiles (OT-A2).** The existing server-owned `allowed_embed_hosts` setting, shown in admin Settings → Network & sign-in as "Sites a board may embed", is the list of hosts open tiles may show. Its label and hint say it also covers tiles that open outside pages. Entries are hosts (hostname, optional non-default port), comma-separated. A page opened from a tile is allowed only when its host matches an entry, case-insensitive; an empty list refuses every outside page from a tile; there is no implicit same-host allowance for tile pages. Adding or removing an entry applies on the next tap without reloading the screen. The list gates pages opened from tiles (the tile's own `url` and a board link named by `path: link:<id>`); no other accepted page path is gated by it.
- **R10 Admin tile editor and validation (OT-A1, MT-A1).** In the existing tile editor reached from a screen (Tiles tab / Tiles & scenes list that already edits the tile's name), an `open` tile has "Opens an outside page", the existing name field and an address field. Saving/publishing saves the address on the tile and publishes the board as today; the board name and the open tile's `path`, `icon` and `status_entity` are kept. A missing or badly written address (empty, not http or https, no site, spaces, name or password in it, secret query key, too long) is refused on save with a clear message; nothing is saved. Reuse `linkUrlProblem` / `linkHref` in the admin and `check_link_url` / `canonical_link_url` on the server.
- **R11 Custom links feature on or off (OT-A1, MT-A1).** While `custom_links` is off: the tile editor does not offer the outside-page choice and address field; the server does not send tile urls; a tap opens no page viewer and stays on the board (a tile with a normal path opens it; a `path: link:<id>` tile has no board link to open, as today); no outside page appears in the menu. Turning `custom_links` on reloads screens and restores the choice, stored address and page opening.
- **R12 Tile's optional outside address and kept behavior (OT-M1, OT-A1, OT-M2).** An `open` tile may carry an optional canonical `url` beside `path`, validated by `check_link_url` and stored only in the board config. A tile without `url` and without a `link:` path opens its `path` as today. Kid and Guest screens never get open tile urls and their framing questions are refused. Open tile urls do not open on Homeframe for TV, the e-ink pictures or the basic view. A room publish keeps an open tile's `url`, `path`, `icon` and `status_entity` and the board name. The tile editor keeps a second open tile and keeps the live status.
- **R13 No app-side workaround; no reimplementation (MT-M3, OT-M1, U1).** Keep Homeframe's framing check and refusal path; do not proxy, fetch, strip or alter a page's framing headers. Reuse `check_link_url`, `canonical_link_url`, `linkUrlProblem`, `linkHref`; `core/framing.py`, `GET /api/links/framing`, `window-link.js` / `openLink` / `detail/screen.js`; the existing tile editor and board save/publish; `allowed_embed_hosts`; the existing house menu, weather sheet and detail screen; the existing air service, settings, limits and admin page. No new URL parser, no new framing route or proxy, no new tile kind, no new settings store, no new tile editor page, no duplicate air sensor discovery or limits.
- **R14 Upstream-ready code.** No device names, entity ids, IP addresses, personal paths or user names in the code or the diff. User-visible words in every shipped language (`frontend/src/i18n`), following `docs/TRANSLATING.md`. Docs updated (`docs/BOARDS.md`, `docs/help/custom-links.md`, `docs/help/air-quality.md`, the admin field hints, feature text that says where links appear). Changelog entry in `changelog.d/`. Unit and integration tests extended or added for the menu change, the air quality screen and the M2 fallback.
- **R15 Upstream PR rule (U1).** See section 4.

## 4. Upstream PR rule (U1)

- **No PR until the problem is solved on the fork.** Open the PR only after a new fork test add-on build (not `efd16f5b`) passes every test below for the locked use cases on the kitchen tablet and the admin, with the M3 condition chosen by Roos in 1.3, and the Reviewer records `PASS`.
- **One PR, built on the accepted code.** One PR to `homeframe/homeframe`, from a branch cut from upstream `main` (which has custom links #339 and open link tiles #409), built on that accepted tile/link code and changing it in place with the smallest change that makes the use cases hold. The menu and air quality changes build on Homeframe's accepted menu and air-quality code (#350) and add no new settings store.
- **No reimplementation in the PR.** No new URL parser, no new framing route or proxy, no new tile kind, no new settings store, no replacement of the existing framing path, weather screen or air service.
- **Zero framework files.** The PR has no `AGENTS.md`, `REPO_FRAMEWORK.md`, `use-cases/`, spec, branch timeline or other framework files. Fork `main` stays byte-identical to upstream `main`.
- **No personal data in the diff.** Search the diff for device names, entity ids, IP addresses, personal paths and user names; any hit fails the review (see `BUILD_LOOP.md`).
- **Normal upstream requirements.** Docs, changelog entry, tests, all shipped languages, and the project rules (`CONTRIBUTING.md`, `docs/UI-STANDARDS.md`, `docs/TRANSLATING.md`).
- If the problem is not solved yet, no PR is opened.

## 5. Use-case tests

Each test names the device and the method. The Reviewer runs them on a new fork test add-on build (not `efd16f5b`) with the kitchen tablet at `192.168.1.98` and the admin at `https://homeframe.svenskamuskler.com/admin`, unless the test says otherwise. Restore every admin setting and board change after a test passes. Open-tile test names keep the round 3 names with the `T-OT-` prefix (T-OT-M1-1 is the earlier T-M1-1); menu-tiles-air tests use `T-MT-`.

### Household member

#### Open-tile M1: open an outside page from a tile

**T-OT-M1-1 (basic: allowed page opens inside Homeframe).**
- Device: admin; kitchen tablet.
- Method: In Settings → Network & sign-in → Sites a board may embed, make sure `example.com` is listed (keep other entries). In the tile editor, set the kitchen board's open tile "Väder" to open `https://example.com/` with the name "Väder"; save and publish. On the tablet, tap the "Väder" tile.
- Pass: the page loads inside Homeframe in the page viewer titled "Väder"; the frame shows `https://example.com/` (no browser error page); the viewer covers the board.

**T-OT-M1-2 (alternative: page is not allowed).**
- Device: admin; kitchen tablet.
- Method: Make sure the tile's page host is not in Sites a board may embed (for example use `https://example.org/` and do not list `example.org`); save. Set/publish the tile to that address. On the tablet, tap the tile.
- Pass: the board stays visible; a plain message on the board says the page cannot be opened here; no page viewer or frame opens; the tile stays on the screen.

**T-OT-M1-3 (alternative: page does not load).**
- Device: admin; kitchen tablet.
- Method: Add `192.0.2.1` (TEST-NET-1, never answers) to Sites a board may embed and save. Set the tile address to `http://192.0.2.1/`; publish. On the tablet, tap the tile and wait up to 10 seconds.
- Pass: the page viewer opens; the page area shows a plain message that the page did not load; Back returns to the board; no bare browser error frame is shown.

**T-OT-M1-4 (alternative: tile has no outside page; feature off).**
- Device: kitchen tablet; admin.
- Method: On the tablet, tap an open tile with no outside page (a `path` tile such as the shopping list, or the "Väder" tile with the outside-page choice off). Then turn Features → Custom links off in admin and tap a tile that has an outside page (its url stays in the board). Turn Custom links on again afterwards.
- Pass: the tile opens its normal path/screen as today; with the feature off no page viewer opens, no outside page appears in the menu and the tile stays on the board (a tile whose `path` names a board link has no link to open while links are off); turning the feature on reloads the screens and restores the choice and behavior.

**T-OT-M1-5 (site refuses framing: the live Home Assistant case).**
- Device: kitchen tablet loaded from `https://homeframe.svenskamuskler.com`; admin.
- Method: With the "Väder" tile pointing at the Home Assistant page (the live board's `path: link:weather`, no tile url) and `hemmapaj.svenskamuskler.com` listed in Sites a board may embed, tap the tile on the tablet.
- Pass: the existing page viewer shows the existing plain message `Den här sidan kan inte visas här` with the address; no frame is shown; Back returns to the board; nothing bypasses Home Assistant's refusal. Note: the page shows inside Homeframe only with the condition in 1.3 (T-MT-M3-1); that condition is outside this refusal check.

#### Open-tile M1.1: go back to my screen

**T-OT-M1.1-1 (back returns to the screen as left).**
- Device: kitchen tablet.
- Method: From T-OT-M1-1 with the page viewer open, tap Back. Repeat on another open with the corner close (✕), with Escape on a keyboard, and with the tablet's Back control (when the test brief allows it).
- Pass: the kitchen screen shows again in the same place (same tile order, page and scroll as before the tile was tapped, with the tile's live values).

**T-OT-M1.1-2 (already back: nothing changes).**
- Device: kitchen tablet.
- Method: After returning to the board with no viewer open, trigger the same back action again (use the tablet's Back control when the test brief allows it).
- Pass: the board stays as it is, in the same place; no other page or viewer opens and nothing changes.

#### Open-tile M2: keep the tile's mini forecast

**T-OT-M2-1 (basic: live mini forecast stays).**
- Device: kitchen tablet.
- Method: Look at the kitchen board before tapping a tile, after tapping "Väder" and going back, and after a tile-editor save of the board.
- Pass: "Väder" shows a weather icon and temperature; "Pollen" shows its icon and live value; neither shows `Öppna`; the mini forecast is still there after Back and after the save.

**T-OT-M2-2 (alternative: live value has no data).**
- Device: admin; kitchen tablet.
- Method: On a test tile or a board copy, point `status_entity` at an entity that is unavailable or unknown (or use an air/weather entity with no data right now), publish, and look at the tile. Restore the tile's `status_entity` afterwards and wait for live data to return.
- Pass: while the entity has no data, the tile shows its normal text (its configured value, else `Öppna`), not a dash `—`; when data returns, the live mini forecast shows again. Note: build `efd16f5b` shows `—`; this test fails until the fix in 2.5 is built.

#### Menu-tiles-air M1: see only Homeframe's own pages in the menu

**T-MT-M1-1 (basic: menu has only Homeframe's own pages).**
- Device: kitchen tablet; admin.
- Method: With `air_quality` on, `custom_links` on, and the kitchen board holding at least one board custom link (the live links or a test link), open the house menu on the tablet. Tap "Väder" and go back; tap "Luftkvalitet" and go back.
- Pass: "Väder" and "Luftkvalitet" are in the menu. Tapping "Väder" opens Homeframe's own weather screen. Tapping "Luftkvalitet" opens Homeframe's own air quality screen (T-MT-M2-1). No entry for any outside page is in the menu (no board link, no Home Assistant page, no `example.com` entry).

**T-MT-M1-2 (alternative: air quality feature off).**
- Device: admin; kitchen tablet.
- Method: In Settings → Calendars & weather → Air, pollen and UV (or Features), switch Air quality, pollen and UV off and save. Open the menu on the tablet. Switch it on again afterwards.
- Pass: "Luftkvalitet" is not in the menu while the feature is off; turning it on brings it back.

#### Menu-tiles-air M2: open the air quality screen from the menu

**T-MT-M2-1 (basic: air quality screen shows the four groups).**
- Device: kitchen tablet; admin.
- Method: With `air_quality` on and the house's air, pollen and UV sensors found in admin Settings → Calendars & weather → Air, pollen and UV, tap "Luftkvalitet" in the menu on the tablet. Tap Back.
- Pass: Homeframe's own screen shows outdoor air, pollen, UV and indoor air, each with its current reading and what it means (its band/word). If the house has no sensor for one group, that group is covered by T-MT-M2-2. Back returns to the menu/screen the user came from.

**T-MT-M2-2 (alternative: a reading is missing).**
- Device: admin; kitchen tablet.
- Method: Make one air, pollen, UV or indoor reading missing (use an unavailable/unknown sensor, or place one sensor off in the admin Air page), then reopen "Luftkvalitet" on the tablet. Restore the setting/sensor afterwards.
- Pass: the screen shows the readings it has and says what is missing; the rest of the screen still shows its values and meanings; Back returns.

#### Menu-tiles-air M3: open a Home Assistant page from a tile

**T-MT-M3-1 (basic: Home Assistant page opens inside Homeframe; the test that proves M3).**
- Device: kitchen tablet at `192.168.1.98`, Homeframe loaded from the address chosen in 1.3; admin.
- Method: Record in the test protocol which condition Roos chose: (a) Home Assistant has `http: use_x_frame_options: false` in `configuration.yaml` and was restarted, or (b) the tablet loads Homeframe from `https://hemmapaj.svenskamuskler.com`. Make sure `hemmapaj.svenskamuskler.com` is in Sites a board may embed. Have the "Väder" and "Pollen" tiles point at their Home Assistant pages (the live `path: link:weather` / `path: link:pollen`, or the tile's own address set in T-MT-A1-1). On the tablet, tap "Väder"; go back; tap "Pollen".
- Pass: each tap opens the page viewer full screen titled with the tile's name; the Home Assistant page shows inside the frame; no message says the page cannot be shown here; Back returns to the kitchen screen as it was left, with the mini forecast. If Roos has chosen neither condition, this test is blocked by the external Home Assistant refusal and is not counted as a build failure; no app workaround is allowed.

**T-MT-M3-2 (alternative: page does not load).**
- Device: kitchen tablet.
- Method: Have an allowed open tile point at an address that does not answer (the allowed unreachable test address from T-OT-M1-3; never stop production Home Assistant for the test). Tap the tile and wait up to 10 seconds.
- Pass: the page viewer opens; the page area says the page did not load; Back returns to the kitchen screen.

### Household admin

#### Open-tile A1: make a tile open an outside page

**T-OT-A1-1 (basic: set name and address, see it on the tablet).**
- Device: admin; kitchen tablet.
- Method: Ensure `example.com` is in Sites a board may embed (T-OT-A2-1). Open Screens → the kitchen screen → Edit shows (the board editor's Tiles tab / Tiles & scenes tile list) → pick the open tile "Väder" → choose "Opens an outside page" → name "Väder", address `https://example.com/` → save and publish. Look at the tablet and tap the tile.
- Pass: save and publish succeed; the tablet shows the tile named "Väder"; a tap opens `https://example.com/` inside Homeframe under the tile's name (T-OT-M1-1).

**T-OT-A1-2 (alternative: missing or badly written address).**
- Device: admin.
- Method: In the same tile editor, choose "Opens an outside page" and try to save with an empty address, then with `not-an-address`, `javascript:alert(1)`, `ftp://example.com/` and `http://user:pw@example.com/`.
- Pass: each Save refuses and shows a clear message saying what is wrong; the board is not saved with that address.

**T-OT-A1-3 (alternative: address not allowed by A2).**
- Device: admin; kitchen tablet.
- Method: Make sure the address's host (for example `example.org`) is not in Sites a board may embed. In the tile editor save the tile with `https://example.org/` and publish. On the tablet, tap the tile.
- Pass: the save succeeds; the tile stays on the kitchen screen; a tap refuses with the plain message and stays on the board (T-OT-M1-2); no viewer opens.

**T-OT-A1-4 (alternative: feature switched off).**
- Device: admin; kitchen tablet.
- Method: Turn Features → Custom links off. Open the tile editor and look for the outside-page choice. On the tablet, tap the tile. Turn Custom links on again.
- Pass: the outside-page choice is not offered; the tile stays on the screen and a tap opens no page viewer (it opens its normal path when it has one); turning the feature on brings the choice and behavior back after the screens reload.

**T-OT-A1-5 (basic: save keeps the tile's icon, live value and board name).**
- Device: admin; kitchen tablet.
- Method: Save/publish the kitchen board from the tile editor with no open-tile change, then with the "Väder" tile's address set, then with it cleared. Check the board JSON and the tablet after each save.
- Pass: the board keeps its name; the open tiles keep `path`, `icon`, `status_entity` and the address state; the tablet keeps the mini forecast; no other tile field changes except generated data already known.

#### Open-tile A2: choose which addresses tiles may open

**T-OT-A2-1 (basic: add and remove an address).**
- Device: admin; kitchen tablet.
- Method: Settings → Network & sign-in → Sites a board may embed: check the label/hint says it covers tiles that open outside pages; add `example.com`, save. With the tile set to `https://example.com/` (T-OT-A1-1), tap the tile on the tablet. Then remove `example.com`, save, and tap the tile again without reloading the tablet.
- Pass: after adding and saving, the next tap opens the page (T-OT-M1-1); after removing and saving, the next tap refuses and stays on the board (T-OT-M1-2), with no reload of the tablet.

**T-OT-A2-2 (alternative: empty list refuses every outside page).**
- Device: admin; kitchen tablet.
- Method: Clear the whole Sites a board may embed list and save. On the tablet, tap an open tile with its own address (`https://example.com/`) and an open tile that opens a board link (`path: link:<id>` with a different host).
- Pass: every outside page from a tile is refused with the stay-on-screen message; no viewer opens.

**T-OT-A2-3 (alternative: remove an address in use).**
- Device: admin; kitchen tablet.
- Method: With a tile opening `https://example.com/` (T-OT-A1-1), remove `example.com` from Sites a board may embed and save. Tap the tile on the tablet.
- Pass: the tile stays on the screen and refuses when tapped; the board stays visible.

#### Menu-tiles-air A1: put a Home Assistant page on a tile without a menu item

**T-MT-A1-1 (basic: set the Home Assistant page on a tile; menu unchanged).**
- Device: admin; kitchen tablet.
- Method: With the M3 condition in 1.3 in place and `hemmapaj.svenskamuskler.com` on the allowed list, open the kitchen screen's tile editor for the "Väder" (or "Pollen") open tile. Tick "Opens an outside page", keep the name, type the Home Assistant page's address, save and publish. Note the menu entries before and after. On the tablet, look at the tile and tap it.
- Pass: save and publish succeed; the menu has the same entries as before and no new item and no outside page; the tile keeps its name, icon and mini forecast; a tap opens the Home Assistant page inside Homeframe under the tile's name (T-MT-M3-1); Back returns with the mini forecast.

**T-MT-A1-2 (alternative: missing or badly written address).**
- Device: admin.
- Method: With "Opens an outside page" ticked on the tile, try to save with an empty address, `not-an-address`, `javascript:alert(1)`, a Home Assistant address with a name and password, and a Home Assistant address with a secret query key.
- Pass: each Save refuses with a clear message saying what is wrong; nothing is saved or published.

**T-MT-A1-3 (alternative: feature switched off).**
- Device: admin; kitchen tablet.
- Method: Turn Features → Custom links off. Open the tile editor and look for the outside-page choice and address field. Open the menu on the tablet. Turn Custom links on again.
- Pass: the outside-page choice and address field are not offered; the menu does not change and shows no outside page; turning the feature on reloads the screens and brings the choice, stored address and tile page opening back.

#### Menu-tiles-air A2: turn the air quality screen on or off

**T-MT-A2-1 (basic: the menu item follows the switch).**
- Device: admin; kitchen tablet.
- Method: In Settings → Calendars & weather → Air, pollen and UV (or Features), switch Air quality, pollen and UV on and save. Check the menu on the tablet and open "Luftkvalitet". Then switch it off and save; check the menu again. Switch it on again afterwards.
- Pass: when on, "Luftkvalitet" is in the menu and opens the air quality screen (T-MT-M2-1); when off, "Luftkvalitet" is gone from the menu and no screen opens; the sensors, levels and other air settings are kept for when it is turned on again.

### Homeframe upstream devs

#### Open-tile U1: review a fix to the tile code they accepted

**T-OT-U1-1 (alternative: no PR while the problem is not solved).**
- Device: fork repo `R00S/homeframe` branches and upstream `homeframe/homeframe` pull requests, read in a browser.
- Method: While any test for the locked use cases fails on the fork build, or while M3 has no condition chosen by Roos in 1.3, check the upstream pull request list for a PR from `R00S/homeframe` for this fix.
- Pass: no such PR exists.

**T-OT-U1-2 (basic: one PR, built on the accepted code, smallest change).**
- Device: the pull request in `homeframe/homeframe`, read in a browser; the fork branch diff.
- Method: After the Reviewer records `PASS` for all locked use cases on a new fork test add-on build on the kitchen tablet and admin, inspect the PR's base, files and diff.
- Pass: exactly one PR; its base is upstream `main` (contains custom links #339 and open link tiles #409); the diff builds on that accepted tile/link and air-quality code and changes it in place (smallest change, no new URL parser, no new framing route or proxy, no new tile kind, no new settings store, no reimplementation); zero framework files (`AGENTS.md`, `REPO_FRAMEWORK.md`, `use-cases/`, spec, timelines); no device names, entity ids, IP addresses, personal paths or user names in the diff; docs, changelog entry, tests and all shipped languages are present.

## 6. Decisions made in this spec

- **M3's Home Assistant conflict.** Home Assistant's `X-Frame-Options: SAMEORIGIN` is the cause; Homeframe's refusal message is correct. No app-side workaround is added. M3 passes on the kitchen tablet only with the conditions in 1.3: the Home Assistant host on the allowed list, and either Home Assistant allowing framing (`http: use_x_frame_options: false` and restart) or the tablet loading Homeframe from Home Assistant's own address. Both options are Roos's decision; the test that proves M3 is T-MT-M3-1. If neither is chosen, M3 stays externally blocked and is not a build failure.
- **House menu only Homeframe's own pages (MT-M1).** Board custom links are no longer listed in the house menu. The same board links stay in the board data and in the admin Links editor and still work as an open tile's `path: link:<id>` target. The `custom_links` feature switch still covers the outside-page choice on open tiles and the tile-page gate. Docs and feature text are updated to match.
- **Air quality screen reuses the existing air feature.** The new screen uses the existing `air_quality` switch, air service, sensor discovery, settings and limits; it adds a screen-readable readings route (not admin-only) and the screen itself, not a second air system or new settings.
- **"Normal text" in M2 (open-tile) alternative.** The tile's normal text is its configured value, else `Öppna` (the same text it shows without a live status). The current build's `—` is not that text; 2.5 fixes it.
- **Allowed list stays `allowed_embed_hosts`** ("Sites a board may embed"). It gates pages opened from tiles only; the accepted board-link viewer behavior stays for a tile's `path: link:<id>`. The Home Assistant host must be on the list for T-MT-M3-1.
- **The admin flow in A1 uses the existing screen/board tile editor** and the existing address validation; no new editor page, address parser or settings store.
- **Back/close.** The accepted viewer supports the in-app Back pill, corner close, Escape and tablet Back. Round 3 tested the Back pill only; the remaining exits are tested now, with no code change expected unless a test fails.
- **Test build.** All tests run on a new fork test add-on build (not `efd16f5b`) after the code in section 2 is built. Restore every admin setting and board change after tests.

## 7. Method note

How the spec was derived: from the locked use cases `use-cases/open-tile.md` at `fdea53c1` with M2 at `dc5fb387` and `use-cases/menu-tiles-air.md` at `0039ce76` (the agreed update of the file at `84b463ab`); the round 3 review `research/2027-01-01-open-tile-build-review.md` and protocol `use-cases/test-protocol-open-tile.md`; accepted code on upstream `main` (`6f477555`) and the fork branch `buffy-open-tile-url` at `efd16f5b` (`backend/homeframe/api/custom_links.py`, `core/framing.py`, `api/air.py`, `air/service.py`, `air/levels.py`, `air/settings.py`, `models/dashboard.py`, `api/window.py`, `api/panel_ws/hello.py`, `features/registry.yaml`, `frontend/src/pages/window-menu.js`, `window-open.js`, `window-link.js`, `window-tiles.js`, `window-house-sheets.js`, `window-air.js`, `core/custom-links.js`, `detail/screen.js`, `frontend/admin/components/RoomWindow.tsx`, `Network.tsx`, `AirQuality.tsx`, `docs/help/custom-links.md`, `docs/help/air-quality.md`, `docs/BOARDS.md`). `api/frames.py` and `docs/CUSTOM-TILES.md` were read and ruled out. The latest locked use-case text on the branch (`0039ce76`) was used; the earlier `84b463ab` had a weather-days use case that `0039ce76` dropped because it already works.

Risks and edge cases checked: the M3 conflict (same-origin rule, allowed list must include the Home Assistant host, no proxy/bypass, both Roos conditions, test T-MT-M3-1); menu custom links removed while `path: link:<id>` still works from a tile and while `custom_links` is off; tile without url opens `path`; `link:weather` with feature off has no board link to open (existing base behavior); tile-editor save keeps board name, icon, live status, path and url; M2 no-data dash gap in `statusValue`; allowed list changes apply without reload; empty list and removing an entry in use; Kid/Guest and handheld stripping; air quality screen data is admin-only today and `/api/air/now` only returns notices, so a screen-readable route is needed; air settings and sensors kept when the feature is off; all shipped languages and docs; upstream PR built on accepted code with zero framework files and no personal data.

What was not checked: the live board JSON beyond the restored state in the round 3 protocol; which air, pollen, UV and indoor sensors the live Home Assistant has, and their current readings; whether Home Assistant has `use_x_frame_options` set (it sends `X-Frame-Options: SAMEORIGIN` per round 3); the exact new screen and menu words and translations (the Coder's choice, all shipped languages); the corner close, Escape and tablet Back on the table (not device-tested in round 3); the U1 PR inspection (no PR is open yet). Live-state facts are taken from the brief and the round 3 review/protocol and were not re-tested by this Planner.

Sources: `(läst)` for code, docs, use cases, protocol and review read on 2027-01-01; `(extrapolerat)` for the menu change, air quality screen design and M2 fallback decision; `(testat)` only where the round 3 review/protocol already recorded device evidence (kitchen tablet and admin).
