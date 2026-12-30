/**
 * The settings screens, addressed one at a time.
 *
 * Each section is its own file; this is only the switch between them. The
 * grouping follows `Shell.tsx`'s SECTIONS — the way somebody arriving with a
 * problem would look, not the way the code is organized.
 */

import { About } from './About';
import type { DashboardSummary } from '../api';
import { Account } from './Account';
import { Alarms } from './Alarms';
import { CalendarFeed } from './CalendarFeed';
import { AuditTrail, Backup, DashboardTransfer } from './Backup';
import { BackupSchedule } from './BackupSchedule';
import { ConnectionsPage } from './connections/ConnectionsPage';
import { CoverLimits } from './CoverLimits';
import { Groups } from './Groups';
import { Home } from './Home';
import { Features } from './features/Features';
import { FeatureGate } from './features/FeatureGate';
import { DependencyBadge } from './features/DependencyBadge';
import { SECTIONS } from './Shell';
import { HouseAppearance } from './HouseAppearance';
import { ThemeGallery } from './themes/ThemeGallery';
import { Ignored } from './Ignored';
import { Integrations } from './Integrations';
import { FocusSection } from './FocusSection';
import { NetworkAndSignIn, TvLink } from './Network';
import { OidcSignInSection } from './OidcSignIn';
import { ProxySignInSection } from './ProxySignIn';
import { Templates } from './templates/Templates';
import { CustomTiles } from './tiles/CustomTiles';
import { CommunityGallery } from './gallery/CommunityGallery';
import { People } from './People';
import { Pets } from './people/Pets';
import { Pictures } from './Pictures';
import { Profiles } from './Profiles';
import { Activity } from './Activity';
import { ApiAndAssistants } from './automation/ApiAndAssistants';
import { VoiceRealtime } from './automation/VoiceRealtime';
import { Messages, TvApp } from './Screens';
import { MessageHistory, SendMessage } from './PersonMessages';
import { ScreenSoftware } from './ScreenSoftware';
import { HouseholdReport } from './system/HouseholdReport';
import { YouTubeSearch } from './media/YouTubeSearch';
import { ReportProblem } from './system/ReportProblem';
import { UpdateCentre } from './system/UpdateCentre';
import { Rooms } from './Rooms';
import { Screens } from './Screens';
import { Screensavers } from './Screensavers';
import { RunSetupAgain } from './SetupGuide';
import { Users } from './Users';
import { StandaloneSources } from './standalone/Sources';
import { Countdowns } from './standalone/Countdowns';
import { TrashDay } from './standalone/TrashDay';
import { InboxPage } from './inbox/InboxPage';
import { UnlockCard } from './standalone/UnlockCard';
import { lazyPage } from '../lib/lazyPage';

