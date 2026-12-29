/** Admin API: game mode and playing now (backend api/playing.py, #342). */

import { request } from './http';

/** A console being played (backend consoles/playing.py `rows`). */
export interface PlayingRow {
  console: string;
  name: string;
  room: string;
  /** '' when the console's integration does not name it. */
  game: string;
  person: string;
  person_name: string;
  since: string;
}

/** A console game mode and the rules may name (console time's, backend consoles/model.py). */
export interface PlayingConsole {
  id: string;
  name: string;
  room: string;
}

/** One TV's page: what plays on its consoles and its scene now. */
export interface TvPlaying {
  on: boolean;
  consoles: PlayingConsole[];
  playing: PlayingRow[];
  /** Its scene while a game is on; null otherwise. */
  game_mode: { since: string; lights: string[]; input: string; held: number } | null;
}

const enc = encodeURIComponent;

export const playingApi = {
  tv: (tvId: string) => request<TvPlaying>('GET', `/api/playing/tvs/${enc(tvId)}`),
  consoles: () => request<{ on: boolean; consoles: PlayingConsole[] }>('GET', '/api/playing/consoles'),
};
