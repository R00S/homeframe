/**
 * Entity picker — FR-B-4.
 *
 * "an entity picker with search + filter by domain/area/device across 2,199
 *  entities… search returns correct matches < 300ms"
 *
 * The live instance actually holds 2,816, and the backend's registry search
 * answers in ~0.35 ms — so the 300 ms budget is entirely a UI problem, not a
 * data problem. Two things protect it:
 *
 *   1. **The full list is fetched once and filtered locally.** A round trip per
 *      keystroke would put network latency inside the budget for no benefit at
 *      this scale.
 *   2. **Results are windowed.** Filtering 2,816 objects is sub-millisecond;
 *      rendering 2,816 DOM rows is not. Only the first slice is rendered, which
 *      is also all a human can look at.
 *
 * Shape: a field whose control is the current choice (its name; the id in the tooltip); open,
 * it becomes a popover — a search input, an area filter, and rows of entity
 * name · room · where it is used already (#359) · domain chip, the id too
 * with "Show ids" on (lib/showIds.ts). Shared by a dozen screens, so its props are its
 * contract and stay put.
 *
 * Searching is one way in; browsing is the other (#307): "By room" and "By
 * kind" list every device under its room or its kind, each group a heading
 * that opens, so a household that does not know what Home Assistant named
 * the thing can still find it. A search still narrows what the groups hold.
 *
 * A Home Assistant group (a `group.*`, or a light/switch/cover group helper)
 * opens to show its members, and a member that is itself a group opens in
 * turn — "Upstairs" is three room groups, and which lamps a pick will switch
 * should not be a trip to Home Assistant to find out. A member is choosable
 * where the picker's domains allow it, and shown either way.
 */

import { X } from 'lucide-react';
import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { api } from '../api';
import type { AreaInfo, EntityInfo } from '../types';
import { Button, Chip, Input, Segmented, Select } from './ui/ad';
import { isolate } from '../../src/core/format.js';
import { t } from '../../src/core/i18n.js';
import { useDeviceUses, usesLine } from '../lib/deviceUses';
import { useShowIds } from '../lib/showIds';
import { HelpLink } from './help/HelpSheet';

/** Rendering more than this is wasted work — nobody scans a thousand rows. */
const MAX_RENDERED = 100;

interface EntityPickerProps {
  value: string | null;
  onChange: (entityId: string | null) => void;
  /** Restrict to these domains — comes from the widget's supportedDomains. */
  domains?: string[];
  label?: string;
  allowClear?: boolean;
  /** The area the list opens on (a room's own devices first); "All areas" is a choice away. */
  area?: string;
  /** The entity chosen, as Home Assistant describes it (its class and unit), beside `onChange`. */
  onChoose?: (entity: EntityInfo | undefined) => void;
}

/** How the list is laid out: a flat list to search, or every device under its room or its kind. */
export type PickerView = 'search' | 'room' | 'kind';

