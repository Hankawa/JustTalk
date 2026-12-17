// Showing a screen, a window or an application to the people in a call.
//
// * Nothing is captured for nobody and nothing is sent to somebody who does not watch: a viewer asks, and only then a picture is made for them, no larger
//   than the place where they look at it.
// * Pictures travel on connections of their own, directly from person to person. The connections for the voices know nothing of them, so a lost or crowded
//   picture never takes a conversation with it, and versions without this feature just ignore the messages.
// * Since 0.4.7 that connection is made as soon as somebody shows something, with the picture switched off: a click on "watch" then only switches it on,
//   instead of waiting for a new connection across the network (docs/research/17-shared-real.md). Versions before ignore the early request.
import { token } from './crypto.ts';

export type ScreenKind = 'screen' | 'window' | 'tab';
/** `motion`: games and films, pictures may lose detail but not flow. `detail`: text, the other way round. */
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
  /** a picture arrived or is gone */ stream(from: string, s: MediaStream | undefined): void;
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
}
/** What one viewer gets at most, and all of them together. The connection itself goes below this when the line is narrower. */
const RATE = { motion: 7e6, detail: 3.5e6 },
  TOTAL = 16e6;
export const FPS = { motion: 60, detail: 15 };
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
    for (const id of to) this.tell(id);
    // people who were watching go on watching when I switch to something else
    for (const [id, w, h] of viewers) void this.serve(id, w, h);
    this.io.changed();
  }
  stop(to: string[]) {
    if (!this.mine) return;
    this.drop();
    this.mine = undefined;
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
      this.last.delete(o.pc);
      o.pc.close();
      this.supply();
    }
  }
  /** Pictures are made as large as the largest viewer needs them, and not at all for nobody. Steps, so that moving a border is not a new size each time. */
  private box = { w: 0, h: 0 };
  private supply() {
    const m = this.mine;
    if (!m?.feed) return;
    const on = [...this.out.values()].filter(o => o.on),
      up = (k: 'w' | 'h', step: number) => Math.ceil(Math.max(0, ...on.map(o => o[k])) / step) * step,
      b = { w: Math.min(up('w', 160), 1920), h: Math.min(up('h', 90), 1080) };
    if (m.mode === 'detail' && on.length)
      Object.assign(b, { w: Math.min(b.w * 1.25, 2560), h: Math.min(b.h * 1.25, 1440) }); // text stays readable
    this.box = b;
    m.feed.want(on.length ? b.w : 0, on.length ? b.h : 0, on.length ? FPS[m.mode] : 0);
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
  private async serve(id: string, w: number, h: number, on = true) {
    const m = this.mine;
    if (!m) return;
    this.cut(id);
    const pc = new RTCPeerConnection({
        iceServers: this.io.ice(),
        bundlePolicy: 'max-bundle',
        iceTransportPolicy: this.io.relayOnly() ? 'relay' : 'all',
      }),
      track = m.stream.getVideoTracks()[0],
      video = pc.addTransceiver(track, {
        direction: 'sendonly',
        streams: [m.stream],
        sendEncodings: [{ ...this.encoding(w, h), active: on }],
      }),
      o: Out = { pc, video: video.sender, w, h, on, pre: !on };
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
    this.wire(pc, id, m.id);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && this.out.get(id) === o) this.cut(id); // the viewer asks again
      this.io.changed();
    };
    this.tune(); // one more shares the line
    const offer = await pc.createOffer();
    // stereo, and enough for music; the voice connections have their own settings
    const sdp = offer.sdp!.replace(
      /(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g,
      '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000',
    );
    await pc.setLocalDescription({ type: 'offer', sdp });
    this.io.send(id, { t: 'ssdp', id: m.id, k: 'offer', sdp });
    this.io.changed();
  }
  private encoding(w: number, h: number): RTCRtpEncodingParameters {
    const m = this.mine!,
      n = Math.max(1, this.viewers().length),
      // whole steps of a quarter, so that dragging a window does not restart the encoder all the time
      small = (a: number, b: number) => Math.max(1, Math.min(a / Math.max(160, w), b / Math.max(90, h))),
      whole = Math.min(m.w / 1280, m.h / 720) < 1 ? 1 : Math.min(1920 / m.w, 1080 / m.h, 1), // what counts as full size
      fit = m.feed ? Math.floor(small(this.box.w, this.box.h) * 4) / 4 : Math.floor(small(m.w, m.h) * 4) / 4,
      rate = Math.min(RATE[m.mode], TOTAL / n) / Math.max(1, small(m.w, m.h) * whole) ** 1.5;
    return {
      maxBitrate: Math.round(Math.max(300e3, rate)),
      maxFramerate: FPS[m.mode],
      scaleResolutionDownBy: fit,
      priority: 'low',
      networkPriority: 'low', // voices first
      active: true,
    };
  }
  private tune() {
    this.supply();
    for (const o of this.out.values()) {
      const p = o.video.getParameters();
      if (!p.encodings?.length) continue;
      Object.assign(p.encodings[0], this.encoding(o.w, o.h), { active: o.on });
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
    return x?.pre ? undefined : x?.stream;
  }
  /** `w`, `h`: pixels of the place where it will be seen */
  watch(id: string, w = 1280, h = 720) {
    const s = this.shown.get(id);
    if (!s) return;
    const x = this.in.get(id);
    if (!x) this.in.set(id, { id: s.id, w, h, on: true, tries: 0 });
    else if (x.pre) {
      Object.assign(x, { pre: false, on: true, w, h });
      if (x.stream) this.io.stream(id, x.stream);
    }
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
    if (!x.stream && x.tries < 6)
      x.timer = setTimeout(() => {
        x.tries++;
        this.ask(id);
      }, 6000);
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
    if (!x.pc) return;
    this.last.delete(x.pc);
    x.pc.onconnectionstatechange = null;
    x.pc.close();
    x.pc = undefined;
    x.stream = undefined;
  }

  // ---- both ------------------------------------------------------------------------------------------------------------------------
  private wire(pc: RTCPeerConnection, to: string, id: string) {
    let c: RTCIceCandidateInit[] = [],
      timer: ReturnType<typeof setTimeout> | undefined;
    pc.onicecandidate = e => {
      if (!e.candidate) return;
      c.push(e.candidate.toJSON());
      timer ??= setTimeout(() => {
        timer = undefined;
        this.io.send(to, { t: 'sice', id, c });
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
      if (o && ['new', 'connecting', 'connected'].includes(o.pc.connectionState)) {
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
        if (o && m.id === this.mine?.id && o.pc.signalingState === 'have-local-offer')
          void o.pc
            .setRemoteDescription({ type: 'answer', sdp: quick(String(m.sdp)) })
            .then(() => this.flush(o.pc, from + m.id))
            .catch(() => this.cut(from));
      } else void this.answer(from, m).catch(() => {});
      return true;
    }
    const pc = m.id === this.mine?.id ? this.out.get(from)?.pc : this.in.get(from)?.pc;
    for (const c of Array.isArray(m.c) ? m.c.slice(0, 40) : [])
      if (pc?.remoteDescription) void pc.addIceCandidate(c).catch(() => {});
      else {
        const k = from + m.id,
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
    this.end(x);
    const pc = (x.pc = new RTCPeerConnection({
      iceServers: this.io.ice(),
      bundlePolicy: 'max-bundle',
      iceTransportPolicy: this.io.relayOnly() ? 'relay' : 'all',
    }));
    this.wire(pc, from, m.id);
    pc.ontrack = e => {
      x.stream = e.streams[0] ?? new MediaStream([e.track]);
      x.tries = 0;
      clearTimeout(x.timer);
      if (x.pre) return;
      this.io.stream(from, x.stream);
      this.io.changed();
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== 'failed' || x.pc !== pc) return;
      this.end(x);
      if (!x.pre) this.io.stream(from, undefined);
      this.ask(from);
      this.io.changed();
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: String(m.sdp) });
    this.flush(pc, from + m.id);
    const a = await pc.createAnswer(),
      sdp = a.sdp!.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, '$1;stereo=1');
    await pc.setLocalDescription({ type: 'answer', sdp });
    this.io.send(from, { t: 'ssdp', id: m.id, k: 'answer', sdp });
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
