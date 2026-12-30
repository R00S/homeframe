/**
 * The feature catalog is read once a visit and shared (#383): every page that
 * shows a gate or a badge (Screens, the menu, Home) reads the same answer, and
 * a switch reads it again for all of them.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../api', () => ({ api: { features: vi.fn() } }));

import { api } from '../../api';
import type { FeatureCatalog } from '../../api/features';
import { _setFeatures, refreshFeatures, useFeatures } from './useFeatures';

const read = api.features as unknown as ReturnType<typeof vi.fn>;
const catalog = (enabled: boolean) => ({ mode: 'ha', features: [{ id: 'chores', enabled }], dependencies: [], attention: [] }) as unknown as FeatureCatalog;

function Reader({ name }: { name: string }) {
  const features = useFeatures();
  return <p>{name}: {features ? String(features.features[0]?.enabled) : 'reading'}</p>;
}

afterEach(() => { _setFeatures(null); read.mockReset(); });

describe('useFeatures', () => {
  it('reads once for every page that asks, and again for all of them after a switch', async () => {
    read.mockResolvedValue(catalog(true));
    const first = render(<><Reader name="menu" /><Reader name="screens" /></>);
    expect(await screen.findByText('screens: true')).toBeTruthy();
    first.unmount();
    // Another page opened later: the answer already read, no request.
    render(<Reader name="home" />);
    expect(screen.getByText('home: true')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue(catalog(false));
    await act(async () => { await refreshFeatures(); });
    expect(screen.getByText('home: false')).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
