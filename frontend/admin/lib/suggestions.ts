/**
 * Home's one suggestion at a time (outside review, Dec 29): "Not now" puts
 * one away for a week, "Stop suggesting" ends them. Never more than one shown.
 *
 * Remembered in this browser (localStorage), as "Show ids" is
 * (lib/showIds.ts): how one person likes their Home, not a setting of the
 * house. Features always has every one of them.
 */

const KEY = 'homeframe.admin.suggestions';
/** How long "Not now" puts a suggestion away. */
export const NOT_NOW_MS = 7 * 24 * 3600 * 1000;

interface Kept {
  /** Each suggestion put away, and until when (epoch ms). */
  snoozed: Record<string, number>;
  stopped: boolean;
}

function read(): Kept {
  try {
    const kept = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as Partial<Kept>;
    return { snoozed: kept.snoozed && typeof kept.snoozed === 'object' ? kept.snoozed : {}, stopped: kept.stopped === true };
  } catch {
    return { snoozed: {}, stopped: false };
  }
}

function write(kept: Kept): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(kept));
  } catch {
    /* a browser that keeps nothing: for this page only */
  }
}

export function suggestionsStopped(): boolean {
  return read().stopped;
}

export function stopSuggesting(stopped = true): void {
  write({ ...read(), stopped });
}

export function notNow(id: string, now = Date.now()): void {
  const kept = read();
  write({ ...kept, snoozed: { ...kept.snoozed, [id]: now + NOT_NOW_MS } });
}

/** The first of `ids` not put away, or null: the one Home shows. */
export function firstSuggestion(ids: string[], now = Date.now()): string | null {
  const kept = read();
  if (kept.stopped) return null;
  return ids.find((id) => !((kept.snoozed[id] ?? 0) > now)) ?? null;
}

/** Test seam. */
export function _resetSuggestions(): void {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}
