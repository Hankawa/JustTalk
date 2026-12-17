// How this network will do in calls, found out the same way calls find each other: ask STUN servers how this computer looks from outside, try the
// relays, try TURN. The report holds kinds and numbers, never addresses, so that people can send it to whoever helps them.
export interface NetReport {
  at: number;
  /** answered by at least one STUN server over UDP */ udp: boolean;
  /** the same outside port towards different servers: others can reach this computer directly */ stable?: boolean;
  /** a public IPv6 address was seen from outside */ v6: boolean;
  /** STUN servers that answered, of those asked */ stun: [number, number];
  /** TURN answered with a relay address */ turn?: boolean;
  /** signalling relays that are up, and how fast the fastest is */ relays: [number, number, number?];
  verdict: 'direct' | 'mostly' | 'relay' | 'none';
}
interface Cand {
  type: string;
  proto: string;
  addr: string;
  port: number;
  base?: string;
}
const parse = (c: string): Cand | undefined => {
  // candidate:<foundation> <component> <proto> <priority> <address> <port> typ <type> [raddr <a> rport <p>]
  const f = c.replace(/^a=/, '').split(' ');
  if (f.length < 8) return undefined;
  const r = f.indexOf('rport');
  return { proto: f[2].toLowerCase(), addr: f[4], port: +f[5], type: f[7], base: r > 0 ? f[r + 1] : undefined };
};
/** Candidates one server gives within a few seconds. */
async function gather(server: RTCIceServer, ms = 4000): Promise<Cand[]> {
  const pc = new RTCPeerConnection({ iceServers: [server], iceCandidatePoolSize: 0 }),
    out: Cand[] = [];
  pc.createDataChannel('x');
  const done = new Promise<void>(ok => {
    const t = setTimeout(ok, ms);
    pc.onicecandidate = e => {
      if (!e.candidate) {
        clearTimeout(t);
        return ok();
      }
      const c = parse(e.candidate.candidate);
      if (c) out.push(c);
    };
  });
  await pc.setLocalDescription(await pc.createOffer());
  await done;
  pc.close();
  return out;
}
const v6 = (a: string) => a.includes(':');
export async function netCheck(
  stun: string[],
  turn: RTCIceServer[],
  relays: { up: boolean; ms?: number }[],
): Promise<NetReport> {
  const per = await Promise.all(stun.map(u => gather({ urls: u }).catch(() => [] as Cand[]))),
    seen = per.map(l => l.filter(c => c.type === 'srflx' && c.proto === 'udp')),
    answered = seen.filter(l => l.length).length;
  // the same local port seen from two servers: does the outside port stay the same?
  const ports = new Map<string, Set<string>>();
  for (const l of seen)
    for (const c of l.filter(c => !v6(c.addr))) {
      const k = c.base ?? '?';
      if (!ports.has(k)) ports.set(k, new Set());
      ports.get(k)!.add(`${c.addr}:${c.port}`);
    }
  const multi = [...ports.values()].filter(s => s.size >= 1);
  let stable: boolean | undefined;
  if (answered >= 2 && multi.length) stable = multi.every(s => s.size === 1);
  let turnOk: boolean | undefined;
  if (turn.length)
    turnOk = (await Promise.all(turn.map(s => gather(s, 6000).catch(() => [])))).some(l =>
      l.some(c => c.type === 'relay'),
    );
  const up = relays.filter(r => r.up),
    fastest = up.map(r => r.ms ?? 9999).sort((a, b) => a - b)[0],
    udp = answered > 0,
    verdict: NetReport['verdict'] = !up.length
      ? 'none'
      : udp && stable !== false
        ? 'direct'
        : udp
          ? 'mostly'
          : turnOk
            ? 'relay'
            : 'none';
  return {
    at: Date.now(),
    udp,
    stable,
    v6: seen.some(l => l.some(c => v6(c.addr))),
    stun: [answered, stun.length],
    turn: turnOk,
    relays: [up.length, relays.length, fastest],
    verdict,
  };
}
/** What can be sent to somebody who helps: no addresses, no names. */
export const reportText = (r: NetReport, who: string) =>
  [
    `JustChat network check ${new Date(r.at).toISOString().slice(0, 16)}Z, ${who}`,
    `verdict: ${r.verdict}`,
    `udp: ${r.udp ? 'yes' : 'no'}, outside port stable: ${r.stable === undefined ? 'unknown' : r.stable ? 'yes' : 'no (symmetric NAT)'}, ipv6: ${r.v6 ? 'yes' : 'no'}`,
    `stun answered: ${r.stun[0]}/${r.stun[1]}, turn: ${r.turn === undefined ? 'not configured' : r.turn ? 'yes' : 'no'}`,
    `signalling relays up: ${r.relays[0]}/${r.relays[1]}${r.relays[2] !== undefined ? `, fastest ${r.relays[2]} ms` : ''}`,
  ].join('\n');
