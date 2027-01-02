# Build review: open tile, menu, Home Assistant pages and air quality (round 4)

Date: 2027-01-01. Fresh Reviewer (round 4).
Build: fork branch `buffy-open-tile-url` at `7718583e` (round 4 build; base `efd16f5b`, upstream `main` `6f477555`).
Test build installed: `34e3f9d2_homeframe` version `0.5.0-test.7718583e`, state started (built from `7718583e`, add-on build repo commit `ddd9658`). Live add-on `d68d86b2_homeframe` version `0.5.0` untouched (state stopped); panel token not rotated, app data not cleared.
Use cases: `use-cases/open-tile.md` at `fdea53c1` (locked, agreed) with M2 added at `dc5fb387`; `use-cases/menu-tiles-air.md` at `0039ce76` (locked, agreed). Spec: `use-cases/open-tile-spec.md` at `c283297f`.
Test protocol: `use-cases/test-protocol-open-tile.md` (all evidence files are in `/tmp/hf_r4/`).

## Verdict: PASS

No must-fix build error found in this round. All 11 locked use cases pass on the kitchen tablet and admin (U1 no-PR condition passes; T-OT-U1-2 PR inspection is not possible until the PR is opened). Round 3 behaviours still pass. M3 passes on the kitchen tablet under Roos's chosen condition: Homeframe loaded from `https://hemmapaj.svenskamuskler.com`, `hemmapaj.svenskamuskler.com` on the allowed list, and no Home Assistant framing setting change.

## M3 condition and result

- **Condition chosen by Roos:** the kitchen tablet loads Homeframe from `https://hemmapaj.svenskamuskler.com` (same-origin with Home Assistant). `hemmapaj.svenskamuskler.com` stays on `Sites a board may embed`. No change to Home Assistant's framing setting; HA still sends `X-Frame-Options: SAMEORIGIN`.
- **Device steps:** copied the valid `kitchen` panel cookie (`hadash_panel`) to the HA origin; created a fresh HA ingress session for add-on slug `34e3f9d2_homeframe` through the HA websocket API and set `ingress_session` for `/api/hassio_ingress/`; navigated the tablet WebView to the ingress URL of `kitchen-window`. The old cached ingress session gave `401: Unauthorized` on re-entry and needed a fresh ingress session. No panel token was rotated; no HA setting was changed. Restore deleted the added cookies and restored the original cookie snapshot; tablet returned to `https://homeframe.svenskamuskler.com` with panel `kitchen` and board `Kitchen board`.
- **T-MT-M3-1 PASS:** Väder and Pollen live tiles (`path: link:weather` / `path: link:pollen`) opened the viewer full screen titled `Väder` / `Pollen`; iframe URLs were `https://hemmapaj.svenskamuskler.com/dashboard-weather/weather` and `/dashboard-pollen`; real HA dashboards rendered; no refusal message; Back returned to the board with mini forecast unchanged. First HA load took about 20 s.
- **T-MT-M3-2 PASS:** under the same condition, allowed unreachable tile url `http://192.0.2.1/` opened the viewer after about 5.4 s with `Den här sidan laddades inte`, `Sidan svarade inte. Kontrollera adressen eller försök igen senare.`, address, no iframe; Back returned to the board with mini forecast unchanged.
- **T-MT-A1-1 PASS:** tile editor set Väder own HA weather URL, publish 200; menu before/after identical 12 entries with no new/outside entry; tile kept name, icon, path, status_entity, url and mini forecast; tap under HA origin opened the HA page inside the viewer titled `Väder` (cached load about 3 s), no refusal; Back returned with mini forecast.
- **Refusal still works for other origins (T-OT-M1-5 PASS):** on the restored homeframe origin with the live `path: link:weather` tile and HA host allowed, the viewer showed `Den här sidan kan inte visas här` with the HA address and no iframe; server framing check returned `frames:false` for `https://homeframe.svenskamuskler.com` and `frames:true` for `https://hemmapaj.svenskamuskler.com`. Retry after a transient first-tap load-failed timing result passed (see Observations).

## Test results against the locked use cases and spec

Full method, device steps, DOM/API evidence and screenshots are in `use-cases/test-protocol-open-tile.md`.

