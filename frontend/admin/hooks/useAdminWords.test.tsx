/**
 * The admin in another language, a part of its catalog at a time (#332,
 * hooks/useAdminWords.ts): a page that asks for words still on their way is
 * held back (hidden) until the redraw with them, so its English never paints
 * (the page only: the menus around it stay);
 * a part that fails lets the page show in English.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { registerCatalog, registerCatalogParts, setLocale, t } from '../../src/core/i18n.js';
import { useAdminWords, wordsHeld } from './useAdminWords';

registerCatalog('en', { 'admin.omega.title': 'Omega', 'admin.sigma.title': 'Sigma', 'admin.tau.title': 'Tau' });
registerCatalogParts({
  '../i18n/sv/admin/omega.json': () => Promise.resolve({ 'admin.omega.title': 'Omega på svenska' }),
  '../i18n/sv/admin/sigma.json': () => Promise.reject(new Error('offline')),
  '../i18n/sv/admin/tau.json': () => Promise.resolve({ 'admin.tau.title': 'Tau på svenska' }),
});

function Page({ id }: { id: string }) {
  useAdminWords();
  return <p>{t(id)}</p>;
}

afterEach(() => setLocale('en'));

describe('useAdminWords', () => {
  it('holds the page back until the words it asked for are in, then shows them', async () => {
    await setLocale('sv');
    const { unmount } = render(<Page id="admin.omega.title" />);
    expect(wordsHeld()).toBe(true);
    expect(document.body.style.visibility).toBe('hidden');
    expect(await screen.findByText('Omega på svenska')).toBeTruthy();
    await waitFor(() => expect(wordsHeld()).toBe(false));
    expect(document.body.style.visibility).toBe('');
    unmount();
  });

  it('holds back only the page, never the menus around it', async () => {
    // Hiding the whole admin each time a page first said its words read as the
    // admin reloading on every click (December 2026): the rail and the band stay.
    await setLocale('sv');
    const { container, unmount } = render(
      <div id="admin-root"><nav>Menu</nav><main id="hda-main"><Page id="admin.tau.title" /></main></div>,
    );
    const main = container.querySelector<HTMLElement>('#hda-main')!;
    const root = container.querySelector<HTMLElement>('#admin-root')!;
    expect(wordsHeld()).toBe(true);
    expect(main.style.visibility).toBe('hidden');
    expect(root.style.visibility).toBe('');
    expect(document.body.style.visibility).toBe('');
    expect(await screen.findByText('Tau på svenska')).toBeTruthy();
    await waitFor(() => expect(main.style.visibility).toBe(''));
    unmount();
  });

  it('shows the page in English when a part does not arrive', async () => {
    await setLocale('sv');
    const { unmount } = render(<Page id="admin.sigma.title" />);
    await waitFor(() => expect(wordsHeld()).toBe(false));
    expect(screen.getByText('Sigma')).toBeTruthy();
    expect(document.body.style.visibility).toBe('');
    unmount();
  });

  it('holds nothing back in English', async () => {
    await setLocale('en');
    const { unmount } = render(<Page id="admin.omega.title" />);
    expect(wordsHeld()).toBe(false);
    expect(screen.getByText('Omega')).toBeTruthy();
    unmount();
  });
});
