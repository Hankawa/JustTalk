// Showing a screen, a window or an application to the people in a call.
//
// * Nothing is captured for nobody and nothing is sent to somebody who does not watch: a viewer asks, and only then a picture is made for them, no larger
//   than the place where they look at it.
// * Pictures travel on connections of their own, directly from person to person. The connections for the voices know nothing of them, so a lost or crowded
//   picture never takes a conversation with it, and versions without this feature just ignore the messages.
// * Since 0.4.7 that connection is made as soon as somebody shows something, with the picture switched off: a click on "watch" then only switches it on,
//   instead of waiting for a new connection across the network (docs/research/17-shared-real.md). Versions before ignore the early request.
// * A connection that does not come up within seconds is made again, as the voices' connections are (mesh.ts), instead of waiting half a minute
//   for the browser to give up. Every attempt has a number, so that answers and addresses of an earlier one cannot spoil the next. The picture is
//   handed over only once the connection is up: until then the viewer sees that it is connecting, not a black picture (0.4.8, research 18).
import { token } from './crypto.ts';

export type ScreenKind = 'screen' | 'window' | 'tab';
/** `motion`: games and films, pictures may lose detail but not flow. `detail`: text, the other way round. */
import { serversFor } from './ice.ts';
export type ScreenMode = 'motion' | 'detail';
export interface Shown {
  id: string;
  kind: ScreenKind;
  audio: boolean;
  w: number;
  h: number;
}
export interface MyShow extends Shown {
  stream: MediaStream;
  feed?: Scalable;
  mode: ScreenMode;
  /** what the owner sees as its name; stays here, titles of windows tell a lot */ title: string;
}
export interface WatchStats {
  w: number;
  h: number;
  fps: number;
  kbps: number;
  codec?: string;
  /** who encodes or decodes, as the browser calls it */ by?: string;
  /** done by a special part of the graphics card */ hw?: boolean;
  lost?: number;
  limited?: string;
  ms?: number;
}
export interface ScreensIo {
  send(to: string, m: unknown): void;
  ice(): RTCIceServer[];
  relayOnly(): boolean;
  /** what others show, what I watch, or who watches me has changed */ changed(): void;
  /** a line for this computer's own log, to explain a real call afterwards; never pictures or titles */ log?(
    line: string,
  ): void;
  /** a short name for a person, for that log */ name?(id: string): string;
  /** a picture arrived or is gone */ stream(from: string, s: MediaStream | undefined): void;
  /** numbers for this computer's diagnostics, every few seconds while pictures go or come: rates, sizes, how the line goes; never pictures or
   *  titles */ diag?(e: Record<string, unknown>): void;
}
/** Where the pictures come from when they can be made in any size; see renderer/feed.ts. */
interface Scalable {
  readonly w: number;
  readonly h: number;
  want(w: number, h: number, fps: number): void;
  close(): void;
}
interface Out {
  pc: RTCPeerConnection;
  video: RTCRtpSender;
  audio?: RTCRtpSender;
  w: number;
  h: number;
  on: boolean;
  /** made ahead and never watched yet: not even the sound goes */ pre: boolean;
  /** which attempt: the viewer's answers and addresses carry it */ n: number;
  /** when the offer went out, and when the line was lost */ at: number;
  down?: number;
  tries: number;
  timer?: ReturnType<typeof setTimeout>;
  /** the line goes through a public relay: it is shared and limited, so the picture is kept small there */ relayed?: boolean;
}
interface In {
  id: string;
  pc?: RTCPeerConnection;
  stream?: MediaStream;
  w: number;
  h: number;
  on: boolean;
  /** connected ahead, before anybody clicked: no pictures until they do */ pre?: boolean;
  tries: number;
  timer?: ReturnType<typeof setTimeout>;
  /** the sharer's attempt this connection belongs to (0.4.8; earlier sharers send none) */ n?: number;
  /** the connection is up: only then the picture is handed over */ up?: boolean;
  /** when "watch" was clicked, and whether the first picture was seen since */ clicked?: number;
  seen?: boolean;
}
/** What one viewer gets at most, and all of them together, on a direct line. The connection itself goes below this when the line is narrower: these
 *  only stop it from taking more than the picture is worth. 7 Mbit/s blurred games in motion (2026-12-21); about 16 is what 1080p at 60 frames
 *  needs with H.264 from the graphics card. Voices have their own connections, and pictures go at low priority. */