| Use case / test | Result | Summary |
|---|---|---|
| Open-tile M1 basic (T-OT-M1-1) | PASS | `example.com` allowed tile opens inside Homeframe under tile name `Väder`; Back returns board unchanged. |
| Open-tile M1 alternatives (T-OT-M1-2/3/4/5) | PASS | Not-allowed `example.org` gives plain stay-on-board message, no viewer; unreachable `192.0.2.1` opens viewer with load-failed text/address and Back; feature off hides choice and opens no page viewer; site refusing framing (live HA) shows `Den här sidan kan inte visas här`, address, no frame, Back works. |
| Open-tile M1.1 basic (T-OT-M1.1-1) | PASS | Back pill, corner close, Escape and tablet Back all return to the board with same tiles/rects/values/text, no reload. |
| Open-tile M1.1 already back (T-OT-M1.1-2) | PASS | Tablet Back while already back leaves board unchanged, no viewer, age increments. |
| Open-tile M2 basic (T-OT-M2-1) | PASS | Väder weather icon + `0°`; Pollen fan icon + `Låg`; no `Öppna`; stays after Back and tile-editor saves. |
| Open-tile M2 alternative (T-OT-M2-2) | PASS | Unavailable `status_entity` shows normal text `Öppna` with icon kept, not `—`; live `0°` returns after restore. |
| Open-tile A1 basic/keep (T-OT-A1-1, T-OT-A1-5) | PASS | Tile editor saves name/address and publishes; board name `Kitchen board`, open-tile `icon`, `path`, `status_entity`, url state and mini forecast kept; only `url` added/cleared or generated speakers changed. |
| Open-tile A1 bad address (T-OT-A1-2) | PASS | Empty, `not-an-address`, `javascript:alert(1)`, `ftp://example.com/`, user:pw, HA user:pw and HA `?authSig=secret` all refused with clear message, no PUT. |
| Open-tile A1 not allowed/feature off (T-OT-A1-3/4) | PASS | `example.org` save succeeds but tap refuses and stays; feature off hides choice/address fields and tap opens no viewer; on restores choice/address and opening. |
| Open-tile A2 add/remove/empty/in-use (T-OT-A2-1/2/3) | PASS | Admin label/hint covers tile outside pages; add/remove applies on next tap without tablet reload; empty list refuses own-url and `link:pollen` tiles; removing in-use address saves and refuses next tap; final list `example.com,hemmapaj.svenskamuskler.com`. |
| Air readings route with a viewer session (brief) | PASS | Temporary viewer login GET `/api/air/readings` 200 with readings; GET `/api/air` 403 Admin role required; anonymous 401; temporary viewer account deleted and users restored. |
| Open-tile U1 no PR yet (T-OT-U1-1) | PASS | GitHub search open PRs by `R00S` in `homeframe/homeframe`: `total_count: 0`; fork branch head `7718583e`; no PR exists. |
| Open-tile U1 PR inspection (T-OT-U1-2) | NOT CHECKED | No PR is open yet; inspect after this PASS when the PR is opened. |
| Menu-tiles-air M1 basic (T-MT-M1-1) | PASS | Tablet menu has only Homeframe's own pages; Väder opens Homeframe weather screen; Luftkvalitet opens Homeframe air screen; Back returns; no board links/outside pages. Wall viewport headless admin session and phone-face temporary board copy also show only own-page entries (no board links/outside); temp board deleted. |
| Menu-tiles-air M1 air feature off (T-MT-M1-2) | PASS | `air_quality` off removes `Luftkvalitet` from menu; on restores item and screen. |
| Menu-tiles-air M2 basic (T-MT-M2-1) | PASS | Air screen shows `Luft ute / Ingen mätning just nu`, `Pollen / Inget`, `UV / Låg · UV 0`, `Luft inne / Bra · AQI 6`; Back returns. |
| Menu-tiles-air M2 missing reading (T-MT-M2-2) | PASS | Missing outdoor and dynamically missing indoor readings show missing text while other values/meanings stay; restore returns `Bra · AQI 6`; settings equal start. |
| Menu-tiles-air M3 basic (T-MT-M3-1) | PASS | Under Roos's HA-origin condition, Väder and Pollen open viewer titled with tile name; HA dashboard pages render in iframes; no refusal; Back returns with mini forecast. |
| Menu-tiles-air M3 load failure (T-MT-M3-2) | PASS | Under same condition, unreachable allowed tile url opens viewer with `Den här sidan laddades inte`, explanation, address, no iframe; Back returns board. |
| Menu-tiles-air A1 basic (T-MT-A1-1) | PASS | Tile editor set HA URL, publish 200; menu unchanged 12 own-page entries; tile keeps name/icon/mini forecast; tap opens HA page in viewer under tile name; Back returns. |
| Menu-tiles-air A1 bad address (T-MT-A1-2) | PASS | Same validation as T-OT-A1-2 including HA credentials/secret query; each refused, nothing saved. |
| Menu-tiles-air A1 feature off (T-MT-A1-3) | PASS | Feature off hides choice/address field, menu unchanged no outside page; on restores choice/address and opening. |
| Menu-tiles-air A2 air switch (T-MT-A2-1) | PASS | From Air settings and Features: off removes `Luftkvalitet`, on restores item and screen; settings preserved; Features off auto-reload 0.9 s; Air-page auto-reload blocked once by pre-existing reload storm guard, manual reload used once; Features on reload after guard. |
| Upstream-ready scan (BUILD_LOOP) | PASS | `git diff 6f477555..7718583e` added lines: 0 IPv4, 0 personal paths, 0 personal names; entity-like hits only generic fixtures; URLs only test fixtures. Evidence `/tmp/hf_r4/diff_6f477555_7718583e.diff`. |

## Observations (not must-fix)

