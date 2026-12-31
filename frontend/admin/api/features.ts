/** Admin API: features, what each needs, and the help articles (backend api/features.py). */

import { request } from './http';
import type { StatusWords } from '../lib/statusWords';

export type Tier = 'core' | 'recommended' | 'optional';
/** stable: runs in real homes every day · beta: built and tested, not yet run on a real device */
export type Maturity = 'stable' | 'beta';
/** missing · found (not set up) · configured (set up, not checked live) · not_working · working */
export type DependencyStateName = 'missing' | 'found' | 'configured' | 'not_working' | 'working';
/** ready: has what it needs · unavailable: something it needs is missing · problem: something it needs is set up and confirmed broken */
export type FeatureStateName = 'ready' | 'unavailable' | 'problem';

export interface DependencyState {
  id: string;
  name: string;
  /** The name inside a sentence: "a smart plug", "Home Assistant". */
  name_in_sentence?: string;
  kind: string;
  core: boolean;
  state: DependencyStateName;
  /** False when Homeframe could not check a stage from here. */
  checked: boolean;
  /** false: nothing can tell whether it exists, and it is not set up ("Not set up"). */
  presence_known?: boolean;
  message?: string;
  fix?: string;
  /** The status board's word ids for `message` and `fix`, and their values (#332, lib/statusWords.ts). */
  message_id?: string;
  fix_id?: string;
  params?: Record<string, unknown>;
  since?: number;
  what_it_is: string;
  why: string;
  setup_link: string;
  help: string;
  /** The features that are on and use it (only in the dependency list). */
  used_by?: string[];
  /** Those of them that need it, not only better with it (#332); an older server leaves it out. */
  required_by?: string[];
}

export interface FeatureNeed {
  ids: string[];
  /** true = it needs it; false = it is better with it. */
  required: boolean;
  explanation: string;
  adds: string;
  help: string;
  satisfied: boolean;
  /** The dependency that serves it best. */
  dependency: DependencyState;
}

/** A need as the slim catalog sends it: `dependency_id` names an entry of the
 *  top-level list; a need its feature checked itself still has `dependency`. */
type WireNeed = Omit<FeatureNeed, 'dependency'> & { dependency?: DependencyState; dependency_id?: string };
type WireCatalog = Omit<FeatureCatalog, 'features'> & {
  features: (Omit<FeatureInfo, 'needs'> & { needs: WireNeed[] })[];
};

/** The catalog every reader knows: each need's `dependency` filled in from the
 *  one top-level list. A catalog in the full form (an older server, the demo)
 *  passes through unchanged. */
export function withDependencies(wire: WireCatalog): FeatureCatalog {
  const byId = new Map<string, DependencyState>();
  for (const dep of wire.dependencies ?? []) {
    const { used_by: _usedBy, required_by: _requiredBy, ...own } = dep;
    byId.set(dep.id, own);
  }
  return {
    ...wire,
    features: (wire.features ?? []).map((feature) => ({
      ...feature,
      needs: (feature.needs ?? []).map(({ dependency_id: id, dependency, ...need }) => ({
        ...need,
        dependency: dependency ?? { ...byId.get(id ?? '')! },
      })),
    })),
  };
}

/** How much of a feature works with no Home Assistant at all (docs/STANDALONE.md). */
export type Standalone = 'full' | 'limited' | 'no';

export interface FeatureInfo {
  id: string;
  name: string;
  tier: Tier;
  maturity: Maturity;
  /** For beta: what is new, what to expect and how to report. Empty for stable. */
  maturity_note: string;
  /** Without Home Assistant: works fully, with less (the note says what is left), or not at all. */
  standalone?: Standalone;
  standalone_note?: string;
  summary: string;
  devices: string[];
  /** Where in the admin it is set up, in words. */
  where: string;
  help: string;
  enabled: boolean;
  state: FeatureStateName;
  builds_on: string[];
  needs: FeatureNeed[];
  problem?: { state: string; message: string; fix: string; help: string } & StatusWords;
}

export interface AttentionItem {
  feature: string;
  /** Every feature that is on and stopped by the same broken thing. */
  features?: string[];
  dependency: string | null;
  text: string;
  detail: string;
  fix: string;
  help: string;
  /**
   * What the broken thing's own check said, empty where the server fell back to
   * its own sentence (#332): the admin says those and `text` in its language.
   * An older server leaves it out.
   */
  said?: { message: string; fix: string } & StatusWords;
}

export interface FeatureCatalog {
  /** "standalone": a house without Home Assistant; the admin hides what needs it. */
  mode?: 'standalone' | 'full';
  migrated: 'existing' | 'fresh' | 'manual' | null;
  features: FeatureInfo[];
  dependencies: DependencyState[];
  attention: AttentionItem[];
}

/** `group`: the task its index heading names (docs/help/index.md); "" for one the index does not link. */
export interface HelpListing { name: string; title: string; summary: string; group?: string; part?: string }
export interface HelpArticle { name: string; title: string; markdown: string }

export const featuresApi = {
  // Slim: each dependency once, not once per need (the demo house: 224 KB down to 142, 42 KB gzipped to 31).
  features: () => request<WireCatalog>('GET', '/api/features', undefined, { slim: true }).then(withDependencies),
  switchFeature: (id: string, enabled: boolean) =>
    request<{ id: string; enabled: boolean }>('PUT', `/api/features/${encodeURIComponent(id)}`, { enabled }),
  helpArticles: () => request<{ articles: HelpListing[] }>('GET', '/api/help'),
  searchHelp: (q: string) =>
    request<{ results: { name: string; title: string; line: string }[] }>('GET', `/api/help/search?q=${encodeURIComponent(q)}`),
  helpArticle: (name: string) => request<HelpArticle>('GET', `/api/help/${encodeURIComponent(name)}`),
};
