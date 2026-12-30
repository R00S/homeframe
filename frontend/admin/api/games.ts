/**
 * Games (#355, backend api/games.py): what the Kids' quiz pays, each child's
 * level, and whether games on a TV count as TV time. Admin only.
 */

import { request } from './http';

export interface GameSettings {
  points_per_right: number;
  daily_points: number;
  tv_minutes: number;
  pass_percent: number;
  /** Each kid's quiz level, 1 to 4, by person id. */
  levels: Record<string, number>;
  /** On Homeframe for TV, the Games screen counts as a kid's TV time (and is
   *  stopped by it) like an app. Off: it is neither. */
  counts_as_tv_time: boolean;
  set_by?: string | null;
}

export const gamesApi = {
  settings: () => request<GameSettings>('GET', '/api/games/settings'),
  saveSettings: (value: GameSettings) => request<GameSettings>('PUT', '/api/games/settings', value),
};