export const RATE = { motion: 16e6, detail: 6e6 },
  TOTAL = 40e6;
/** Through a public relay, which everybody shares: enough to follow a game, not more. */
export const RELAYED = { motion: 2.5e6, detail: 1.5e6 },
  RELAYED_FPS = 30;
export const FPS = { motion: 60, detail: 30 };
/** How often the numbers of each picture line go to the diagnostics. */
const DIAG_MS = 10_000;
/** How long a new connection may take before it is made again. Across the world with STUN it takes one to three seconds; the browser itself gives up only
 *  after about thirty. The viewer reminds the sharer that it still waits this often. */
const CONNECT_MS = 6000,
  ASK_MS = 4000,
  LOST_MS = 5000;
/** Cards that encode on their own silicon all know H.264; other formats are picture quality for processor or game time. */
const CODECS = ['video/H264', 'video/AV1', 'video/VP9', 'video/VP8'];

/** Chromium begins every picture connection at 300 kbit/s and needs ten seconds to find out that there is room for more. Other browsers ignore this. */
const quick = (sdp: string) =>
  sdp.replace(/(m=video[\s\S]*)/, v => {
    const tell = ';x-google-start-bitrate=2500;x-google-min-bitrate=200';
    const named = new Set([...v.matchAll(/a=fmtp:(\d+) /g)].map(x => x[1]));
    return v
      .replace(/(a=fmtp:\d+ (?!apt=)[^\r\n]*)/g, '$1' + tell)
      .replace(/(a=rtpmap:(\d+) (?:H264|AV1|VP9|VP8)\/90000\r?\n)/g, (l, _a, pt) =>
        named.has(pt) ? l : `${l}a=fmtp:${pt} ${tell.slice(1)}\r\n`,
      );
  });