- **Raw i18n key:** the tile editor table shows raw text `admin.arrange.kind.open` in the kind column for open tiles. Missing translation/label; pre-existing UI observation, not a locked use-case failure. Coder follow-up: translate or format the label.
- **Reload storm guard:** `frontend/src/core/reload.js` (`STORM_LIMIT=3` per 10 min) blocked one automatic feature-toggle reload; manual reload used once for continuity, and a later Features toggle auto-reloaded when the guard allowed. Same as round 3; not a regression.
- **Framing lookup timing:** the first T-OT-M1-5 tap right after final restore showed `Den här sidan laddades inte` after about 12.7 s; immediate retry showed the correct `Den här sidan kan inte visas här` refusal in under 0.25 s, and the framing API returned `frames:false` for the homeframe origin. Likely a slow first header lookup/timeout; retest passed. Worth a look if it repeats.
- **HA dashboard load time:** first HA dashboard load inside viewer took about 20 s; cached load about 3 s.
- **Speakers regenerated on room publish:** unchanged behavior (start 3 → 1 on tile-editor publish); start board restored exactly from saved JSON.
- **Wall/phone menu medium:** wall was headless Chrome at 1920×1080 with admin session; phone face was a temporary published iphone-profile board copy at 393×852 in headless Chrome (deleted). These are not physical wall/phone devices.

## Restore and live state

- Board copied before any round 4 save: `/tmp/hf_r4/board_round4_start.json`/`board_before.json`: version 54, revision 107, name `Kitchen board`, both open tiles without `url`, 3 speakers, links `weather` and `pollen`.
- Final restore after M3-2: `PUT /api/dashboards/kitchen-window` with the saved start JSON (200) and `POST /api/dashboards/kitchen-window/publish?force=true` (200 two times); final GET `/api/dashboards/kitchen-window`: version 67, revision 133, published version 66, name `Kitchen board`; clean diff against start (ignoring `version`, `revision`, `updated_at`) is `[]`; open tiles match start with no `url`; links identical; 3 speakers (`/tmp/hf_r4/board_final_restored.json`). Board history keeps test versions.
- `allowed_embed_hosts` final = `example.com,hemmapaj.svenskamuskler.com` (revision 29): HA host stays listed per Roos's M3 condition; test-only `192.0.2.1` and `example.org` removed; all other network fields equal start; `needs_restart` `[]`.
- Features: `custom_links` true and `air_quality` true; all feature enabled values equal `features_before.json`. Air: on true, settings equal `air_before.json['settings']`; roles/readings restored.
- Test board `phone-menu-test` deleted (200); dashboards list only `kitchen-window` and `livingroom-window`. Temporary viewer account `review-r4-viewer` deleted (200); users list only original 3. No test tiles remain.
- Tablet: 4 cookies equal the original snapshot keys; URL `https://homeframe.svenskamuskler.com/dashboards/kitchen-window?page=home`; origin Homeframe; panel `kitchen`; board top with no viewer; Väder weather icon + `0°`, Pollen fan icon + `Låg` (`tab_final_restored2.json`, `tab_final_restored2.png`).
- Test add-on still installed (`34e3f9d2_homeframe`, `0.5.0-test.7718583e`, started); live add-on untouched (`d68d86b2_homeframe`, `0.5.0`, stopped); panel token not rotated; app data not cleared; no Home Assistant settings changed.

## What could not be checked

- T-OT-U1-2 PR inspection: no PR is open yet; it can only be checked after this PASS is recorded and the PR is opened.
- Kid/Guest, handheld tile stripping, TV/e-ink/basic views, all language translations and the build's unit/integration/lint tests were not run by this Reviewer (Coder reported focused tests, lint, typecheck and build passed).
- Physical wall screen and physical phone were not tested; menu medium checks were headless wall viewport and a temporary iphone-profile board copy as described.
- Live Home Assistant framing setting was not changed or bypassed; HA still sends `X-Frame-Options: SAMEORIGIN`.

## Method note

I read the locked use cases (`open-tile.md` at `fdea53c1` with M2 `dc5fb387`; `menu-tiles-air.md` at `0039ce76`), the spec (`c283297f`), the round 3 protocol and review, and the framework role/build files; used the test add-on build from `7718583e` in slot `34e3f9d2_homeframe` (version `0.5.0-test.7718583e`, started; add-on build repo commit `ddd9658`; live add-on untouched, panel token not rotated, app data not cleared); tested on the kitchen tablet at `192.168.1.98` and the admin with Playwright/HTTP; used ADB for taps and screenshots, WebView CDP for DOM, and HTTP APIs for board/network/features/air checks; used Back pill, corner close, Escape and tablet Back as the spec's T-OT-M1.1-1/2 require; and saved this review and the test protocol without committing or editing code or framework files. The review file is under `research/` because `REPO_FRAMEWORK.md` has no `Research folder:` line. No secrets are recorded here. I restored the board, network list, features, air settings, tablet cookies/panel and removed the temporary board/viewer as described above.

(testat+läst)
