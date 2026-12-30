/**
 * The admin's one event stream (backend api/admin_events.py, ADMIN-UX-PLAN
 * §9.5): the house's status whenever it changes, and a nudge when Activity
 * has something new. It replaces the 30 s polls. While the stream is down
 * the caller polls instead, so a proxy that will not carry a socket still
 * gets counts, only slower.
 */

import { useEffect, useRef, useState } from 'react';

import type { HouseStatus } from '../api';
import { wsUrl } from '../lib/base';
import { staleReads, streamEnded, streamedRead } from '../api/http';

/** Fired on the window when Activity has something new. */
export const ACTIVITY_EVENT = 'hda-activity';
const RETRY_MS = [1_000, 3_000, 10_000, 30_000];
const PING_MS = 25_000;

export function useAdminEvents(enabled: boolean, onStatus: (status: HouseStatus) => void): boolean {
  const [live, setLive] = useState(false);
  const handler = useRef(onStatus);
  handler.current = onStatus;

  useEffect(() => {
    if (!enabled || typeof WebSocket === 'undefined') return undefined;
    let socket: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let retry: number | null = null;
    let ping: number | null = null;

    const open = () => {
      socket = new WebSocket(wsUrl('/ws/admin'));
      socket.onopen = () => {
        setLive(true);
        ping = window.setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send('ping'), PING_MS);
      };
      socket.onmessage = (event) => {
        try {
          // Only a stream that answers counts as up: one that opens and dies
          // keeps backing off instead of reconnecting every second.
          attempt = 0;
          const message = JSON.parse(String(event.data)) as { type: string; status?: HouseStatus; alerts?: unknown };
          // The lists kept a moment (api/http.ts) are read again next time: the
          // screens' on a new status, every one when Activity has a change (a
          // write here, in another tab, or by somebody else).
          if (message.type === 'status') staleReads(/\/api\/(panels|tv-hub\/|boards\/)/);
          // (The stream's own answers stand: it says itself when they change.)
          else if (message.type === 'activity') staleReads(undefined, { streamed: false });
          // What the stream keeps current is read from it, not the server, while it is up:
          // the status, and what is wrong right now (Home's alerts, once every 30 s before).
          if (message.type === 'status' && message.status) streamedRead('/api/status', message.status);
          else if (message.type === 'alerts' && message.alerts) streamedRead('/api/alerts/live', message.alerts);
          if (message.type === 'status' && message.status) handler.current(message.status);
          else if (message.type === 'activity') window.dispatchEvent(new Event(ACTIVITY_EVENT));
        } catch {
          /* a frame that is not ours is ignored */
        }
      };
      socket.onclose = (event) => {
        setLive(false);
        streamEnded();
        if (ping !== null) window.clearInterval(ping);
        // 1008: not (or no longer) an admin. Asking again will not change that.
        if (stopped || event.code === 1008) return;
        retry = window.setTimeout(open, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
        attempt += 1;
      };
    };
    open();
    return () => {
      stopped = true;
      if (retry !== null) window.clearTimeout(retry);
      if (ping !== null) window.clearInterval(ping);
      socket?.close();
      streamEnded();
      setLive(false);
    };
  }, [enabled]);

  return live;
}
