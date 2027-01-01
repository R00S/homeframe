/**
 * Settings → Connections, the first page of Settings (#332): Home Assistant
 * first, then what the house's features use and the forms for what is in use.
 * A connection that no feature that is on relies on and nobody has set up is
 * folded away under "More connections", so a new house sees a short page
 * instead of fifteen empty forms. So does one only a feature's optional need
 * names (Kroger for Lists) until somebody sets it up.
 *
 * "In use" is read from two answers the admin already has: the feature
 * catalog (a dependency a feature that is on uses, or one that is set up) and
 * /api/integrations (a service that is set up, by the section its "Fix it"
 * opens). Until both are read only Home Assistant shows; if neither can be
 * read, every form shows, as before.
 */

import { useEffect, useState, type ComponentType } from 'react';

import { api, type Integration, type IntegrationsView } from '../../api';
import { peekRead } from '../../api/http';
import type { DependencyState, FeatureCatalog } from '../../api/features';
import { ApiTokens } from './ApiTokens';
import { FrigateAndCameras } from './Frigate';
import { HaHooks } from './HaHooks';
import { Hdhomerun } from './Hdhomerun';
import { HomeAssistant } from './HomeAssistant';
import { Homedocs } from './Homedocs';
import { Immich } from './Immich';
import { Kroger } from './Kroger';
import { Emby, Jellyfin } from './MediaServer';
import { Mealie } from './Mealie';
import { Mqtt } from './Mqtt';
import { MusicAssistant } from './MusicAssistant';
import { Overseerr } from './Overseerr';
import { Plex } from './Plex';
import { Synology } from './Synology';
import { Tunarr } from './Tunarr';
import { WatchTargets } from './WatchTargets';
import { CONNECTION_FOR } from '../features/connectionFor';
import { ConnectionsOverview, DepRow, depInUse, optionalConnections } from '../features/ConnectionsOverview';
import { featureNames } from '../features/names';
import { currentFeatures, refreshFeatures, useFeatures } from '../features/useFeatures';
import { FocusSection } from '../FocusSection';
import { t } from '../../../src/core/i18n.js';

export interface ConnectionEntry {
  /** The form's section id (`#/settings/<section>` opens it). */
  section: string;
  /** The registry dependencies the form sets up. */
  deps: string[];
  Form: ComponentType;
}

/** Every form after Home Assistant's, in the page's order. */
export const CONNECTION_FORMS: ConnectionEntry[] = [
  { section: 'connection-api-tokens', deps: ['homeframe_integration'], Form: ApiTokens },
  { section: 'connection-ha-hooks', deps: ['ha_hook_scripts'], Form: HaHooks },
  { section: 'connection-frigate', deps: ['frigate', 'frigate_events_mqtt', 'go2rtc', 'frigate_face_recognition', 'ha_cameras'], Form: FrigateAndCameras },
  { section: 'connection-overseerr', deps: ['overseerr'], Form: Overseerr },
  { section: 'plex', deps: ['plex', 'ha_plex', 'plex_publisher'], Form: Plex },
  { section: 'connection-jellyfin', deps: ['jellyfin'], Form: Jellyfin },
  { section: 'connection-emby', deps: ['emby'], Form: Emby },
  { section: 'connection-hdhomerun', deps: ['hdhomerun'], Form: Hdhomerun },
  { section: 'connection-tunarr', deps: ['tunarr'], Form: Tunarr },
  { section: 'connection-homedocs', deps: ['homedocs'], Form: Homedocs },
  { section: 'connection-immich', deps: ['immich'], Form: Immich },
  { section: 'connection-synology', deps: ['synology_photos'], Form: Synology },
  { section: 'connection-mealie', deps: ['mealie'], Form: Mealie },
  { section: 'connection-kroger', deps: ['kroger'], Form: Kroger },
  { section: 'connection-music', deps: ['music_assistant', 'ha_music_assistant'], Form: MusicAssistant },
  { section: 'connection-watch', deps: ['watch_targets'], Form: WatchTargets },
  { section: 'connection-mqtt', deps: ['mqtt_broker', 'frigate_events_mqtt'], Form: Mqtt },
];

