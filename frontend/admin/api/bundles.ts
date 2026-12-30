/**
 * The reads a page's parts make as it opens, asked for in one request
 * (`readTogether`, api/http.ts; backend api/bundle.py). Each part still reads
 * its own address: these lists only say which to bring together. An address
 * here must be in the server's `ALLOWED` (tests/unit/test_bundle_paths.py),
 * and spelled as its part asks for it, query and all, or the part reads it
 * alone as before.
 *
 * December 2026, fourteen moves around the admin at a phone's round trip:
 * Settings made 19 reads as it opened, System 7, Chores 7, Home 10.
 */

import { useState } from 'react';

import { readTogether } from './http';

/** Settings → Connections, with Integrations and YouTube search beneath (components/connections). */
export const SETTINGS_READS = [
  '/api/ha/status', '/api/setup/ha', '/api/setup/mqtt', '/api/setup/ha-hooks', '/api/integration/tokens',
  '/api/frigate/config', '/api/media/config', '/api/media-servers', '/api/music/config', '/api/tunarr/config',
  '/api/house-guide/config', '/api/hdhomerun/config', '/api/mealie/config', '/api/kroger', '/api/pictures/immich',
  '/api/media/watch/targets', '/api/media/youtube/config', '/api/tv-hub/seasons', '/api/integrations',
] as const;

/** Settings → System (UpdateCentre, ScreenSoftware, TvApp, HouseholdReport, ReportProblem). */
export const SYSTEM_READS = [
  '/api/updates', '/api/tv-hub/deploy-when-idle', '/api/tv-hub/home-rows', '/api/tv-hub/icons',
  '/api/screen-software', '/api/household-report', '/api/problem-report/settings',
] as const;

/** Settings → Network & sign-in (Network, OidcSignIn, ProxySignIn, PinLockout, TvLink). */
export const NETWORK_READS = [
  '/api/setup/network', '/api/setup/oidc', '/api/setup/proxy-sign-in', '/api/admin/pin-lockout',
  '/api/tv-hub/connection',
] as const;

/** Household → Chores (components/Chores.tsx and its parts). */
export const CHORES_READS = [
  '/api/chores/setup', '/api/chores/ledger?limit=50', '/api/chores/suggestions', '/api/chores/sensors',
  '/api/chores/wallets/ledger?limit=50', '/api/games/settings', '/api/allowance',
] as const;

/** Home (components/Home.tsx and its cards). */
export const HOME_READS = [
  '/api/alerts/live', '/api/tv-hub/health', '/api/setup/progress', '/api/server/ports', '/api/integrations',
  '/api/server/ha-place', '/api/people', '/api/setup/have', '/api/connections/documents', '/api/inbox',
] as const;

/** `readTogether(paths)` once, as the page that calls it is first drawn: before its parts' own reads go out. */
export function useReadTogether(paths: readonly string[]): void {
  useState(() => {
    readTogether(paths);
    return null;
  });
}

/** `useReadTogether` as an element, for a page drawn by a switch (components/Settings.tsx): one per page it opens. */
export function ReadTogether({ paths }: { paths: readonly string[] }): null {
  useReadTogether(paths);
  return null;
}
