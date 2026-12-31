/**
 * "This Homeframe's address", for a new screen that asks for it.
 *
 * A screen from an image looks for Homeframe by itself. On another part of
 * the network (another Wi-Fi network, a VLAN) it may not find it, and then it
 * asks for the address: this is the one to type, as screens reach this server
 * (lib/serverOrigin.ts; never Home Assistant's ingress address).
 */

import { isLoopback } from '../../lib/loopback';
import { useServerOrigin } from '../../lib/serverOrigin';
import { sentence } from '../../lib/sentence';
import { Note } from '../ui/ad';

/** What to type on the screen: `192.0.2.20:8080`, or the whole address when it is https. */
export function typedAddress(origin: string): string {
  return origin.replace(/^http:\/\//, '').replace(/\/+$/, '');
}

export function ServerAddress() {
  const origin = useServerOrigin();
  return (
    <span data-server-address="">
      {sentence('admin.found.thisAddress', { address: <b dir="ltr" className="hda-id">{typedAddress(origin)}</b> })}
    </span>
  );
}

/**
 * Under an address handed to a new screen (#387): when it is still a loopback
 * one (the admin opened as localhost, and the server could not tell its own
 * network address), what to type in its place. Nothing otherwise.
 */
export function LoopbackNote({ origin }: { origin: string }) {
  if (!isLoopback(origin)) return null;
  let host = origin;
  try {
    host = new URL(origin).hostname;
  } catch { /* the origin as it is */ }
  return (
    <Note tone="accent">
      {/* Bold, not the id face: on the accent note the id face is too faint, and
          this is the address not to type, said in words. */}
      {sentence('admin.pair.loopback', { host: <strong dir="ltr">{host}</strong> })}
    </Note>
  );
}