/** What a kind is called, by Home Assistant domain; a domain not here is said from its own name. */
function kindName(domain: string): string {
  const said = t(`admin.picker.kind.${domain}`);
  if (said !== `admin.picker.kind.${domain}`) return said;
  const words = domain.replace(/_/g, ' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : domain;
}

/**
 * What a row calls an entity (#313): the household's name for it, else its
 * device's, else words made from its id. Home Assistant's newer integrations
 * name a device's main entity after the device and leave the entity's own
 * name empty, and the list read as ids.
 */
export function entityLabel(entity: Pick<EntityInfo, 'entity_id' | 'name' | 'device_name'> | undefined, entityId: string): string {
  const name = entity?.name?.trim();
  if (name && name !== entityId) return name;
  return entity?.device_name?.trim() || nameFromId(entityId);
}

/** The entities in groups, by room or by kind, the groups in name order (no room last). */
export function browseGroups(list: EntityInfo[], view: 'room' | 'kind'): Array<{ id: string; name: string; entities: EntityInfo[] }> {
  const groups = new Map<string, { id: string; name: string; entities: EntityInfo[] }>();
  for (const entity of list) {
    const id = view === 'room' ? (entity.area_id ?? '') : entity.domain;
    const name = view === 'room' ? (entity.area_name ?? t('admin.picker.noRoom')) : kindName(entity.domain);
    if (!groups.has(id)) groups.set(id, { id, name, entities: [] });
    groups.get(id)!.entities.push(entity);
  }
  return [...groups.values()].sort((a, b) => (a.id === '' ? 1 : 0) - (b.id === '' ? 1 : 0) || a.name.localeCompare(b.name));
}

let entityCache: EntityInfo[] | null = null;
let areaCache: AreaInfo[] | null = null;
/** Group id → its direct members (backend api/ha.py `group_members`). */
let groupCache: Record<string, string[]> = {};
/** What Home Assistant has that no search can find: no id of its own (no unique ID), so no registry entry. */
let unlistedCache: string[] = [];
let inflight: Promise<void> | null = null;
let loadedAt = 0;
/** Shared by every picker on the page, but not for the whole session: an
 *  entity added in Home Assistant (or HA connected in Setup) shows up within
 *  this long rather than at the next reload. An empty answer is not kept. */
const FRESH_MS = 5 * 60_000;

async function ensureLoaded(): Promise<void> {
  if (entityCache?.length && areaCache && Date.now() - loadedAt < FRESH_MS) return;
  if (!inflight) {
    inflight = (async () => {
      const [entities, areas, groups] = await Promise.all([
        // The backend caps `limit` at 500 per request, so the picker asks for
        // the maximum and pages until the list is complete.
        loadAllEntities(),
        api.listAreas(),
        loadGroups(),
      ]);
      entityCache = entities;
      areaCache = areas.areas;
      groupCache = groups;
      loadedAt = Date.now();
    })().finally(() => {
      inflight = null;
    });
  }
  await inflight;
}

/** Every entity Home Assistant has, from the shared cache (Jump to's devices, #359). */
export async function loadEntities(): Promise<EntityInfo[]> {
  await ensureLoaded();
  return entityCache ?? [];
}

/**
 * What a closed picker shows is only its choice's name: read for every picker
 * on the page at once (`ids`), never the whole list. The whole list (a big
 * house's 3,000 entities, seven reads) waits until somebody opens a picker or
 * points at one (December 2026: every page with a picker on it read it all).
 */
const named = new Map<string, EntityInfo>();
/** Asked for by `ids` and answered: one not in `named` is gone from Home Assistant. */
const answered = new Set<string>();
let asking: Set<string> | null = null;
const nameListeners = new Set<() => void>();

function askNames(ids: string[]): void {
  const wanted = ids.filter((id) => id && !answered.has(id) && !named.has(id) && !entityCache);
  if (!wanted.length) return;
  if (!asking) {
    asking = new Set();
    // Every picker drawn in this pass, in one read.
    queueMicrotask(() => {
      const batch = [...(asking ?? [])];
      asking = null;
      api.searchEntities({ ids: batch, limit: PAGE }).then(({ entities }) => {
        for (const entity of entities) if (batch.includes(entity.entity_id)) named.set(entity.entity_id, entity);
        for (const id of batch) answered.add(id);
      }, () => undefined).finally(() => {
        for (const listener of [...nameListeners]) listener();
      });
    });
  }
  for (const id of wanted) asking.add(id);
}

/** Members are a nicety: without them a group is still a row to pick. */
async function loadGroups(): Promise<Record<string, string[]>> {
  try {
    return (await api.listHaGroups()).groups ?? {};
  } catch {
    return {};
  }
}

/** The most entities the server sends in one page (backend api/ha.py MAX_SEARCH_LIMIT). */
const PAGE = 500;

async function loadAllEntities(): Promise<EntityInfo[]> {
  const first = await api.searchEntities({ limit: PAGE });
  unlistedCache = first.unlisted ?? [];
  const all = [...first.entities];
  // `total` is the unlimited match count, so we know how many pages remain.
  // A server that pages (#383, it says `offset`) gives the rest a page at a
  // time: a house of 2,200 entities in five reads, not one per domain.
  if (first.total > all.length && typeof first.offset === 'number') {
    const pages = await Promise.all(
      Array.from({ length: Math.ceil(first.total / PAGE) - 1 }, (_, index) =>
        api.searchEntities({ limit: PAGE, offset: (index + 1) * PAGE })),
    );
    const seen = new Set(all.map((entity) => entity.entity_id));
    for (const page of pages) {
      for (const entity of page.entities) {
        if (!seen.has(entity.entity_id)) {
          seen.add(entity.entity_id);
          all.push(entity);
        }
      }
    }
    return all;
  }
  // An older server has no offset: widen by domain.
  if (first.total > all.length) {
    const { domains } = await api.listDomains();
    const perDomain = await Promise.all(
      domains.map((domain) => api.searchEntities({ domain: [domain], limit: 500 })),
    );
    const seen = new Set(all.map((entity) => entity.entity_id));
    for (const page of perDomain) {
      for (const entity of page.entities) {
        if (!seen.has(entity.entity_id)) {
          seen.add(entity.entity_id);
          all.push(entity);
        }
      }
    }
  }
  return all;
}

export function EntityPicker({
  value,
  onChange,
  domains,
  label = 'Entity',
  allowClear = true,
  area,
  onChoose,
}: EntityPickerProps) {
  const [entities, setEntities] = useState<EntityInfo[]>(entityCache ?? []);
  const [areas, setAreas] = useState<AreaInfo[]>(areaCache ?? []);
  const [groups, setGroups] = useState<Record<string, string[]>>(groupCache);
  /** The groups opened to show their members, by path, so the same group opened in two places is two rows. */
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState(area ?? '');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('search' as PickerView);
  /** The groups opened while browsing, by view and group. */
  const [shownGroups, setShownGroups] = useState(() => new Set<string>());
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSearchMs, setLastSearchMs] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Where each device is used already (#359), read when the list first opens;
  // its id only with "Show ids" on.
  const uses = useDeviceUses(open);
  const withIds = useShowIds();
  const labelId = useId();
  const triggerId = useId();

  /** The whole list, wanted: the picker is open, or somebody is about to open it. */
  const [wanted, setWanted] = useState(Boolean(entityCache));
  const want = () => setWanted(true);
  useEffect(() => {
    if (open) setWanted(true);
  }, [open]);
  useEffect(() => {
    if (!wanted) return undefined;
    let cancelled = false;
    setLoading(!entityCache);
    ensureLoaded()
      .then(() => {
        if (cancelled) return;
        setEntities(entityCache ?? []);
        setAreas(areaCache ?? []);
        setGroups(groupCache);
        setLoading(false);
      })
      .catch((cause: Error) => {
        if (cancelled) return;
        setLoadError(cause.message);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  // Closed, only its choice's name (askNames above).
  const [, namesIn] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    nameListeners.add(namesIn);
    return () => { nameListeners.delete(namesIn); };
  }, []);
  useEffect(() => {
    if (value && !wanted) askNames([value]);
  }, [value, wanted]);

  // Close on outside click — a picker that traps focus is its own bug.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    // And on Escape, which is what a popover owes a keyboard.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const domainSet = useMemo(
    () => (domains && domains.length ? new Set(domains) : null),
    [domains],
  );

  /** The area asked for only when Home Assistant has it (a room that is no area lists every area's). */
  const shownArea = areas.some((one) => one.area_id === areaFilter) ? areaFilter : '';
  const matches = useMemo(() => {
    const started = performance.now();
    const needle = query.trim().toLowerCase();

    const results: EntityInfo[] = [];
    for (const entity of entities) {
      if (domainSet && !domainSet.has(entity.domain)) continue;
      if (view === 'search' && shownArea && entity.area_id !== shownArea) continue;
      if (needle) {
        const haystack = `${entity.entity_id} ${entity.name} ${entity.area_name ?? ''}`;
        if (!haystack.toLowerCase().includes(needle)) continue;
      }
      results.push(entity);
    }
    results.sort((a, b) => a.name.localeCompare(b.name));
    // Measured and surfaced so the FR-B-4 budget is observable rather than
    // assumed — the e2e test reads this attribute.
    setLastSearchMsSafely(setLastSearchMs, performance.now() - started);
    return results;
  }, [entities, domainSet, shownArea, query, view]);
  const groupsShown = useMemo(() => (view === 'search' ? [] : browseGroups(matches, view)), [matches, view]);
  const toggleGroup = (key: string) =>
    setShownGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** The devices of the picker's kinds it cannot offer, said under the list (no id of their own). */
  const unlisted = useMemo(
    () => (loading ? [] : unlistedCache.filter((id) => !domainSet || domainSet.has(id.split('.')[0] ?? ''))),
    [loading, domainSet],
  );

  const byId = useMemo(() => new Map(entities.map((entity) => [entity.entity_id, entity])), [entities]);
  const selected = value ? byId.get(value) ?? named.get(value) : undefined;

  const choose = (entityId: string) => {
    onChange(entityId);
    onChoose?.(byId.get(entityId));
    setOpen(false);
  };
  const toggle = (path: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  /** One row: the choice itself, and for a group the switch that opens it. */
  const row = (entityId: string, path: string, ancestors: readonly string[]) => {
    const entity = byId.get(entityId);
    const name = entityLabel(entity, entityId);
    const domain = entity?.domain ?? entityId.split('.')[0] ?? '';
    const choosable = !domainSet || domainSet.has(domain);
    // A group that contains one of its own ancestors would open forever.
    const members = (groups[entityId] ?? []).filter((member) => !ancestors.includes(member));
    const isOpen = opened.has(path);
    return (
      <li key={path}>
        <div className="hda-picker__row">
          <button
            type="button"
            aria-pressed={entityId === value}
            disabled={!choosable}
            title={choosable ? undefined : t('admin.picker.notHere', { kind: kindName(domain) })}
            className={`hda-picker__option${entityId === value ? ' is-selected' : ''}`}
            onClick={() => choose(entityId)}
          >
            {/* Its name and room first; the id only as small print under them (#313). */}
            <span className="hda-picker__who">
              <span className="hda-picker__name" dir="auto">{name}</span>
              <span className="hda-picker__sub">
                {entity?.area_name && <bdi className="hda-picker__where">{entity.area_name}</bdi>}
                {uses?.[entityId]?.length ? <span className="hda-picker__uses" data-uses={entityId}>{usesLine(uses[entityId])}</span> : null}
                {withIds ? <span className="hda-picker__id" data-advanced="">{entityId}</span> : null}
              </span>
            </span>
            {/* What kind of thing it is, in words ("Speaker", not "media_player"). */}
            <Chip tone="plain" className="hda-picker__domain">{kindName(domain)}</Chip>
          </button>
          {members.length > 0 && (
            <button
              type="button"
              className="hda-picker__expand"
              aria-expanded={isOpen}
              aria-label={t(isOpen ? 'admin.picker.membersHide' : 'admin.picker.membersShow', { count: members.length, name: isolate(name) })}
              onClick={() => toggle(path)}
            >
              {members.length}
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 4l4 4-4 4" /></svg>
            </button>
          )}
        </div>
        {isOpen && members.length > 0 && (
          <ul className="hda-picker__members" aria-label={t('admin.picker.membersOf', { name: isolate(name) })}>
            {members.map((member) => row(member, `${path}/${member}`, [...ancestors, entityId]))}
          </ul>
        )}
      </li>
    );
  };

  /** Arrow keys move through the list from the search box, Enter there picks the first (#393). */
  function moveByKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    const fromSearch = target instanceof HTMLInputElement && target.type === 'search';
    const inList = target.matches('.hda-picker__option, .hda-picker__group-head');
    if (!fromSearch && !inList) return;
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('.hda-picker__option:not(:disabled), .hda-picker__group-head'),
    );
    if (!items.length) return;
    const at = items.indexOf(target as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (event.key === 'Enter' && fromSearch) {
      event.preventDefault();
      items.find((item) => item.classList.contains('hda-picker__option'))?.click();
      return;
    }
    if (event.key === 'ArrowDown') next = items[Math.min(at + 1, items.length - 1)];
    else if (event.key === 'ArrowUp') {
      if (at <= 0) {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
        return;
      }
      next = items[at - 1];
    } else if (event.key === 'Home' && inList) next = items[0];
    else if (event.key === 'End' && inList) next = items[items.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  // Gone only once the list is in and does not hold it: not while it loads,
  // and not when it could not be read (#357).
  const gone = Boolean(value) && !selected && !loading && !loadError && (entities.length > 0 || answered.has(value ?? ''));

  return (
    <div className="hda-picker hda-field" ref={rootRef} data-search-ms={lastSearchMs ?? ''}>
      {label ? (
        <span className="hda-field__label" id={labelId}>
          {label}
        </span>
      ) : null}

      <button
        type="button"
        id={triggerId}
        className={`hda-picker__trigger${open ? ' is-open' : ''}${gone ? ' is-missing' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        // Named by its label *and* its own text, so "Add an occupancy sensor
        // Select an entity…" answers both the screen's name for the field and
        // what the button says — which is how the screens' tests find it.
        aria-labelledby={label ? `${labelId} ${triggerId}` : undefined}
        onClick={() => setOpen((current) => !current)}
        // About to open: the whole list starts on its way now.
        onPointerEnter={want}
        onFocus={want}
      >
        {selected ? (
          // The household's name for it; the id only in the tooltip (§9.1).
          <span className="hda-picker__selected" title={selected.entity_id}>
            <span className="hda-picker__name" dir="auto">{entityLabel(selected, selected.entity_id)}</span>
          </span>
        ) : value ? (
          // A dashboard can reference an entity that no longer exists (FR-HA-9);
          // show what it was rather than pretending nothing is set.
          <span className="hda-picker__selected hda-picker__selected--missing" title={value}>
            <span className="hda-picker__name">{nameFromId(value)}</span>
          </span>
        ) : (
          <span className="hda-picker__placeholder">{t('admin.picker.placeholder')}</span>
        )}
        <svg className="hda-picker__caret" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>

      {open && (
        <div
          className="hda-picker__panel"
          role="dialog"
          aria-label={label ? t('admin.picker.choose', { label: isolate(label) }) : t('admin.picker.chooseAny')}
          onKeyDown={moveByKeys}
        >
          <div className="hda-picker__filters">
            <Input
              autoFocus
              size="sm"
              type="search"
              aria-label={t('admin.picker.search')}
              placeholder={loading ? t('admin.picker.loading') : t('admin.picker.searchCount', { count: entities.length })}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {view === 'search' && (
              <Select
                className="hda-picker__area"
                aria-label={t('admin.picker.area')}
                value={shownArea}
                onChange={(event) => setAreaFilter(event.target.value)}
              >
                <option value="">{t('admin.picker.allAreas')}</option>
                {areas.map((area) => (
                  <option key={area.area_id} value={area.area_id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <Segmented<PickerView>
            className="hda-picker__views"
            label={t('admin.picker.view')}
            value={view}
            onChange={setView}
            options={[
              { value: 'search', label: t('admin.picker.view.search') },
              { value: 'room', label: t('admin.picker.view.room') },
              { value: 'kind', label: t('admin.picker.view.kind') },
            ]}
          />

          <p className="hda-picker__meta" role="status">
            {t('admin.picker.matches', { count: matches.length })}
            {/* How long the search took is for the budget checks (`data-search-ms`), not for people. */}
            {view === 'search' && matches.length > MAX_RENDERED && ` · ${t('admin.picker.showingFirst', { count: MAX_RENDERED })}`}
          </p>

          <ul className="hda-picker__list">
            {allowClear && value && (
              <li>
                <button
                  type="button"
                  className="hda-picker__option hda-picker__option--clear"
                  onClick={() => {
                    onChange(null);
                    setOpen(false);
                  }}
                >
                  {t('admin.picker.clear')}
                </button>
              </li>
            )}
            {view === 'search' && matches.slice(0, MAX_RENDERED).map((entity) => row(entity.entity_id, entity.entity_id, []))}
            {groupsShown.map((group) => {
              const key = `${view}:${group.id}`;
              // A search opens every group it leaves something in.
              const isOpen = shownGroups.has(key) || query.trim() !== '';
              return (
                <li key={key} className="hda-picker__group">
                  <button
                    type="button"
                    className="hda-picker__group-head"
                    aria-expanded={isOpen}
                    onClick={() => toggleGroup(key)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 4l4 4-4 4" /></svg>
                    <bdi className="hda-picker__group-name">{group.name}</bdi>
                    <span className="hda-picker__group-count">{group.entities.length}</span>
                  </button>
                  {isOpen && (
                    <ul className="hda-picker__members" aria-label={group.name}>
                      {group.entities.slice(0, MAX_RENDERED).map((entity) => row(entity.entity_id, `${key}/${entity.entity_id}`, []))}
                    </ul>
                  )}
                </li>
              );
            })}
            {!loading && matches.length === 0 && (
              <li className="hda-picker__empty">
                {loadError ? t('admin.picker.loadFailed', { error: loadError }) : entities.length === 0 ? t('admin.picker.none') : t('admin.picker.noMatch')}
              </li>
            )}
          </ul>
          {unlisted.length > 0 && (
            <p className="hda-picker__meta" data-picker-unlisted="" title={withIds ? unlisted.slice(0, 20).join(', ') : undefined}>
              {t('admin.picker.unlisted', { count: unlisted.length })}{' '}
              <HelpLink article="missing-devices">{t('admin.picker.unlistedWhy')}</HelpLink>
            </p>
          )}
        </div>
      )}

      {gone && !open && (
        // What happened and the two ways on, beside the field (#357).
        <div className="hda-picker__gone">
          <p className="hda-picker__gone-text">{t('admin.picker.gone')}</p>
          <div className="hda-row">
            <Button size="sm" onClick={() => setOpen(true)}>{t('admin.picker.chooseAnother')}</Button>
            {allowClear && <Button size="sm" onClick={() => onChange(null)}>{t('admin.picker.clearGone')}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Setting state during render is illegal in React; defer to a microtask.
 * The value is diagnostic only, so a frame of lag is irrelevant.
 */
function setLastSearchMsSafely(setter: (value: number) => void, value: number): void {
  queueMicrotask(() => setter(value));
}

/** "binary_sensor.kitchen_motion" → "Kitchen motion": what to say before Home
 *  Assistant's own name is known, or for an entity it no longer has. */
export function nameFromId(entityId: string): string {
  const object = entityId.slice(entityId.indexOf('.') + 1).replace(/_/g, ' ').trim();
  return object ? object[0]!.toUpperCase() + object.slice(1) : entityId;
}

/**
 * An entity by the name Home Assistant gives it, never its id (ADMIN-UX-PLAN
 * §9.1: ids only in a tooltip). Shares the picker's cache, so a page of chips
 * costs one load.
 */
export function EntityName({ id }: { id: string }) {
  const [name, setName] = useState(() => labelIn(entityCache, id));
  useEffect(() => {
    if (name) return undefined;
    let live = true;
    ensureLoaded()
      .then(() => { if (live) setName(labelIn(entityCache, id)); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [id, name]);
  return <span title={id}>{name || nameFromId(id)}</span>;
}

/** Test seam: the module-level cache would otherwise leak between tests. */
export function _resetEntityCache(): void {
  entityCache = null;
  areaCache = null;
  groupCache = {};
  unlistedCache = [];
  inflight = null;
  named.clear();
  answered.clear();
  asking = null;
}

/**
 * Several entities: the chosen ones as removable chips, and the one picker to
 * add another. The only way to choose entities for a list (ADMIN-UX-PLAN
 * P0-6): no typed ids, no comma-separated fields.
 */
export function EntityListPicker({
  value,
  onChange,
  domains,
  label,
}: {
  value: string[];
  onChange: (entityIds: string[]) => void;
  domains?: string[];
  label: string;
}) {
  const names = useEntityNames();
  return (
    <div className="grid gap-xs">
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-xs p-0" aria-label={label}>
          {value.map((id) => (
            <li key={id} className="hda-chip" title={id}>
              <bdi>{names[id] ?? nameFromId(id)}</bdi>
              <button
                type="button"
                className="hda-chip__remove"
                aria-label={t('admin.picker.remove', { name: isolate(names[id] ?? nameFromId(id)) })}
                onClick={() => onChange(value.filter((other) => other !== id))}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <EntityPicker
        value={null}
        label={value.length ? t('admin.picker.addAnother', { label: isolate(label.toLowerCase()) }) : label}
        domains={domains}
        allowClear={false}
        onChange={(id) => { if (id && !value.includes(id)) onChange([...value, id]); }}
      />
    </div>
  );
}

/** Friendly names for entity ids, from the picker's shared cache. */
function useEntityNames(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>(() => namesOf(entityCache));
  useEffect(() => {
    let live = true;
    ensureLoaded().then(() => { if (live) setNames(namesOf(entityCache)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return names;
}

function namesOf(list: EntityInfo[] | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entity of list ?? []) out[entity.entity_id] = entityLabel(entity, entity.entity_id);
  return out;
}

/** An entity's row name from the shared cache, or undefined before it is loaded or once it is gone. */
function labelIn(list: EntityInfo[] | null, id: string): string | undefined {
  const found = list?.find((entity) => entity.entity_id === id);
  return found ? entityLabel(found, id) : undefined;
}
