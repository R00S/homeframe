/**
 * A page of the admin loaded on demand.
 *
 * The admin's bundle has a budget (issue 192, scripts/check-bundle-budget.mjs):
 * what its index.html names is what every visit pays for before anything
 * shows. A page reached by going somewhere (one screen's own page, one theme's
 * editor) is a chunk of its own instead, so the first load does not carry it.
 *
 * It is fetched when somebody shows they are going there, not before: a
 * pointer over a link to its address, or focus on one (`installIntentPrefetch`,
 * main.tsx). Fetching every page ahead once the admin showed was twenty-odd
 * requests on each visit for pages most visits never open (December 2026).
 *
 * A move to a page whose code is still on its way waits for it before the
 * admin changes page (components/Shell.tsx `navigate`, `loadAddress`): the
 * page on screen stays, marked busy, until the next one's code is in, with no
 * blank and no placeholder rows between. A move to a page that is here is
 * drawn at once, as any other. Only an address opened
 * straight onto such a page shows App's one Suspense fallback (skeleton rows,
 * after a short wait). A failed fetch is forgotten: the next visit asks again.
 */

import { use, type ComponentType } from 'react';

/** Every page's loader, with the addresses (`/section/tab…`) it is shown at. */
const pages: Array<{ at: RegExp; load: () => Promise<unknown>; ready: () => boolean }> = [];

/**
 * @param load the dynamic `import()`, resolving to the page's component
 * @param at the addresses the page is shown at (the hash without `#`), for fetching it on intent
 * @returns a component that takes the page's own props
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>, at: RegExp): ComponentType<P> {
  // Not React.lazy: a lazy component whose code came ahead (on intent, or while
  // the last page stayed on screen) still suspended for a moment on its first
  // draw and showed the fallback. Here, code that is in draws at once.
  let Loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const once = () => {
    pending ??= load().then((component) => {
      Loaded = component;
    }, (error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
  pages.push({ at, load: once, ready: () => Loaded !== null });
  return function LazyPage(props: P) {
    if (!Loaded) use(once());
    const Page = Loaded as ComponentType<P>;
    return <Page {...props} />;
  };
}

/** Fetch the code of every page shown at `address` (`/household/chores`), if it is not here yet. */
export function prefetchAddress(address: string): void {
  for (const page of pages) {
    if (page.at.test(address)) void page.load().catch(() => undefined);
  }
}

/** Fetch the code of every page shown at `address`; settles when it is all here (or failed). */
export function loadAddress(address: string): Promise<void> {
  return Promise.all(pages.filter((page) => page.at.test(address)).map((page) => page.load().catch(() => undefined)))
    .then(() => undefined);
}

/** Whether every page shown at `address` has its code here: a move there draws at once, with nothing to wait for. */
export function addressReady(address: string): boolean {
  return pages.every((page) => !page.at.test(address) || page.ready());
}

/** The address a link goes to inside the admin, or null. */
function addressOf(target: EventTarget | null): string | null {
  const link = target instanceof Element ? target.closest('a[href^="#/"]') : null;
  return link ? (link.getAttribute('href') ?? '').slice(1) : null;
}

/**
 * Fetch a page's code when a pointer comes over a link to it, or a link to it
 * takes focus (a keyboard, Jump to's rows): usually a hundred milliseconds or
 * more before the click. Returns the way to stop.
 */
export function installIntentPrefetch(root: Document | HTMLElement = document): () => void {
  const intent = (event: Event) => {
    const address = addressOf(event.target);
    if (address) prefetchAddress(address);
  };
  const options = { passive: true, capture: true } as const;
  for (const type of ['pointerover', 'focusin', 'touchstart']) root.addEventListener(type, intent, options);
  return () => {
    for (const type of ['pointerover', 'focusin', 'touchstart']) root.removeEventListener(type, intent, options);
  };
}
