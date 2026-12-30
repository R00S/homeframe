/** Admin API: the house's one status source (backend api/status.py, core/screen_status.py). */

import { request } from './http';

/** The five states every screen is in, whatever kind of device it is. */
export type ScreenState = 'working' | 'asleep' | 'offline' | 'attention' | 'setup';
export type ScreenTone = 'ok' | 'idle' | 'warn' | 'alert';
export type ScreenKind = 'wall' | 'tablet' | 'phone' | 'browser' | 'tv' | 'eink' | 'touch';

export interface ScreenStatus {
  state: ScreenState;
  /** "Working", "Asleep", "Offline", "Needs attention", "Setting up". */
  word: string;
  tone: ScreenTone;
  /** One sentence: what is wrong and what to do, or what it is doing. */
  detail: string;
  /** When it was last heard from (ISO 8601). */
  seen: string | null;
  /** The words before `seen`'s time when it is said beyond silence ("Last checked in"). */
  seen_label?: string | null;
  /**
   * The same words as ids and values, from a server that sends them (#332,
   * backend core/screen_status.py): `word`, `detail` and `seen_label` stay
   * the English for an older admin and for what no catalog says.
   */
  word_id?: string;
  detail_id?: string;
  params?: Record<string, unknown> | null;
  seen_label_id?: string | null;
}

export interface StatusScreen {
  id: string;
  source: 'panel' | 'tv' | 'eink' | 'esp';
  kind: ScreenKind;
  name: string;
  room_id: string | null;
  /** Where it is managed. */
  href: string;
  status: ScreenStatus;
}

/** A published board naming a device Home Assistant no longer has (backend core/board_devices.py, #357). */
export interface GoneDevice {
  board_id: string;
  board_name: string;
  /** A window tile (`label` is its label), a setting of the window (`label` is its key), or another widget. */
  place: 'tile' | 'setting' | 'widget';
  label: string;
  entity_id: string;
  /** A tile's key in the board's arrangement (core/arrange.py `tile_keys`), for a link to that tile. */
  tile_key?: string;
}

export interface HouseStatus {
  screens: StatusScreen[];
  /** Absent from an older server. */
  gone_devices?: GoneDevice[];
  /** `total` is every screen listed, `setup` the ones still being set up among them (#357); `working` counts asleep ones. */
  counts: { total: number; working: number; attention: number; setup: number };
  /** `standalone`: the house said No to Home Assistant (absent from an older server). */
  ha: { configured: boolean; connected: boolean; standalone?: boolean };
}

export const statusApi = {
  houseStatus: () => request<HouseStatus>('GET', '/api/status'),
};
