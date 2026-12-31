/**
 * Too many wrong PINs, and when to try again: minutes under two hours, then
 * hours, or "later" when the server gave no time. Every PIN pad on a wall says
 * it the same way (the controls, chores, the inbox).
 */

import { t } from './i18n.js';

export function pinLockedWords(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return t('window.note.pinLocked');
  // The server rounds its wait up by a second; 601 s is still ten minutes.
  const minutes = Math.max(1, Math.ceil((seconds - 1) / 60));
  if (minutes < 120) return t('window.note.pinLockedMinutes', { n: minutes });
  return t('window.note.pinLockedHours', { n: Math.ceil(minutes / 60) });
}

/** A refused PIN's words: the wait when the server gave one, else its own words. */
export function pinRefusalWords(error, fallback) {
  const wait = error?.retryAfter ?? error?.detail?.retry_after;
  if (error?.code === 'pin_locked' || (error?.code === 'rate_limited' && Number.isFinite(wait))) {
    return pinLockedWords(wait);
  }
  return fallback;
}
