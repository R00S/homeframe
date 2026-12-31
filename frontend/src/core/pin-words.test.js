import { describe, expect, it } from 'vitest';

import { pinLockedWords, pinRefusalWords } from './pin-words.js';

describe('pin words', () => {
  it('says how long, the server\'s extra second not counted', () => {
    expect(pinLockedWords(601)).toBe('Too many wrong PINs: try again in 10 min');
    expect(pinLockedWords(30)).toBe('Too many wrong PINs: try again in 1 min');
    expect(pinLockedWords(86401)).toBe('Too many wrong PINs: try again in 24 h');
    expect(pinLockedWords(undefined)).toBe('Too many wrong PINs: try again later');
  });

  it('a socket\'s lock and a route\'s wait are both said as a wait', () => {
    expect(pinRefusalWords({ code: 'pin_locked', retryAfter: 120 }, 'x')).toMatch(/in 2 min/);
    expect(pinRefusalWords({ code: 'rate_limited', status: 429, detail: { retry_after: 600 } }, 'x'))
      .toMatch(/in 10 min/);
    expect(pinRefusalWords({ code: 'pin_wrong' }, 'Wrong PIN')).toBe('Wrong PIN');
    expect(pinRefusalWords({ code: 'rate_limited' }, 'Slow down')).toBe('Slow down');
  });
});
