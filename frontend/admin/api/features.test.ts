/** The features client (api/features.ts): it asks for the slim catalog and fills
 *  each need's dependency back in, so every reader sees the shape it always has. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { featuresApi, withDependencies } from './features';

const plex = {
  id: 'plex', name: 'Plex', kind: 'service', core: false, state: 'working', checked: true,
  what_it_is: 'A media server', why: 'Movies', setup_link: '', help: 'plex',
};
const listed = { ...plex, used_by: ['watch'], required_by: ['watch'] };
const need = { ids: ['plex'], required: true, explanation: 'Plays movies', adds: '', help: 'plex', satisfied: true };
const own = { ...plex, state: 'not_working', message: 'Its own check failed' };
const slim = {
  mode: 'full', migrated: 'fresh', attention: [], dependencies: [listed],
  features: [
    { id: 'watch', needs: [{ ...need, dependency_id: 'plex' }] },
    { id: 'tunarr', needs: [{ ...need, dependency: own }] },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('the features client', () => {
  it('fills a need named by id from the dependency list, without the list-only fields', () => {
    const catalog = withDependencies(slim as never);
    expect(catalog.features[0]!.needs[0]!).toEqual({ ...need, dependency: plex });
    expect(catalog.features[0]!.needs[0]!).not.toHaveProperty('dependency_id');
    // A need its feature checked itself keeps what the server sent.
    expect(catalog.features[1]!.needs[0]!.dependency).toEqual(own);
    expect(catalog.dependencies[0]).toEqual(listed);
  });

  it('passes a full catalog (an older server, the demo) through unchanged', () => {
    const full = { ...slim, features: [{ id: 'watch', needs: [{ ...need, dependency: plex }] }] };
    expect(withDependencies(full as never)).toEqual(full);
  });

  it('asks for the slim form', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(slim), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const catalog = await featuresApi.features();
    const [url] = fetchMock.mock.calls[0] as unknown as [URL];
    expect(`${url.pathname}${url.search}`).toBe('/api/features?slim=true');
    expect(catalog.features[0]!.needs[0]!.dependency.name).toBe('Plex');
  });
});