/**
 * The sections in use: a dependency of theirs is in use, a service they set up
 * is set up, or a link names them (`#/settings/connection-immich`). Null when
 * nothing could be read: then everything is shown.
 */
export function sectionsInUse(
  catalog: FeatureCatalog | null, integrations: Integration[] | null, focus?: string,
): Set<string> | null {
  if (!catalog && !integrations) return null;
  const used = new Set<string>();
  const deps = new Set((catalog?.dependencies ?? []).filter((dep) => depInUse(dep, catalog?.features)).map((dep) => dep.id));
  for (const entry of CONNECTION_FORMS) {
    if (entry.deps.some((id) => deps.has(id))) used.add(entry.section);
  }
  for (const item of integrations ?? []) {
    const section = item.set_up ? /^#\/settings\/([a-z][a-z0-9-]*)$/.exec(item.fix)?.[1] : undefined;
    if (section) used.add(section);
  }
  if (focus) used.add(focus);
  return used;
}

/** Optional connections with no form on this page (a sensor in Home
 * Assistant, a device setting): a row each under "More connections", since
 * the forms there speak for the rest. */
export function optionalRows(catalog: FeatureCatalog | null): DependencyState[] {
  return optionalConnections(catalog).filter((dep) => !CONNECTION_FOR[dep.id]);
}

export function ConnectionsPage({ focus }: { focus?: string }) {
  // undefined: still reading; null: neither answer could be read.
  // What was read last, at once (the catalog and the services, both kept): the
  // forms are drawn on the first frame and the reads below bring them up to date.
  const [used, setUsed] = useState<Set<string> | null | undefined>(() => {
    const known = currentFeatures();
    const services = peekRead<IntegrationsView>('/api/integrations');
    return known && services ? sectionsInUse(known, services.integrations ?? null, focus) : undefined;
  });
  // Live, so a connection set up from its row leaves the fold.
  const catalog = useFeatures();
  useEffect(() => {
    let live = true;
    void Promise.allSettled([
      refreshFeatures(),
      Promise.resolve().then(() => api.integrations()),
    ]).then(([catalog, services]) => {
      if (!live) return;
      setUsed(sectionsInUse(
        catalog.status === 'fulfilled' ? catalog.value : null,
        services.status === 'fulfilled' ? services.value?.integrations ?? null : null,
        focus,
      ));
    });
    return () => { live = false; };
  }, [focus]);

  const shown = used === undefined ? [] : CONNECTION_FORMS.filter((entry) => used === null || used.has(entry.section));
  const folded = used === undefined || used === null ? [] : CONNECTION_FORMS.filter((entry) => !used.has(entry.section));
  const rows = used ? optionalRows(catalog) : [];
  const names = featureNames(catalog?.features);
  const count = folded.length + rows.length;
  return (
    <>
      {/* `#/settings/connection-immich`: the Integrations page's "Fix it". */}
      <FocusSection id={focus} />
      <HomeAssistant />
      <ConnectionsOverview />
      {shown.map(({ section, Form }) => <Form key={section} />)}
      {count ? (
        <details className="hda-disclosure" data-more-connections="">
          <summary>{t('admin.connections.more', { count })}</summary>
          <div className="hda-stack mt-sm min-w-0">
            <p className="hda-hint">{t('admin.connections.moreHint')}</p>
            {rows.length ? (
              <ul className="hda-deps">
                {rows.map((dep) => <DepRow key={dep.id} dep={dep} names={names} optional />)}
              </ul>
            ) : null}
            {folded.map(({ section, Form }) => <Form key={section} />)}
          </div>
        </details>
      ) : null}
    </>
  );
}
