/**
 * Countdowns say their dates in words, not as 2027-01-20 or 01-09 (#393).
 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import type { StandaloneState } from '../../api/standalone';

registerCatalog('en', adminWords);

const mocks = vi.hoisted(() => ({
  standalone: vi.fn(),
  features: vi.fn(async () => ({ features: [], groups: [] })),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { Countdowns } from './Countdowns';

describe('Countdowns', () => {
  it('says each date in words', async () => {
    mocks.standalone.mockResolvedValue({
      countdowns: [
        { id: 'a', title: 'Trip', date: '2027-01-20', yearly: false, show_days: 30, emoji: '', person: '' },
        { id: 'b', title: 'Birthday', date: '2027-01-09', yearly: true, show_days: 30, emoji: '', person: '' },
      ],
    } as unknown as StandaloneState);
    render(<Countdowns />);
    expect(await screen.findByText('January 20, 2027')).toBeTruthy();
    expect(screen.getByText('every year on January 9')).toBeTruthy();
    expect(screen.queryByText(/2027-01-20|01-09/)).toBeNull();
  });
});
