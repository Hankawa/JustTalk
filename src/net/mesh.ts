// Full-mesh WebRTC room. Audio and data go directly between participants; signalling is end-to-end encrypted (see signal.ts).
import type { Signal } from './signal.ts';
import { tagHash, token } from './crypto.ts';
import { direct, hasRelay, markRelay, relayNeeded } from './ice.ts';
export type LinkState = 'connecting' | 'direct' | 'relayed' | 'reconnecting' | 'failed';
export interface PeerStats {
  state: LinkState;
  rttMs?: number;
  lossPct?: number;
  /** bytes waiting on the control and audio data channels: a stalled channel holds captions back while voices still arrive (0.7.2) */
  ctlQueued?: number;
  bulkQueued?: number;
  upKbps?: number;
  downKbps?: number;
  lan?: boolean;
}
export interface MeshEvents {
  join(id: string): void;
  leave(id: string): void;
  track(id: string, s: MediaStream): void;
  open(id: string): void;
  message(id: string, m: any): void;
  bulk(id: string, b: ArrayBuffer): void;
  stats(id: string, s: PeerStats): void;
  full?(): void;
  /** for diagnostics: a connection came up after `ms`, or (`asked`) relay addresses were added to it */ link?(
    id: string,
    x: { ms: number; relay: boolean; asked?: boolean },
  ): void;
}
export const MAX_PEERS = 7;
const HELLO_MS = 12000;
interface Peer {
  id: string;
  sid: string;
  pc: RTCPeerConnection;
  ctl?: RTCDataChannel;
  bulk?: RTCDataChannel;
  starter: boolean;
  stats: PeerStats;
  cands: RTCIceCandidateInit[];
  sendTimer?: any;
  early: RTCIceCandidateInit[];
  lastSeen: number;
  downSince?: number;
  lastRestart: number;
  restarts: number;
  bytes?: { up: number; down: number; t: number; lost: number; got: number };
  opened: boolean;
  gen: number;
  /** relay addresses are asked for: only once the direct way did not come up (net/ice.ts) */ relay: boolean;
  /** when both descriptions were in place, so that checking could begin */ iceAt?: number;
  made: number;
}
/** How long the direct way may take once both sides know each other's addresses, before a relay is added. Direct connections come up in well under a
 *  second after that, also between continents; this is after the signalling, however slow it is. */
export const RELAY_AFTER_MS = 2500;
const tune = (sdp: string) =>
  sdp.replace(/(a=fmtp:(\d+) [^\r\n]*)/g, (l, _a, pt) =>
    new RegExp(`a=rtpmap:${pt} opus/48000`).test(sdp)
      ? l.replace(/;?(maxaveragebitrate|usedtx|stereo|useinbandfec)=\d+/g, '') +
        ';maxaveragebitrate=48000;useinbandfec=1;usedtx=0'
      : l,
  );
