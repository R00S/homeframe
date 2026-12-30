/**
 * Moving between pages never blanks the main area (December 2026): a page
 * whose code is still on its way leaves the page on screen, marked busy, until
 * it is in (components/Shell.tsx navigate), with no fallback rows and no
 * hidden main between; a page whose code is here draws at once; and a link
 * pointed at fetches its page's code ahead (installIntentPrefetch).
 */
import { act, render, screen } from '@testing-library/react';
import { Suspense, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useNavigating, useSection } from '../components/Shell';
import { addressReady, installIntentPrefetch, lazyPage, prefetchAddress } from './lazyPage';

let arrive: () => void = () => {};
const load = vi.fn(() => new Promise<() => ReactElement>((resolve) => {
  arrive = () => resolve(() => <p>Chores page</p>);
}));
const Chores = lazyPage(load, /^\/household(\/|$)/);

function App() {
  const [section] = useSection();
  const busy = useNavigating();
  return (
    <main id="hda-main" aria-busy={busy || undefined}>
      <Suspense fallback={<p>Loading rows</p>}>
        {section === 'household' ? <Chores /> : <p>Rooms page</p>}
      </Suspense>
    </main>
  );
}

/** Everything the main area showed, frame by frame (each commit). */
function watch() {
  const seen: string[] = [];
  const main = () => document.getElementById('hda-main');
  const observer = new MutationObserver(() => {
    const element = main();
    seen.push(element?.style.visibility === 'hidden' ? '<hidden>' : (element?.textContent ?? ''));
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  return { seen, stop: () => observer.disconnect() };
}

afterEach(() => { window.location.hash = ''; });

describe('moving between pages', () => {
  it('keeps the page on screen while the next one’s code comes, then shows it: never blank, never a fallback', async () => {
    window.location.hash = '#/rooms';
    render(<App />);
    expect(screen.getByText('Rooms page')).toBeTruthy();
    expect(addressReady('/household/chores')).toBe(false);
    const frames = watch();

    await act(async () => {
      window.location.hash = '#/household/chores';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    // Still the old page, marked busy.
    expect(screen.getByText('Rooms page')).toBeTruthy();
    expect(document.getElementById('hda-main')?.getAttribute('aria-busy')).toBe('true');

    await act(async () => { arrive(); });
    expect(await screen.findByText('Chores page')).toBeTruthy();
    expect(document.getElementById('hda-main')?.getAttribute('aria-busy')).toBeNull();
    frames.stop();
    for (const frame of frames.seen) {
      expect(frame, 'a frame between the pages').toMatch(/^(Rooms page|Chores page)$/);
    }
    expect(addressReady('/household/chores')).toBe(true);
  });

  it('draws a page whose code is here at once', async () => {
    window.location.hash = '#/rooms';
    render(<App />);
    act(() => {
      window.location.hash = '#/household';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByText('Chores page')).toBeTruthy();
  });
});

describe('fetching a page’s code on intent', () => {
  it('fetches it when a link to it is pointed at or focused, once', () => {
    const fetchMe = vi.fn(() => Promise.resolve(() => <p>Rules</p>));
    lazyPage(fetchMe, /^\/automations\/rules(\/|$)/);
    const stop = installIntentPrefetch(document);
    const link = document.createElement('a');
    link.href = '#/automations/rules';
    link.textContent = 'Rules';
    document.body.append(link);
    expect(fetchMe).not.toHaveBeenCalled();
    link.dispatchEvent(new Event('pointerover', { bubbles: true }));
    link.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    prefetchAddress('/automations/rules');
    expect(fetchMe).toHaveBeenCalledTimes(1);
    stop();
    link.remove();
  });
});