// The pages a person goes to for one errand, each loaded on demand
// (lib/lazyPage.tsx): the first load carries the sections' everyday pages only.
const AirQuality = lazyPage(() => import('./AirQuality').then((m) => m.AirQuality), /^\/settings\/sources(\/|$)/);
const Alerts = lazyPage(() => import('./Alerts').then((m) => m.Alerts), /^\/automations\/?$/);
const Chores = lazyPage(() => import('./Chores').then((m) => m.Chores), /^\/household\/chores(\/|$)/);
const HouseRecords = lazyPage(() => import('./HouseRecords').then((m) => m.HouseRecords), /^\/household\/records(\/|$)/);
const Moments = lazyPage(() => import('./Moments').then((m) => m.Moments), /^\/automations\/moments(\/|$)/);
const MorningBrief = lazyPage(() => import('./brief/MorningBrief').then((m) => m.MorningBrief), /^\/household\/brief(\/|$)/);
const MusicMode = lazyPage(() => import('./MusicMode').then((m) => m.MusicMode), /^\/household\/music(\/|$)/);
const Packages = lazyPage(() => import('./Packages').then((m) => m.Packages), /^\/household\/packages(\/|$)/);
const Permissions = lazyPage(() => import('./Permissions').then((m) => m.Permissions), /^\/people\/permissions(\/|$)/);
const Rules = lazyPage(() => import('./Rules').then((m) => m.Rules), /^\/automations\/rules(\/|$)/);
const Sports = lazyPage(() => import('./Sports').then((m) => m.Sports), /^\/household\/sports(\/|$)/);
const Energy = lazyPage(() => import('./Energy').then((m) => m.Energy), /^\/household\/energy(\/|$)/);
const Seasons = lazyPage(() => import('./Seasons').then((m) => m.Seasons), /^\/household\/seasons(\/|$)/);
const ThemeEditor = lazyPage(() => import('./themes/ThemeEditor').then((m) => m.ThemeEditor), /^\/design\/themes\/edit\//);
const Where = lazyPage(() => import('./Where').then((m) => m.Where), /^\/people\/where(\/|$)/);

// --- the screen ------------------------------------------------------------

/**
 * One section's page, chosen by the rail, and its tab, chosen by the strip
 * under the heading (both in the hash). Seven sections by what you manage —
 * screens, boards, pictures, rooms and people, automation, setup — each
 * owning that thing for every kind of screen.
 */
export function SettingsSection({
  section,
  tab,
  route,
  go,
  dashboards,
  onDashboardsChanged,
  onProfilesChanged,
}: {
  section: string;
  /** The section's tab ('' for its first). */
  tab: string;
  /** Everything after the section in the hash, for drill-downs (a TV's page). */
  route: string[];
  go: (path: string) => void;
  dashboards: DashboardSummary[];
  /** A restore or an import changed what exists; the list should be refetched. */
  onDashboardsChanged?: () => void;
  /** A device profile was added, changed or removed under Screens. */
  onProfilesChanged?: () => void;
}) {
  // The sections stack straight into the page's grid (`hda-page`): each one is a
  // heading, a hint and its controls, separated by a hairline — not a card.
  // A page whose feature is off says so, with the switch, instead of its controls.
  const gate = SECTIONS.find((entry) => entry.id === section)?.tabs?.find((entry) => entry.value === tab)?.feature;
  return gate ? <FeatureGate feature={gate}>{renderSection()}</FeatureGate> : renderSection();

  function renderSection() {
  switch (section) {
    case 'features':
      return <><UnlockCard /><Features focus={route[0]} /></>;
    case 'home':
      return <><Home /><UnlockCard /></>;
    case 'screens':
      return <Screens dashboards={dashboards} tab={tab} route={route} go={go} onProfilesChanged={onProfilesChanged} />;
    case 'rooms':
      // A room's blinds' travel limits are a fact about its hardware.
      // Light groups are rooms' business (#358), not people's.
      return <><Rooms focus={route[0]} drawer={route[1]} /><Groups /><CoverLimits /></>;
    case 'people':
      return tab === 'where' ? <><DependencyBadge feature="room_presence" /><Where /></>
        : tab === 'accounts' ? <Users dashboards={dashboards} />
        : tab === 'permissions' ? <><Permissions dashboards={dashboards} /><FocusSection id={route[1]} /></>
        : <><People /><Pets /><CalendarFeed /></>;
    case 'design':
      // The Boards list itself is App's (it opens the editor); these are the rest.
      if (tab === 'themes') {
        return route[1] === 'edit' && route[2]
          ? <ThemeEditor key={route[2]} id={route[2]} compare={route[3] === 'compare'} dashboards={dashboards} go={go} />
          : <ThemeGallery dashboards={dashboards} go={go} />;
      }
      return tab === 'templates' ? <Templates route={route} go={go} />
        : tab === 'gallery' ? <CommunityGallery route={route} go={go} />
        : tab === 'tiles' ? <CustomTiles />
        : tab === 'look' ? <><HouseAppearance part="look" /><FocusSection id={route[1]} /></>
        : tab === 'night' ? <><HouseAppearance part="night" /><FocusSection id={route[1]} /></>
        : tab === 'pictures' ? <><Pictures /><FocusSection id={route[1]} /></>
        : tab === 'screensavers' ? <Screensavers />
        : null;
    case 'household':
      return tab === 'inbox' ? <InboxPage />
        : tab === 'brief' ? <MorningBrief route={route} go={go} />
        : tab === 'music' ? <><DependencyBadge feature="music_mode" /><MusicMode /></>
        : tab === 'alarms' ? <Alarms />
        : tab === 'chores' ? <Chores />
        : tab === 'countdowns' ? <Countdowns />
        : tab === 'trash' ? <TrashDay />
        : tab === 'records' ? <HouseRecords />
        : tab === 'sports' ? <Sports />
        : tab === 'packages' ? <><DependencyBadge feature="packages" /><Packages /></>
        : tab === 'energy' ? <Energy />
        : tab === 'seasons' ? <><DependencyBadge feature="seasons" /><Seasons /></>
        : <><SendMessage /><Messages /></>;
    case 'automations':
      // Rules react to the house; alerts describe it. Both answer "what should
      // a screen do on its own".
      return tab === 'rules' ? <><DependencyBadge feature="rules" /><Rules dashboards={dashboards} /></>
        : tab === 'moments' ? <><Moments /><FocusSection id={route[1]} /></>
        : <Alerts />;
    case 'settings':
      if (tab === 'sources') return <><StandaloneSources /><AirQuality /><FocusSection id={route[1]} /></>;
      if (tab === 'network') return <><NetworkAndSignIn /><OidcSignInSection /><ProxySignInSection /><TvLink /></>;
      if (tab === 'backup') {
        return (
          <>
            <Backup onRestored={onDashboardsChanged} />
            <BackupSchedule />
            <DashboardTransfer dashboards={dashboards} onImported={onDashboardsChanged} />
          </>
        );
      }
      if (tab === 'language') return <><HouseAppearance part="language" /><FocusSection id={route[1]} /></>;
      if (tab === 'system') return <><UpdateCentre /><RunSetupAgain /><ScreenSoftware /><TvApp /><HouseholdReport /><ReportProblem /><About /></>;
      if (tab === 'activity') return <><Activity /><MessageHistory /></>;
      if (tab === 'advanced') {
        // What a household does not need day to day: kept, folded out of the way.
        return <><ApiAndAssistants /><VoiceRealtime /><Ignored /><Profiles onChanged={onProfilesChanged} /><AuditTrail /></>;
      }
      // What Homeframe connects to, and below it what each service reports (#358: one page, not two).
      return <><ConnectionsPage focus={route[0]} /><Integrations /><YouTubeSearch /></>;
    case 'account':
      return <Account />;
    default:
      return null;
  }
  }
}
