/**
 * The shared request path for the admin API client.
 *
 * Every mutating call carries the CSRF header (FR-SEC-1's double-submit), read
 * from the deliberately-readable cookie. Centralizing it here means an endpoint
 * cannot be added later that quietly forgets it — which is exactly the bug that
 * silently 403'd every WebRTC negotiation in M2.
 */

import { withBase } from '../lib/base';

export function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)hadash_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : '';
}

/**
 * A session that ends while the admin is open (it expired, or a password
 * change elsewhere revoked it) fails every read with a 401. Rather than each
 * screen showing that as empty, the app hears it once and shows the sign-in.
 * The boot check (`/api/auth/me`) answers that question itself.
 */
export const SIGNED_OUT_EVENT = 'hadash:signed-out';

function signedOutIf(status: number, path: string): void {
  if (status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
}

/**
 * How the admin's writes have ended, counted (#373): a button that was busy
 * says "Saved" on itself only when a write it waited on came back 2xx and
 * none failed meanwhile (ui/ad.tsx Button). Reads (GET) are not counted: a
 * Test or a Refresh that only reads never claims to have saved.
 */
export const writes = { ok: 0, failed: 0 };
function counted(method: string, ok: boolean): void {
  if (method === 'GET') return;
  if (ok) writes.ok += 1;
  else writes.failed += 1;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: unknown,
  ) {
    super(message);
  }
}

/**
 * A save refused because the record changed since this page loaded it — in
 * another tab, or by someone else (backend api/revision.py). Every record the
 * admin edits carries a `revision`; sending it back with `ifRevision` turns a
 * silent overwrite of the other save into this error, said the same way on
 * every page because it is made here, not per screen.
 */
export const STALE_MESSAGE = 'Changed elsewhere — reload to see the latest.';

export class StaleError extends ApiError {
  constructor(
    /** The revision the server holds now. */
    readonly currentRevision: number,
    detail?: unknown,
  ) {
    super(STALE_MESSAGE, 409, detail);
  }
}

export function isStale(error: unknown): error is StaleError {
  return error instanceof StaleError;
}

/** The query that makes a save an edit from `revision`; none, unchecked. */
export function ifRevision(revision: number | undefined): { if_revision?: number } {
  return revision === undefined ? {} : { if_revision: revision };
}

/** The error a failed response becomes — one shape for both request kinds. */
async function failure(response: Response, path: string): Promise<ApiError> {
  signedOutIf(response.status, path);
  let detail: unknown;
  try {
    detail = await response.json();
  } catch {
    detail = await response.text();
  }
  const current = response.headers.get('X-Current-Revision');
  if (response.status === 409 && current !== null) return new StaleError(Number(current), detail);
  const message =
    typeof detail === 'object' && detail !== null && 'detail' in detail
      ? String((detail as { detail: unknown }).detail)
      : `${response.status} ${response.statusText}`;
  return new ApiError(message, response.status, detail);
}

/**
 * The reads on their way, by address: a page whose parts each read the same
 * list as they are drawn (People and its rows both asking for `/api/people`,
 * Settings' connections twice) sends one request, and each caller gets its own
 * copy of the answer to change as it likes.
 */
const reading = new Map<string, Promise<unknown>>();

/**
 * The house's lists, kept a short while (December 2026): moving between pages
 * read `/api/rooms` eight times in fourteen moves, `/api/people` six, and a
 * page and the band each read `/api/panels` one after another. A list read
 * again within KEEP_MS is answered from here, without a request. Only these
 * lists: a poll of something live (a console, a pairing code, now playing),
 * the setup guide's progress and anything else changed outside the admin's
 * own writes always asks the server. Any write makes every kept answer stale, and so does
 * the admin's event stream saying the house changed (hooks/useAdminEvents.ts).
 *
 * A stale answer is still what `peekRead` gives, so a page shows what it
 * showed last at once and its read brings it up to date behind it.
 */
export const KEEP_MS = 60_000;
const KEPT = new RegExp('^/api/(' + [
  // Changed only through the admin (each write here, or Activity's event for
  // one elsewhere, makes them stale), or by a screen (the status event).
  'rooms', 'people', 'people/pets', 'profiles', 'dashboards', 'themes', 'groups', 'cover-limits', 'calendar-feed', 'ignored',
  'integrations', 'intercom', 'panels', 'tv-hub/tvs', 'tv-hub/health',
  // Home Assistant's areas and groups, and Frigate's cameras: a minute behind at most.
  'ha/areas', 'ha/groups', 'frigate/cameras',
].map((path) => path.replace('/', '\\/')).join('|') + ')$');
const kept = new Map<string, { at: number; value: unknown }>();

