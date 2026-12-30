/**
 * The admin's English words as it loads them (lib/adminEnglishWords.ts): the
 * groups every first paint says are bundled; every other word is one file,
 * in before the first page (`adminWordsReady`), so no page waits for its words
 * and none is hidden while they come.
 *
 * This file takes the loading path, as the admin does: the flag is set before
 * anything that loads the words is imported (every other test gets them all).
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScreenWaiting } from '../api';
import adminWords, { SERVER_SAID } from '../../src/i18n/en/admin';

globalThis.homeframeLazyAdminWords = true;
const { hasMessage, setLocale, t } = await import('../../src/core/i18n.js');
const { CORE, coreFiles, adminWordsReady } = await import('./adminEnglishWords');
const { useAdminWords } = await import('../hooks/useAdminWords');
const { WaitingToBeSetUp } = await import('../components/screen/Waiting');
const { CORE_GROUPS, SERVER_SAID_GROUPS } = await import('../../tools/admin-words.js');

/** Every English group file, by path (read here, never registered). */
const english = import.meta.glob<Record<string, string>>('../../src/i18n/en/admin/*.json', { eager: true, import: 'default' });
/** What the shell, signing in, the help sheet, the shared table and the unsaved-changes dialog say. */
const shellSources = import.meta.glob<string>(
  [
    '../App.tsx', '../components/Shell.tsx', '../components/SignIn.tsx', '../components/help/HelpSheet.tsx', '../components/ui/ad.tsx',
    '../hooks/useUnsavedGuard.ts',
  ],
  { eager: true, query: '?raw', import: 'default' },
);
const groupOf = (path: string) => (path.split('/').at(-1) ?? '').replace(/\.json$/, '');

afterEach(() => setLocale('en'));

describe('the admin English words', () => {
  it('bundles CORE, and the words file leaves out CORE and what the server says (the same lists)', () => {
    expect(coreFiles.map(groupOf).sort()).toEqual([...CORE].sort());
    expect([...CORE_GROUPS].sort()).toEqual([...CORE].sort());
    expect([...SERVER_SAID_GROUPS].sort()).toEqual(SERVER_SAID.map(groupOf).sort());
  });

  it('says every bundled word at once', () => {
    for (const [path, words] of Object.entries(english)) {
      if (!CORE.includes(groupOf(path))) continue;
      for (const id of Object.keys(words)) expect(hasMessage(id), id).toBe(true);
    }
  });

  it('bundles every group the shell, signing in, the help sheet, the shared table and the unsaved dialog say', () => {
    expect(Object.keys(shellSources)).toHaveLength(6);
    for (const [file, source] of Object.entries(shellSources)) {
      for (const [, group] of source.matchAll(/'admin\.([A-Za-z]+)\./g)) {
        expect(CORE, `${file} says admin.${group}.*: bundle its group (CORE) or move the words`).toContain(group);
      }
    }
  });

  it('has every other word once the one file is in', async () => {
    expect(adminWords['admin.tv.removeNamed']).toBe('Remove {name}');
    await adminWordsReady;
    expect(t('admin.tv.removeNamed', { name: 'Den' })).toBe('Remove Den');
    for (const id of Object.keys(adminWords)) expect(hasMessage(id), id).toBe(true);
  });

  it('spells them the British way in British English', async () => {
    await adminWordsReady;
    await setLocale('en-GB');
    expect(t('admin.appearance.editor.color')).toBe('Colour');
  });
});

const pi: ScreenWaiting = {
  kind: 'agent', kind_label: 'Raspberry Pi', label: 'hall-pi', address: '192.0.2.7',
  expires_in: 600, waiting_s: 40, shown: false, why_not: 'desktop-session:user',
} as ScreenWaiting;

function Page() {
  useAdminWords();
  return <main id="hda-main"><WaitingToBeSetUp waiting={[pi]} onAdopt={() => undefined} /></main>;
}

describe('a page once the words are in', () => {
  it('shows its words on its first paint, never hidden, never an id', async () => {
    await adminWordsReady;
    const view = render(<Page />);
    // Synchronously: the first commit already says the words.
    expect(screen.getByText(/A desktop \(or its login screen\) has this screen’s display/)).toBeTruthy();
    expect(document.getElementById('hda-main')?.style.visibility).toBe('');
    expect(document.body.textContent).not.toMatch(/admin\.[A-Za-z]+\./);
    view.unmount();
  });
});
