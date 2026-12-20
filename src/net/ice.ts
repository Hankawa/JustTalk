// Which address servers a connection starts with. Direct first: STUN finds the way for almost everybody, and a public relay (TURN) is a shared,
// limited thing — every connection that asks for relay addresses holds a port on it for as long as it lives, whether it uses it or not (on
// 2026-12-21 sixteen idle clients filled ours, and the two people who needed it got nothing). So a relay is added only when the direct way does not
// come up, and a pair that needed it once starts with it for a while, so that it reconnects as fast as before.
const RELAY = /^turns?:/i;

export const isRelay = (s: RTCIceServer) => ([] as string[]).concat(s.urls).some(u => RELAY.test(u));
/** Whether there is any relay to fall back on. */
export const hasRelay = (all: readonly RTCIceServer[]) => all.some(isRelay);
/** The servers without relays: what a connection starts with. */
export const direct = (all: readonly RTCIceServer[]) => all.filter(s => !isRelay(s));

/** How long a pair that needed a relay starts with one again; a network that blocks direct ways usually still does an hour later. */
export const REMEMBER_MS = 60 * 60e3;
const needed = new Map<string, number>();
/** Somebody could only be reached through a relay. */
export function markRelay(id: string, now = Date.now()) {
  needed.set(id, now);
  if (needed.size > 200) needed.delete(needed.keys().next().value!);
}
export const relayNeeded = (id: string, now = Date.now()) => now - (needed.get(id) ?? -Infinity) < REMEMBER_MS;
/** The servers a new connection to `id` starts with: the relay too when it is forced, or when this pair needed it lately. */
export const serversFor = (id: string, all: readonly RTCIceServer[], force = false): RTCIceServer[] =>
  force || relayNeeded(id) ? [...all] : direct(all);
/** for tests */
export const forgetRelays = () => needed.clear();