/** Whether reads are kept: not under vitest, where each test mocks its own answers (`homeframeKeepReads` opts in). */
function keeping(): boolean {
  return import.meta.env.MODE !== 'test' || Boolean((globalThis as { homeframeKeepReads?: boolean }).homeframeKeepReads);
}

/**
 * Kept answers stale (a write, or the house changed): the next read asks the
 * server. Every one, or only those whose address `only` matches.
 */
export function staleReads(only?: RegExp): void {
  if (!only) reading.clear();
  for (const [key, entry] of kept) {
    if (!only || only.test(new URL(key).pathname)) entry.at = 0;
  }
}

/** The last answer to a kept read (fresh or not), a copy, or undefined: what a page draws before its read is back. */
export function peekRead<T>(path: string): T | undefined {
  const entry = kept.get(new URL(withBase(path), window.location.origin).href);
  return entry ? copy(entry.value as T) : undefined;
}

/** The JSON request every endpoint goes through. Exported for the modules
 *  that keep their own endpoint table beside this one (`tvhub.ts`). */
export async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  params?: Record<string, string | number | boolean | string[] | undefined>,
): Promise<T> {
  const url = new URL(withBase(path), window.location.origin);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) url.searchParams.append(key, item);
    else url.searchParams.set(key, String(value));
  }

  if (method !== 'GET' || body !== undefined) {
    staleReads();
    return send<T>(method, url, path, body);
  }
  const key = url.href;
  const keep = keeping() && KEPT.test(path) && !params;
  const fresh = keep ? kept.get(key) : undefined;
  if (fresh && Date.now() - fresh.at < KEEP_MS) return Promise.resolve(copy(fresh.value as T));
  const out = reading.get(key);
  if (out) return out.then(copy) as Promise<T>;
  const read = send<T>(method, url, path, body).then((value) => {
    // Kept only if no write went out meanwhile (it made `reading` forget this read).
    if (keep && reading.get(key) === read) kept.set(key, { at: Date.now(), value: copy(value) });
    return value;
  }).finally(() => {
    if (reading.get(key) === read) reading.delete(key);
  });
  reading.set(key, read);
  return read;
}

/** A second caller's own copy of a shared answer (the first caller has the original). */
function copy<T>(value: T): T {
  return value === undefined || value === null ? value : structuredClone(value);
}

async function send<T>(method: string, url: URL, path: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrfToken() }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  counted(method, response.ok);
  if (!response.ok) throw await failure(response, path);

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * A multipart request. It cannot go through `request` — that helper sets a
 * JSON content type, and letting the browser set its own boundary is the
 * whole point of a multipart body. Same CSRF header, same error shape.
 */
export async function requestForm<T>(method: string, path: string, form: FormData): Promise<T> {
  staleReads();
  const response = await fetch(withBase(path), {
    method,
    credentials: 'same-origin',
    headers: { 'X-CSRF-Token': csrfToken() },
    body: form,
  });
  counted(method, response.ok);
  if (!response.ok) throw await failure(response, path);
  return (await response.json()) as T;
}

/**
 * A file sent as it is (`application/octet-stream`): the server reads the
 * bytes itself and caps them as they arrive, with nothing spooled to disk on
 * the way (a `.homeframe` file, backend api/packages.py). Same CSRF header,
 * same error shape.
 */
export async function requestBytes<T>(
  path: string,
  body: Blob,
  params?: Record<string, string>,
): Promise<T> {
  staleReads();
  const url = new URL(withBase(path), window.location.origin);
  for (const [key, value] of Object.entries(params ?? {})) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/octet-stream',
      'X-CSRF-Token': csrfToken(),
    },
    body,
  });
  counted('POST', response.ok);
  if (!response.ok) throw await failure(response, path);
  return (await response.json()) as T;
}

/**
 * A multipart upload that says how far it has got: `fetch` cannot report how
 * much of a request body has gone, so this one is an XMLHttpRequest. Same CSRF
 * header, and a refusal is read by the same `failure` as every other call.
 * `onProgress` hears 0..1 while the body goes up.
 */
export function requestUpload<T>(
  method: string,
  path: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
): Promise<T> {
  staleReads();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, withBase(path));
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-CSRF-Token', csrfToken());
    if (onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
    }
    xhr.onerror = () => reject(new ApiError('The upload did not reach the server.', 0));
    xhr.onabort = () => reject(new ApiError('The upload was stopped.', 0));
    xhr.onload = () => {
      const response = new Response(xhr.status === 204 ? null : xhr.responseText, {
        status: xhr.status,
        statusText: xhr.statusText,
        headers: { 'Content-Type': xhr.getResponseHeader('Content-Type') ?? 'text/plain' },
      });
      if (!response.ok) {
        void failure(response, path).then(reject);
        return;
      }
      response.json().then((body: unknown) => resolve(body as T), () => resolve(undefined as T));
    };
    xhr.send(form);
  });
}