/** Whether a connection's chosen way goes through a relay on either end. */
async function relayed(pc: RTCPeerConnection): Promise<boolean> {
  try {
    const all = new Map<string, any>();
    (await pc.getStats()).forEach((v: any) => all.set(v.id, v));
    const t = [...all.values()].find(v => v.type === 'transport'),
      p = all.get(t?.selectedCandidatePairId);
    return !!p && [p.localCandidateId, p.remoteCandidateId].some(c => all.get(c)?.candidateType === 'relay');
  } catch {
    return false;
  }
}
/** Time there and back on the chosen way, ms. */
async function rtt(pc: RTCPeerConnection): Promise<number | undefined> {
  try {
    const all = new Map<string, any>();
    (await pc.getStats()).forEach((v: any) => all.set(v.id, v));
    const t = [...all.values()].find(v => v.type === 'transport'),
      r = all.get(t?.selectedCandidatePairId)?.currentRoundTripTime;
    return r === undefined ? undefined : Math.round(r * 1000);
  } catch {
    return undefined;
  }
}
export class Screens {
  mine?: MyShow;
  /** person -> what they show */ readonly shown = new Map<string, Shown>();
  private io: ScreensIo;
  private out = new Map<string, Out>();
  private in = new Map<string, In>();
  private last = new Map<RTCPeerConnection, { t: number; bytes: number; frames: number }>();
  codecs = CODECS;
  constructor(io: ScreensIo) {
    this.io = io;
  }
  // ---- showing ---------------------------------------------------------------------------------------------------------------------
  start(s: Omit<MyShow, 'id'>, to: string[]) {
    const viewers = [...this.out].filter(([, o]) => o.on).map(([id, o]) => [id, o.w, o.h] as const);
    this.drop();
    this.mine = { ...s, id: token(8) };
    this.supply();
    for (const id of to) this.tell(id);
    // people who were watching go on watching when I switch to something else
    for (const [id, w, h] of viewers) void this.serve(id, w, h);
    this.io.changed();
  }
  stop(to: string[]) {
    if (!this.mine) return;
    this.drop();
    this.mine = undefined;
    this.local = undefined;
    for (const id of to) this.io.send(id, { t: 'shr', id: null });
    this.io.changed();
  }
  private drop() {
    for (const id of [...this.out.keys()]) this.cut(id);
    this.mine?.feed?.close();
    for (const t of this.mine?.stream.getTracks() ?? []) {
      t.onended = null;
      t.stop();
    }
  }
  private cut(id: string) {
    const o = this.out.get(id);
    this.out.delete(id);
    if (o) {
      clearTimeout(o.timer);
      o.pc.onconnectionstatechange = null;
      this.last.delete(o.pc);
      o.pc.close();
      this.supply();
    }
  }
  /** Pictures are made as large as the largest viewer needs them, and not at all for nobody. Steps, so that moving a border is not a new size each time. */
  private box = { w: 0, h: 0 };
  /** My own look at what I show (ui/screens.tsx). It never makes pictures larger than the viewers get, so it shows what they see. */
  private local?: { w: number; h: number };
  private supply() {
    const m = this.mine;
    if (!m?.feed) return;
    const on = [...this.out.values()].filter(o => o.on),
      by = on.length ? on : this.local ? [this.local] : [],
      up = (k: 'w' | 'h', step: number) => Math.ceil(Math.max(0, ...by.map(o => o[k])) / step) * step,
      b = { w: Math.min(up('w', 160), 1920), h: Math.min(up('h', 90), 1080) };
    if (m.mode === 'detail' && by.length)
      Object.assign(b, { w: Math.min(b.w * 1.25, 2560), h: Math.min(b.h * 1.25, 1440) }); // text stays readable
    this.box = b;
    // only for my own look: half as many pictures, nothing is encoded
    m.feed.want(by.length ? b.w : 0, by.length ? b.h : 0, on.length ? FPS[m.mode] : by.length ? FPS[m.mode] / 2 : 0);
  }
  /** I look at what I show, in a place of `w`×`h` pixels; nothing when I stopped looking. */
  peek(w = 0, h = 0) {
    const was = this.local,
      now = w > 0 && h > 0 ? { w, h } : undefined;
    if (!was && !now) return;
    if (was && now && Math.abs(w - was.w) < was.w * 0.12 && Math.abs(h - was.h) < was.h * 0.12) return;
    this.local = now;
    this.supply();
  }
  tell(id: string) {
    const m = this.mine;
    if (m) this.io.send(id, { t: 'shr', id: m.id, kind: m.kind, audio: m.audio ? 1 : 0, w: m.w, h: m.h });
  }
  viewers(): string[] {
    return [...this.out].filter(([, o]) => o.on).map(([id]) => id);
  }
  setMode(mode: ScreenMode) {
    if (!this.mine) return;
    this.mine = { ...this.mine, mode };
    const v = this.mine.stream.getVideoTracks()[0];
    if (v) {
      v.contentHint = mode === 'motion' ? 'motion' : 'detail';
      void v.applyConstraints({ frameRate: { max: FPS[mode] } }).catch(() => {});
    }
    this.tune();
    this.io.changed();
  }
  private n = 0;
  private async serve(id: string, w: number, h: number, on = true, tries = 0) {
    const m = this.mine;
    if (!m) return;
    this.cut(id);
    // direct first, like the voices; a relay once a direct attempt failed, or when the voices to this person needed one (net/ice.ts)
    const relay = tries > 0,
      pc = new RTCPeerConnection({
        iceServers: serversFor(id, this.io.ice(), relay),
        bundlePolicy: 'max-bundle',
        iceTransportPolicy: this.io.relayOnly() ? 'relay' : 'all',
      }),
      track = m.stream.getVideoTracks()[0],
      video = pc.addTransceiver(track, {
        direction: 'sendonly',
        streams: [m.stream],
        sendEncodings: [{ ...this.encoding(w, h, id), active: on }],
      }),
      o: Out = { pc, video: video.sender, w, h, on, pre: !on, n: ++this.n, at: Date.now(), tries };
    const caps = RTCRtpSender.getCapabilities?.('video')?.codecs;
    if (caps) {
      const rank = (c: { mimeType: string }) => {
        const i = this.codecs.findIndex(x => x.toLowerCase() === c.mimeType.toLowerCase());
        return i < 0 ? 99 : i;
      };
      video.setCodecPreferences?.([...caps].sort((a, b) => rank(a) - rank(b)));
    }
    const a = m.stream.getAudioTracks()[0];
    if (a)
      o.audio = pc.addTransceiver(a, {
        direction: 'sendonly',
        streams: [m.stream],
        sendEncodings: [{ active: on }],
      }).sender;
    this.out.set(id, o);
    this.wire(pc, id, m.id, o.n);
    pc.onconnectionstatechange = () => {
      if (this.out.get(id) !== o) return;
      const st = pc.connectionState;
      this.say(`screen out ${this.who(id)} #${o.n}${o.pre ? ' ahead' : ''} ${st} after ${Date.now() - o.at} ms`);
      if (st === 'connected') {
        clearTimeout(o.timer);
        o.down = undefined;
        o.tries = 0;
        void this.route(pc).then(r => r && this.say(`screen out ${this.who(id)} #${o.n} via ${r}`));
        void relayed(pc).then(r => {
          if (this.out.get(id) !== o || o.relayed === r) return;
          o.relayed = r;
          this.tune();
        });
      } else if (st === 'failed') this.again(id, o, 'failed');
      else if (st === 'disconnected') {
        o.down = Date.now();
        clearTimeout(o.timer);
        o.timer = setTimeout(() => this.again(id, o, 'lost'), LOST_MS);
      }
      this.io.changed();
    };
    o.timer = setTimeout(() => this.again(id, o, 'slow'), CONNECT_MS + 1500 * Math.min(tries, 6));
    this.say(`screen out ${this.who(id)} #${o.n} offer${on ? '' : ' ahead'}${tries ? ` try ${tries + 1}` : ''}`);
    this.tune(); // one more shares the line
    const offer = await pc.createOffer();
    // stereo, and enough for music; the voice connections have their own settings
    const sdp = offer.sdp!.replace(
      /(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g,
      '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000',
    );
    await pc.setLocalDescription({ type: 'offer', sdp });
    if (this.out.get(id) !== o) return; // asked again meanwhile
    // `r`: relay addresses are in this attempt; the viewer adds its own too (earlier versions ignore it)
    this.io.send(id, { t: 'ssdp', id: m.id, k: 'offer', sdp, n: o.n, ...(relay ? { r: 1 } : {}) });
    this.diagnose();
    this.io.changed();
  }
  /** The connection did not come up, or was lost: a new one, for as long as the viewer wants it. One made ahead is tried twice, then waits for a click. */
  private async again(id: string, o: Out, why: string) {
    if (this.out.get(id) !== o || o.pc.connectionState === 'connected') return;
    clearTimeout(o.timer);
    this.say(`screen out ${this.who(id)} #${o.n} ${why}: ${await this.route(o.pc, true)}`);
    if (this.out.get(id) !== o || (o.pc.connectionState as string) === 'connected') return;
    if (o.pre && o.tries >= 1) return this.cut(id);
    void this.serve(id, o.w, o.h, o.on, o.tries + 1).catch(() => this.cut(id));
  }
  /** Is it worth keeping, or should a new one be made when the viewer asks? */
  private fresh(o: Out) {
    const st = o.pc.connectionState,
      now = Date.now();
    return (
      st === 'connected' ||
      ((st === 'new' || st === 'connecting') && now - o.at < CONNECT_MS + 1500 * Math.min(o.tries, 6)) ||
      (st === 'disconnected' && now - (o.down ?? now) < LOST_MS)
    );
  }
  private encoding(w: number, h: number, id?: string): RTCRtpEncodingParameters {
    const m = this.mine!,
      n = Math.max(1, this.viewers().length),
      // whole steps of a quarter, so that dragging a window does not restart the encoder all the time
      small = (a: number, b: number) => Math.max(1, Math.min(a / Math.max(160, w), b / Math.max(90, h))),
      whole = Math.min(m.w / 1280, m.h / 720) < 1 ? 1 : Math.min(1920 / m.w, 1080 / m.h, 1), // what counts as full size
      fit = m.feed ? Math.floor(small(this.box.w, this.box.h) * 4) / 4 : Math.floor(small(m.w, m.h) * 4) / 4,
      rate = Math.min(RATE[m.mode], TOTAL / n) / Math.max(1, small(m.w, m.h) * whole) ** 1.5,
      o = this.out.get(id ?? ''),
      relay = !!o?.relayed;
    return {
      maxBitrate: Math.round(Math.max(300e3, relay ? Math.min(rate, RELAYED[m.mode]) : rate)),
      maxFramerate: relay ? Math.min(FPS[m.mode], RELAYED_FPS) : FPS[m.mode],
      scaleResolutionDownBy: fit,
      priority: 'low',
      networkPriority: 'low', // voices first
      active: true,
    };
  }
  private tune() {
    this.supply();
    for (const [id, o] of this.out) {
      const p = o.video.getParameters();
      if (!p.encodings?.length) continue;
      Object.assign(p.encodings[0], this.encoding(o.w, o.h, id), { active: o.on });
      p.degradationPreference = this.mine?.mode === 'detail' ? 'maintain-resolution' : 'maintain-framerate';
      void o.video.setParameters(p).catch(() => {});
      const q = o.audio?.getParameters();
      if (q?.encodings?.length && q.encodings[0].active !== !o.pre) {
        q.encodings[0].active = !o.pre;
        void o.audio!.setParameters(q).catch(() => {});
      }
    }
  }

  // ---- watching --------------------------------------------------------------------------------------------------------------------
  watching(id: string) {
    const x = this.in.get(id);
    return !!x && !x.pre;
  }
  streamOf(id: string) {
    const x = this.in.get(id);
    return x?.pre || !x?.up ? undefined : x.stream;
  }
  /** For the interface while it waits: since when, and how many times it asked. */
  waiting(id: string) {
    const x = this.in.get(id);
    return x && !x.pre && !x.up ? { since: x.clicked ?? Date.now(), tries: x.tries } : undefined;
  }
  /** The first picture was shown: written down with how long it took. */
  seen(id: string) {
    const x = this.in.get(id);
    if (!x || x.seen || !x.clicked) return;
    x.seen = true;
    this.say(`screen in ${this.who(id)} first picture ${Date.now() - x.clicked} ms after the click`);
  }
  /** `w`, `h`: pixels of the place where it will be seen */
  watch(id: string, w = 1280, h = 720) {
    const s = this.shown.get(id);
    if (!s) return;
    const x = this.in.get(id),
      clicked = Date.now();
    if (!x) this.in.set(id, { id: s.id, w, h, on: true, tries: 0, clicked });
    else if (x.pre) {
      Object.assign(x, { pre: false, on: true, w, h, tries: 0, clicked, seen: false });
      if (x.up && x.stream) this.io.stream(id, x.stream);
    }
    this.say(`screen in ${this.who(id)} watch${x?.pre ? (x.up ? ' (connected ahead)' : ' (connecting ahead)') : ''}`);
    this.ask(id);
    this.io.changed();
  }
  /** Connects to what somebody just started to show, without pictures, so that watching it starts at once. */
  private ready(id: string) {
    const s = this.shown.get(id),
      x = this.in.get(id);
    if (!s || (x && !x.pre)) return;
    if (x) this.end(x);
    this.in.set(id, { id: s.id, w: 1280, h: 720, on: false, pre: true, tries: 0 });
    this.ask(id);
  }
  private ask(id: string) {
    const x = this.in.get(id);
    if (!x) return;
    this.io.send(id, {
      t: 'swant',
      id: x.id,
      w: Math.round(x.w),
      h: Math.round(x.h),
      on: x.on ? 1 : 0,
      ...(x.pre ? { pre: 1 } : {}),
    });
    clearTimeout(x.timer);
    // while somebody waits for the picture, the sharer is reminded until it comes; ahead of a click twice at most
    if (!x.up && (!x.pre || x.tries < 2))
      x.timer = setTimeout(
        () => {
          x.tries++;
          this.ask(id);
        },
        x.pre ? 6000 : ASK_MS,
      );
  }
  /** The place became larger or smaller, or nobody looks at the moment. */
  size(id: string, w: number, h: number, on = true) {
    const x = this.in.get(id);
    if (!x || (x.on === on && Math.abs(w - x.w) < x.w * 0.12 && Math.abs(h - x.h) < x.h * 0.12)) return;
    Object.assign(x, { w, h, on });
    this.ask(id);
  }
  leave(id: string) {
    const x = this.in.get(id);
    if (!x) return;
    clearTimeout(x.timer);
    this.in.delete(id);
    this.io.send(id, { t: 'swant', id: x.id, off: 1 });
    this.end(x);
    this.io.stream(id, undefined);
    this.ready(id); // so that watching again is as quick as the first time
    this.io.changed();
  }
  private end(x: In) {
    x.up = false;
    if (!x.pc) return;
    this.last.delete(x.pc);
    x.pc.onconnectionstatechange = null;
    x.pc.close();
    x.pc = undefined;
    x.stream = undefined;
  }

  // ---- both ------------------------------------------------------------------------------------------------------------------------
  private wire(pc: RTCPeerConnection, to: string, id: string, n?: number) {
    let c: RTCIceCandidateInit[] = [],
      timer: ReturnType<typeof setTimeout> | undefined;
    pc.onicecandidate = e => {
      if (!e.candidate) return;
      c.push(e.candidate.toJSON());
      timer ??= setTimeout(() => {
        timer = undefined;
        this.io.send(to, { t: 'sice', id, c, ...(n === undefined ? {} : { n }) });
        c = [];
      }, 60);
    };
  }
  private early = new Map<string, RTCIceCandidateInit[]>();
  /** Messages from the connection to one person; returns true when it was about pictures. */
  handle(from: string, m: any): boolean {
    if (typeof m?.t !== 'string' || !['shr', 'swant', 'ssdp', 'sice'].includes(m.t)) return false;
    const num = (v: unknown, lo: number, hi: number, d: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
    if (m.t === 'shr') {
      const had = this.shown.get(from);
      if (typeof m.id !== 'string') {
        this.shown.delete(from);
        const x = this.in.get(from);
        if (x) {
          clearTimeout(x.timer);
          this.in.delete(from);
          this.end(x);
          this.io.stream(from, undefined);
        }
      } else {
        this.shown.set(from, {
          id: m.id.slice(0, 12),
          kind: ['screen', 'window', 'tab'].includes(m.kind) ? m.kind : 'screen',
          audio: !!m.audio,
          w: num(m.w, 16, 16384, 1920),
          h: num(m.h, 16, 16384, 1080),
        });
        // they switched to something else: stay with them
        const x = this.in.get(from);
        if (x && had?.id !== m.id) x.id = m.id.slice(0, 12);
        if (had?.id !== m.id) this.ready(from);
      }
      this.io.changed();
      return true;
    }
    if (m.t === 'swant') {
      const o = this.out.get(from);
      if (m.id !== this.mine?.id) return true;
      if (m.off) {
        this.cut(from);
        this.tune();
        this.io.changed();
        return true;
      }
      const w = num(m.w, 16, 8192, 1280),
        h = num(m.h, 16, 8192, 720),
        on = !!m.on;
      // a click on "watch" while the connection made ahead is still not up after a few seconds: a new one at once, not after the rest of the wait
      const stuck = !!o && on && o.pre && o.pc.connectionState !== 'connected' && Date.now() - o.at > 3000;
      if (o && this.fresh(o) && !stuck) {
        const was = o.on;
        Object.assign(o, { w, h, on, pre: o.pre && !on });
        this.tune();
        if (was !== on) this.io.changed();
      } else if (on || m.pre) void this.serve(from, w, h, on).catch(() => this.cut(from));
      return true;
    }
    if (m.t === 'ssdp') {
      if (m.k === 'answer') {
        const o = this.out.get(from);
        if (
          o &&
          m.id === this.mine?.id &&
          o.pc.signalingState === 'have-local-offer' &&
          (m.n === undefined || m.n === o.n)
        )
          void o.pc
            .setRemoteDescription({ type: 'answer', sdp: quick(String(m.sdp)) })
            .then(() => (this.flush(o.pc, from + m.id + o.n), this.flush(o.pc, from + m.id)))
            .catch(e => {
              this.say(`screen out ${this.who(from)} #${o.n} answer refused: ${String(e?.message ?? e).slice(0, 120)}`);
              this.again(from, o, 'refused');
            });
      } else
        void this.answer(from, m).catch(e =>
          this.say(`screen in ${this.who(from)} offer refused: ${String(e?.message ?? e).slice(0, 120)}`),
        );
      return true;
    }
    // addresses of an earlier attempt are dropped; versions before 0.4.8 number none
    const n = typeof m.n === 'number' ? m.n : undefined,
      o = m.id === this.mine?.id ? this.out.get(from) : undefined,
      x = m.id === this.mine?.id ? undefined : this.in.get(from),
      mine = o ? o.n : x?.n,
      pc = n !== undefined && mine !== undefined && n !== mine ? undefined : (o?.pc ?? x?.pc);
    if (n !== undefined && mine !== undefined && n < mine) return true;
    for (const c of Array.isArray(m.c) ? m.c.slice(0, 40) : [])
      if (pc?.remoteDescription) void pc.addIceCandidate(c).catch(() => {});
      else {
        const k = from + m.id + (n ?? ''),
          l = this.early.get(k) ?? [];
        if (l.length < 60) this.early.set(k, [...l, c]);
        if (this.early.size > 30) this.early.delete(this.early.keys().next().value!);
      }
    return true;
  }
  private flush(pc: RTCPeerConnection, k: string) {
    for (const c of this.early.get(k) ?? []) void pc.addIceCandidate(c).catch(() => {});
    this.early.delete(k);
  }
  private async answer(from: string, m: any) {
    const x = this.in.get(from);
    if (!x || x.id !== m.id) return; // nobody asked for it
    const n = typeof m.n === 'number' ? m.n : undefined;
    if (n !== undefined && x.n !== undefined && n < x.n) return; // an earlier attempt, overtaken
    this.end(x);
    x.n = n;
    const t0 = Date.now(),
      pc = (x.pc = new RTCPeerConnection({
        iceServers: serversFor(from, this.io.ice(), !!m.r),
        bundlePolicy: 'max-bundle',
        iceTransportPolicy: this.io.relayOnly() ? 'relay' : 'all',
      }));
    this.wire(pc, from, m.id, n);
    pc.ontrack = e => {
      x.stream = e.streams[0] ?? new MediaStream([e.track]);
      this.handOver(from, x);
    };
    let lost: ReturnType<typeof setTimeout> | undefined;
    pc.onconnectionstatechange = () => {
      if (x.pc !== pc) return;
      const st = pc.connectionState;
      this.say(`screen in ${this.who(from)} #${n ?? '-'}${x.pre ? ' ahead' : ''} ${st} after ${Date.now() - t0} ms`);
      clearTimeout(lost);
      if (st === 'connected') {
        x.up = true;
        x.tries = 0;
        clearTimeout(x.timer);
        this.handOver(from, x);
        void this.route(pc).then(r => r && this.say(`screen in ${this.who(from)} #${n ?? '-'} via ${r}`));
        return;
      }
      if (st === 'disconnected') lost = setTimeout(() => x.pc === pc && this.retry(from, x), LOST_MS);
      if (st === 'failed') this.retry(from, x);
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: String(m.sdp) });
    this.flush(pc, from + m.id + (n ?? ''));
    const a = await pc.createAnswer(),
      sdp = a.sdp!.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, '$1;stereo=1');
    await pc.setLocalDescription({ type: 'answer', sdp });
    this.io.send(from, { t: 'ssdp', id: m.id, k: 'answer', sdp, ...(n === undefined ? {} : { n }) });
    this.diagnose();
  }
  /** Every few seconds while pictures go or come: what really goes over each line, for the diagnostics (when it blurs: the line, the limit or the
   *  encoder). Stops by itself when nothing is left. */
  private diagTimer?: ReturnType<typeof setInterval>;
  private diagnose() {
    if (this.diagTimer || !this.io.diag) return;
    this.diagTimer = setInterval(() => void this.report(), DIAG_MS);
  }
  private async report() {
    if (!this.out.size && !this.in.size) {
      clearInterval(this.diagTimer);
      this.diagTimer = undefined;
      return;
    }
    const who = (id: string) => id.slice(0, 8);
    for (const [id, o] of this.out) {
      if (!o.on || o.pc.connectionState !== 'connected') continue;
      const s = (await this.stats(id)).out,
        enc = o.video.getParameters().encodings?.[0];
      if (s)
        this.io.diag?.({
          ev: 'share',
          to: who(id),
          mode: this.mine?.mode,
          ...s,
          relay: !!o.relayed,
          capKbps: enc?.maxBitrate ? Math.round(enc.maxBitrate / 1000) : undefined,
          viewers: this.viewers().length,
          rtt: await rtt(o.pc),
        });
    }
    for (const [id, x] of this.in) {
      if (!x.pc || !x.up || x.pre) continue;
      const s = (await this.stats(id)).in;
      if (s) this.io.diag?.({ ev: 'watch', from: who(id), ...s, relay: await relayed(x.pc), rtt: await rtt(x.pc) });
    }
  }
  /** The picture goes to the interface when there is one and the line is up. */
  private handOver(from: string, x: In) {
    if (!x.up || !x.stream || x.pre || this.in.get(from) !== x) return;
    this.io.stream(from, x.stream);
    this.io.changed();
  }
  private retry(from: string, x: In) {
    const was = x.up;
    this.end(x);
    if (was && !x.pre) this.io.stream(from, undefined);
    x.tries = 0;
    this.ask(from);
    this.io.changed();
  }
  /** How a connection goes: the kinds of addresses on both ends and the time there and back; when it failed, what was tried. */
  private async route(pc: RTCPeerConnection, failed = false): Promise<string> {
    try {
      const all = new Map<string, any>();
      (await pc.getStats()).forEach((v: any) => all.set(v.id, v));
      const kinds = (t: string) =>
          [...new Set([...all.values()].filter(v => v.type === t).map(v => `${v.candidateType}/${v.protocol}`))].join(
            ',',
          ) || 'none',
        t = [...all.values()].find(v => v.type === 'transport'),
        p =
          all.get(t?.selectedCandidatePairId) ??
          [...all.values()].find(v => v.type === 'candidate-pair' && v.nominated && v.state === 'succeeded');
      if (failed || !p)
        return `own ${kinds('local-candidate')}; theirs ${kinds('remote-candidate')}; checks ${
          [...all.values()].filter(v => v.type === 'candidate-pair').length
        }, ice ${pc.iceConnectionState}, gathering ${pc.iceGatheringState}`;
      const l = all.get(p.localCandidateId),
        r = all.get(p.remoteCandidateId);
      return `${l?.candidateType}/${l?.protocol} > ${r?.candidateType}/${r?.protocol}, ${Math.round((p.currentRoundTripTime ?? 0) * 1000)} ms there and back`;
    } catch {
      return 'closed';
    }
  }
  private say(line: string) {
    this.io.log?.(line);
  }
  private who(id: string) {
    return (this.io.name?.(id) || id.slice(0, 6)).slice(0, 24);
  }
  /** Somebody left the call. */
  gone(id: string) {
    this.cut(id);
    this.shown.delete(id);
    const x = this.in.get(id);
    if (x) {
      clearTimeout(x.timer);
      this.in.delete(id);
      this.end(x);
      this.io.stream(id, undefined);
    }
    this.io.changed();
  }
  close(to: string[] = []) {
    this.stop(to);
    for (const id of [...this.in.keys()]) this.gone(id);
    this.shown.clear();
    clearInterval(this.diagTimer);
    this.diagTimer = undefined;
  }
  /** What really goes over the line, for the interface and for measurements. */
  async stats(id: string): Promise<{ out?: WatchStats; in?: WatchStats }> {
    const read = async (pc: RTCPeerConnection | undefined, type: 'outbound-rtp' | 'inbound-rtp') => {
      if (!pc) return undefined;
      const all = new Map<string, any>();
      (await pc.getStats()).forEach((v: any) => all.set(v.id, v));
      const v = [...all.values()].find(x => x.type === type && x.kind === 'video');
      if (!v) return undefined;
      const bytes = v.bytesSent ?? v.bytesReceived ?? 0,
        frames = v.framesEncoded ?? v.framesDecoded ?? 0,
        was = this.last.get(pc),
        t = v.timestamp,
        sec = was ? (t - was.t) / 1000 : 0;
      this.last.set(pc, { t, bytes, frames });
      return {
        w: v.frameWidth ?? 0,
        h: v.frameHeight ?? 0,
        fps: was && sec > 0 ? Math.round((frames - was.frames) / sec) : Math.round(v.framesPerSecond ?? 0),
        kbps: was && sec > 0 ? Math.round(((bytes - was.bytes) * 8) / sec / 1000) : 0,
        codec: all.get(v.codecId)?.mimeType?.slice(6),
        by: v.encoderImplementation ?? v.decoderImplementation,
        hw: v.powerEfficientEncoder ?? v.powerEfficientDecoder,
        lost: v.packetsLost,
        limited: v.qualityLimitationReason,
        ms:
          type === 'outbound-rtp'
            ? +((1000 * (v.totalEncodeTime ?? 0)) / Math.max(1, v.framesEncoded ?? 0)).toFixed(1)
            : +((1000 * (v.jitterBufferDelay ?? 0)) / Math.max(1, v.jitterBufferEmittedCount ?? 0)).toFixed(0),
      };
    };
    return {
      out: await read(this.out.get(id)?.pc, 'outbound-rtp'),
      in: await read(this.in.get(id)?.pc, 'inbound-rtp'),
    };
  }
}