export class Mesh {
  readonly sid = token(8);
  private peers = new Map<string, Peer>();
  private gone = new Map<string, string>();
  private timers: any[] = [];
  private closed = false;
  private track: MediaStreamTrack | null;
  private signal: Signal;
  private secret: string;
  private proof: string;
  private ice: RTCIceServer[];
  private ev: MeshEvents;
  private blocked: (id: string) => boolean;
  private relayOnly: boolean;
  constructor(
    signal: Signal,
    secret: string,
    track: MediaStreamTrack | null,
    ice: RTCIceServer[],
    ev: MeshEvents,
    o: { blocked?: (id: string) => boolean; relayOnly?: boolean } = {},
  ) {
    this.signal = signal;
    this.secret = secret;
    this.proof = tagHash('member:' + secret).slice(0, 24);
    this.track = track;
    this.ice = ice;
    this.ev = ev;
    this.blocked = o.blocked ?? (() => false);
    this.relayOnly = !!o.relayOnly;
  }
  start() {
    this.signal.enter(this.secret);
    const hi = () => this.signal.broadcast(this.secret, { t: 'hello', sid: this.sid });
    for (const d of [0, 1200, 3500, 7000]) this.timers.push(setTimeout(hi, d));
    this.timers.push(
      setInterval(hi, HELLO_MS),
      setInterval(() => void this.tick(), 1000),
    );
  }
  ids() {
    return [...this.peers.keys()];
  }
  get room() {
    return this.secret;
  }
  /** Ends the connection to somebody; whether they may come back is for `blocked` to say. */
  cut(id: string) {
    this.drop(id, true);
  }
  get size() {
    return this.peers.size;
  }
  /** Feed every signalling message here; returns true when it belonged to this room. */
  handle(from: string, d: any, room?: string): boolean {
    if (this.closed || this.blocked(from)) return false;
    if (room === this.secret) {
      if (d?.t === 'hello' && typeof d.sid === 'string') this.meet(from, d.sid, true);
      else if (d?.t === 'bye' && this.peers.get(from)?.sid === d.sid) this.drop(from, true);
      return true;
    }
    if (d?.rs !== this.proof || typeof d.sid !== 'string') return false; // proves the sender knows the room secret
    if (d.t === 'hi') {
      this.meet(from, d.sid, false);
      return true;
    }
    if (d.to !== this.sid) return true;
    const p = this.meet(from, d.sid, false);
    if (p) void this.onSignal(p, d).catch(() => this.requestRestart(p));
    return true;
  }
  private meet(id: string, sid: string, reply: boolean): Peer | undefined {
    if (this.gone.get(id) === sid) return undefined;
    let p = this.peers.get(id);
    if (p && p.sid !== sid) {
      this.drop(id, false);
      p = undefined;
    }
    if (!p) {
      if (this.peers.size >= MAX_PEERS) {
        this.ev.full?.();
        return undefined;
      }
      p = this.create(id, sid);
      this.ev.join(id);
      if (reply || p.starter) this.signal.send(id, { t: 'hi', sid: this.sid, rs: this.proof });
      if (p.starter) void this.offer(p, false);
    }
    p.lastSeen = Date.now();
    return p;
  }
  private create(id: string, sid: string): Peer {
    // relay addresses from the start only when this pair needed them lately, or when the person wants nothing but their own relay
    const relay = this.relayOnly || relayNeeded(id);
    const pc = new RTCPeerConnection({
      iceServers: relay ? this.ice : direct(this.ice),
      bundlePolicy: 'max-bundle',
      iceTransportPolicy: this.relayOnly ? 'relay' : 'all',
    });
    const p: Peer = {
      relay,
      made: Date.now(),
      id,
      sid,
      pc,
      starter: this.signal.pk < id,
      stats: { state: 'connecting' },
      cands: [],
      early: [],
      lastSeen: Date.now(),
      lastRestart: Date.now(),
      restarts: 0,
      opened: false,
      gen: 0,
    };
    this.peers.set(id, p);
    if (p.starter) {
      pc.addTransceiver(this.sending ?? 'audio', { direction: 'sendrecv' });
      this.bind(p, pc.createDataChannel('ctl'));
      this.bind(p, pc.createDataChannel('bulk'));
    } else pc.ondatachannel = e => this.bind(p, e.channel);
    pc.ontrack = e => this.ev.track(id, e.streams[0] ?? new MediaStream([e.track]));
    pc.onicecandidate = e => {
      if (!e.candidate) return;
      p.cands.push(e.candidate.toJSON());
      p.sendTimer ??= setTimeout(() => {
        p.sendTimer = undefined;
        this.tell(p, { t: 'ice', c: p.cands.splice(0) });
      }, 120);
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') {
        p.downSince = undefined;
        p.restarts = 0;
        this.ev.link?.(p.id, { ms: Date.now() - p.made, relay: p.relay });
        void this.measure(p);
      } else if (s === 'disconnected' || s === 'failed') {
        p.downSince ??= Date.now();
        this.set(p, { state: p.opened ? 'reconnecting' : 'connecting' });
      }
    };
    return p;
  }
  private bind(p: Peer, c: RTCDataChannel) {
    c.binaryType = 'arraybuffer';
    if (c.label === 'ctl') {
      p.ctl = c;
      c.onopen = () => {
        p.opened = true;
        this.ev.open(p.id);
      };
      c.onmessage = e => {
        if (typeof e.data !== 'string' || e.data.length > 200_000) return;
        let m;
        try {
          m = JSON.parse(e.data);
        } catch {
          return;
        }
        p.lastSeen = Date.now();
        if (m?.t === 'bye') this.drop(p.id, true);
        else if (m?.t !== 'ping') this.ev.message(p.id, m);
      };
    } else if (c.label === 'bulk') {
      p.bulk = c;
      c.onmessage = e => {
        if (e.data instanceof ArrayBuffer && e.data.byteLength < 300_000) this.ev.bulk(p.id, e.data);
      };
    } else c.close();
  }
  private tell(p: Peer, m: any) {
    this.signal.send(p.id, { ...m, sid: this.sid, to: p.sid, rs: this.proof });
  }
  private async offer(p: Peer, restart: boolean) {
    if (restart) p.pc.restartIce();
    const o = await p.pc.createOffer();
    const sdp = tune(o.sdp!);
    await p.pc.setLocalDescription({ type: 'offer', sdp });
    // `r`: I added a relay, add yours too, so that either side's relay address can carry it (earlier versions ignore it and keep theirs)
    this.tell(p, { t: 'sdp', k: 'offer', sdp, g: ++p.gen, ...(p.relay && !this.relayOnly ? { r: 1 } : {}) });
  }
  /** The direct way did not come up: relay addresses from now on, for this pair, also next time. False when there is no relay or it is in use. */
  private escalate(p: Peer): boolean {
    if (p.relay || !hasRelay(this.ice)) return false;
    p.relay = true;
    markRelay(p.id);
    try {
      p.pc.setConfiguration({ ...p.pc.getConfiguration(), iceServers: this.ice });
    } catch {
      return false;
    }
    this.ev.link?.(p.id, { ms: Date.now() - p.made, relay: true, asked: true });
    return true;
  }
  private async onSignal(p: Peer, d: any) {
    if (d.t === 'sdp' && d.k === 'offer' && !p.starter) {
      if (d.r) this.escalate(p);
      await p.pc.setRemoteDescription({ type: 'offer', sdp: String(d.sdp) });
      const tr = p.pc.getTransceivers()[0];
      if (tr) {
        tr.direction = 'sendrecv';
        if (tr.sender.track !== this.sending) await tr.sender.replaceTrack(this.sending);
      }
      const a = await p.pc.createAnswer();
      const sdp = tune(a.sdp!);
      await p.pc.setLocalDescription({ type: 'answer', sdp });
      this.tell(p, { t: 'sdp', k: 'answer', sdp, g: d.g });
      p.iceAt = Date.now();
      await this.drain(p);
    } else if (d.t === 'sdp' && d.k === 'answer' && p.starter) {
      if (d.g !== p.gen || p.pc.signalingState !== 'have-local-offer') return;
      await p.pc.setRemoteDescription({ type: 'answer', sdp: String(d.sdp) });
      p.iceAt = Date.now();
      await this.drain(p);
    } else if (d.t === 'ice' && Array.isArray(d.c)) {
      for (const c of d.c.slice(0, 40))
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(c).catch(() => {});
        else p.early.push(c);
    } else if (d.t === 'again' && p.starter && (Date.now() - p.lastRestart > 2500 || (d.r && !p.relay))) {
      if (d.r) this.escalate(p);
      p.lastRestart = Date.now();
      await this.offer(p, !!p.pc.remoteDescription);
    }
  }
  private async drain(p: Peer) {
    for (const c of p.early.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
  }
  private requestRestart(p: Peer) {
    p.lastRestart = Date.now();
    p.restarts++;
    // never connected: the direct way does not work here, so a relay now; once connected, a short loss is tried directly once more first
    if (!p.opened || p.restarts > 1) this.escalate(p);
    if (p.starter) void this.offer(p, !!p.pc.remoteDescription).catch(() => {});
    else this.tell(p, { t: 'again', ...(p.relay && !this.relayOnly ? { r: 1 } : {}) });
  }
  private set(p: Peer, s: Partial<PeerStats>) {
    p.stats = { ...p.stats, ...s };
    this.ev.stats(p.id, p.stats);
  }
  private async tick() {
    const now = Date.now();
    for (const p of [...this.peers.values()]) {
      const st = p.pc.connectionState;
      if (st === 'connected') {
        if (p.ctl?.readyState === 'open') p.ctl.send('{"t":"ping"}');
        if (((now / 1000) | 0) % 2 === 0) void this.measure(p);
        continue;
      }
      const down = now - (p.downSince ?? p.lastRestart);
      // the direct way had its time once both sides knew each other's addresses, or has failed outright: a relay without waiting for the usual restart
      const stuck =
        !p.relay &&
        !p.opened &&
        hasRelay(this.ice) &&
        (p.pc.iceConnectionState === 'failed' || (p.iceAt !== undefined && now - p.iceAt > RELAY_AFTER_MS));
      if (stuck && now - p.lastRestart > 1500) this.requestRestart(p);
      else if (down > 3500 && now - p.lastRestart > 4500 + 2500 * Math.min(5, p.restarts)) this.requestRestart(p);
      if (!p.opened && p.restarts >= 4 && p.stats?.state !== 'failed') {
        this.never++;
        this.set(p, { state: 'failed' });
      }
      if (p.opened ? now - p.lastSeen > 75_000 : p.restarts > 12 && now - p.lastSeen > 45_000) this.drop(p.id, false);
    }
  }
  private async measure(p: Peer) {
    try {
      const r = await p.pc.getStats();
      let pair: any, inb: any, rem: any;
      const all = new Map<string, any>();
      r.forEach((v: any) => all.set(v.id, v));
      r.forEach((v: any) => {
        if (v.type === 'transport' && v.selectedCandidatePairId) pair = all.get(v.selectedCandidatePairId);
        if (v.type === 'inbound-rtp' && v.kind === 'audio') inb = v;
        if (v.type === 'remote-inbound-rtp') rem = v;
      });
      if (!pair) return;
      const l = all.get(pair.localCandidateId),
        m = all.get(pair.remoteCandidateId);
      const relayed = l?.candidateType === 'relay' || m?.candidateType === 'relay';
      const t = performance.now(),
        b = {
          up: pair.bytesSent ?? 0,
          down: pair.bytesReceived ?? 0,
          t,
          lost: inb?.packetsLost ?? 0,
          got: inb?.packetsReceived ?? 0,
        },
        o = p.bytes;
      p.bytes = b;
      const rtt = pair.currentRoundTripTime ?? rem?.roundTripTime;
      this.set(p, {
        state: relayed ? 'relayed' : 'direct',
        ctlQueued: p.ctl?.bufferedAmount ?? 0,
        bulkQueued: p.bulk?.bufferedAmount ?? 0,
        lan: !relayed && l?.candidateType === 'host' && m?.candidateType === 'host',
        rttMs: rtt === undefined ? undefined : Math.round(rtt * 1000),
        ...(o && t > o.t
          ? {
              upKbps: Math.round(((b.up - o.up) * 8) / (t - o.t)),
              downKbps: Math.round(((b.down - o.down) * 8) / (t - o.t)),
              lossPct: +((100 * Math.max(0, b.lost - o.lost)) / Math.max(1, b.lost - o.lost + b.got - o.got)).toFixed(
                1,
              ),
            }
          : {}),
      });
    } catch {
      /* closing */
    }
  }
  send(id: string, m: any): boolean {
    const c = this.peers.get(id)?.ctl;
    if (c?.readyState !== 'open') return false;
    try {
      c.send(JSON.stringify(m));
      return true;
    } catch {
      return false;
    }
  }
  sendAll(m: any) {
    const s = JSON.stringify(m);
    for (const p of this.peers.values())
      if (p.ctl?.readyState === 'open')
        try {
          p.ctl.send(s);
        } catch {
          /* closing */
        }
  }
  sendBulk(id: string, b: ArrayBuffer) {
    const c = this.peers.get(id)?.bulk;
    if (c?.readyState === 'open' && c.bufferedAmount < 2e6)
      try {
        c.send(b);
      } catch {
        /* closing */
      }
  }
  private quiet = false;
  /** While muted nothing is sent at all, not even silence. */
  silence(on: boolean) {
    if (this.quiet === on) return;
    this.quiet = on;
    this.setTrack(this.track);
  }
  private get sending() {
    return this.quiet ? null : this.track;
  }
  setTrack(t: MediaStreamTrack | null) {
    this.track = t;
    const out = this.sending;
    for (const p of this.peers.values())
      void p.pc
        .getSenders()
        .find(s => s.track?.kind === 'audio' || !s.track)
        ?.replaceTrack(out)
        .catch(() => {});
  }
  stats(id: string) {
    return this.peers.get(id)?.stats;
  }
  private drop(id: string, forGood: boolean) {
    const p = this.peers.get(id);
    if (!p) return;
    if (!forGood && p.opened) this.lost++;
    if (forGood) this.gone.set(id, p.sid);
    this.peers.delete(id);
    clearTimeout(p.sendTimer);
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    this.ev.leave(id);
  }
  /** links that broke and did not come back, and links that never came up: for the call's report (app.ts reportCall) */
  lost = 0;
  never = 0;
  /** Test hook: simulate a network change on every link. */
  _breakLinks() {
    for (const p of this.peers.values()) p.pc.setConfiguration({ ...p.pc.getConfiguration() });
    for (const p of this.peers.values()) this.requestRestart(p);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.sendAll({ t: 'bye' });
    this.signal.broadcast(this.secret, { t: 'bye', sid: this.sid });
    for (const t of this.timers) {
      clearTimeout(t);
      clearInterval(t);
    }
    this.signal.exit(this.secret);
    const quiet = () => {};
    this.ev = { join: quiet, leave: quiet, track: quiet, open: quiet, message: quiet, bulk: quiet, stats: quiet };
    /* the next call must not see this one's clean-up */ setTimeout(() => {
      for (const id of this.ids()) this.drop(id, true);
    }, 150);
  }
}
