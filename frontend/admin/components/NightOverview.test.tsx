import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

/* One bedtime for the whole house (the Dec 27 review): on the house's Night
 * page two screens are enough for tick boxes, and Tick all takes one set of
 * night hours (screen/BulkScreens.tsx). */

const mocks = vi.hoisted(() => ({
  listDashboards: vi.fn(async () => ({ dashboards: [] })),
  listPanels: vi.fn(async () => ({ panels: [
    { id: 'kitchen', name: 'Kitchen wall', screen: {} },
    { id: 'hall', name: 'Hall tablet', screen: {} },
  ] })),
}));
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});

import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { NightOverview } from './NightOverview';

registerCatalog('en', adminWords);

describe('the house’s Night page', () => {
  it('ticks two screens at once, so the whole house can take one bedtime', async () => {
    render(<NightOverview />);
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Tick Kitchen wall' })).toBeTruthy());
    expect(screen.getByRole('checkbox', { name: 'Tick Hall tablet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tick all 2' }));
    expect((screen.getByRole('checkbox', { name: 'Tick Kitchen wall' }) as HTMLInputElement).checked).toBe(true);
    expect(document.querySelector('[data-bulk-form]')).not.toBeNull();
  });

  it('has no tick boxes for a house with one screen', async () => {
    mocks.listPanels.mockResolvedValueOnce({ panels: [{ id: 'kitchen', name: 'Kitchen wall', screen: {} }] });
    render(<NightOverview />);
    await waitFor(() => expect(screen.getByText('Kitchen wall')).toBeTruthy());
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
