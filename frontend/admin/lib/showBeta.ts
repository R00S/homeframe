/**
 * The Features page's remembered "Show beta" switch (outside review, Dec 29):
 * a new home sees only what runs in real homes every day until it asks for
 * the rest. A search always finds a beta feature, and a beta feature already
 * on always shows: nobody loses what they turned on.
 *
 * Remembered in this browser (localStorage), like "Show ids" (lib/showIds.ts):
 * how one person likes to read the list, not a setting of the house.
 */

import { useEffect, useState } from 'react';

const KEY = 'homeframe.admin.showBeta';
export const SHOW_BETA_EVENT = 'hda-show-beta';

export function showBeta(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let current: boolean | null = null;

export function setShowBeta(on: boolean): void {
  try {
    if (on) globalThis.localStorage?.setItem(KEY, '1');
    else globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* a browser that keeps nothing: on for this page only */
  }
  current = on;
  globalThis.dispatchEvent?.(new Event(SHOW_BETA_EVENT));
}

export function useShowBeta(): boolean {
  const [on, setOn] = useState(() => current ?? (current = showBeta()));
  useEffect(() => {
    const changed = () => setOn(current ?? showBeta());
    window.addEventListener(SHOW_BETA_EVENT, changed);
    return () => window.removeEventListener(SHOW_BETA_EVENT, changed);
  }, []);
  return on;
}

/** Whether the list shows a feature: a beta one that is off only with the switch on, or found by a search. */
export function betaShown(feature: { maturity?: string; enabled: boolean }, { on, searching }: { on: boolean; searching: boolean }): boolean {
  return on || searching || feature.maturity !== 'beta' || feature.enabled;
}

/** Test seam: forget the remembered answer. */
export function _resetShowBeta(): void {
  current = null;
}
