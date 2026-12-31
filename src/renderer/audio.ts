// Everything audible in the window: microphone capture, per-person mixing, translated voice playback, replay buffer.
import { Pacer, SilenceGate, Stretcher, speedFor } from '../shared/playout.ts';
// 48 kHz -> 24 kHz tap. Runs 375 times a second on the audio thread, so it reuses its buffers instead of feeding that thread's garbage collector.
const WORKLET = `const N=23;class Tap extends AudioWorkletProcessor{constructor(){super();this.k=new Float32Array(2*N+1);let s=0;for(let i=-N;i<=N;i++){const x=Math.PI*i*0.47,w=0.5+0.5*Math.cos(Math.PI*i/(N+1)),v=(i?Math.sin(x)/x:1)*w;this.k[i+N]=v;s+=v}for(let i=0;i<this.k.length;i++)this.k[i]/=s;this.x=new Float32Array(2*N+2048);this.o=new Float32Array(480);this.n=0;this.ph=0}
process(i){const c=i[0];if(!c||!c[0])return true;const m=c[0].length,H=2*N,x=this.x,K=this.k,L=K.length;for(let j=0;j<m;j++){let v=0;for(let q=0;q<c.length;q++)v+=c[q][j];x[H+j]=v/c.length}for(let j=this.ph;j<m;j+=2){let s=0;for(let q=0;q<L;q++)s+=x[j+q]*K[q];this.o[this.n++]=s;if(this.n===480){this.port.postMessage(this.o);this.n=0}}this.ph=(this.ph+m)%2;x.copyWithin(0,m,m+H);return true}}registerProcessor('tap',Tap);`;
const KEEP_SEC = 100;
export class Ring {
  private b = new Float32Array(24000 * KEEP_SEC);
  total = 0;
  push(x: Float32Array) {
    let o = this.total % this.b.length;
    const n = Math.min(x.length, this.b.length - o);
    this.b.set(x.subarray(0, n), o);
    if (n < x.length) this.b.set(x.subarray(n), 0);
    this.total += x.length;
  }
  get(from: number, to: number) {
    const a = Math.max(0, this.total - this.b.length, Math.floor(from)),
      z = Math.min(this.total, Math.floor(to)),
      r = new Float32Array(Math.max(0, z - a));
    for (let i = 0; i < r.length; i++) r[i] = this.b[(a + i) % this.b.length];
    return r;
  }
}
/** The run of speech still going on at the end of a ring, from 0.2 s before its last pause of 0.6 s, at most `maxSec`; nothing when the last 0.3 s are quiet. */
export function speechTail(r: Ring, maxSec = 10): Float32Array | undefined {
  const F = 480,
    x = r.get(r.total - 24000 * maxSec, r.total),
    n = Math.floor(x.length / F),
    loud = (i: number) => {
      let e = 0;
      for (let k = i * F; k < (i + 1) * F; k++) e += x[k] * x[k];
      return e / F > 1e-5; // about -50 dBFS
    };
  let recent = false;
  for (let i = n - 1; i >= Math.max(0, n - 15); i--) recent ||= loud(i);
  if (!recent) return undefined;
  let quiet = 0;
  for (let i = n - 1; i >= 0; i--)
    if (loud(i)) quiet = 0;
    else if (++quiet === 30) return x.subarray((i + 20) * F);
  return x;
}
interface Voice {
  el?: HTMLAudioElement;
  src?: MediaStreamAudioSourceNode;
  tap?: AudioWorkletNode;
  meter: AnalyserNode;
  orig: GainNode;
  tts: GainNode;
  vol: GainNode;
  /** where their own voice and their translation sit, apart in a call with one other person (research: original slightly left) */
  opan: StereoPannerNode;
  tpan: StereoPannerNode;
  ring: Ring;
  next: number;
  gate: SilenceGate;
  st: Stretcher;
  pace: Pacer;
  clip?: string;
  pend: Float32Array;
  nodes: Map<AudioBufferSourceNode, { start: number; end: number; line?: string }>;
  foreign: boolean;
  line?: string;
  /** the original's level now, so it is only set when it changes */
  bedNow?: number;
  /** ctx time until which the original was stepped back under a translation: what was said then may need replaying */
  duckedTo: number;
  release?: ReturnType<typeof setTimeout>;
  /** the first samples of the clip now playing, for timing it (diagnostics) */
  first?: { clip: string; wall: number; got: number };
  onAudio?: (x: Float32Array) => void;
  /** a second listener: a cloud service that translates this person for me (live-translate.ts) */
  onLive?: (x: Float32Array) => void;
}
export class Mixer {
  ctx: AudioContext;
  private master: GainNode;
  readonly ready: Promise<void>;
  private voices = new Map<string, Voice>();
  private mic?: {
    stream: MediaStream;
    src: MediaStreamAudioSourceNode;
    gain: GainNode;
    tap: AudioWorkletNode;
    out: MediaStreamAudioDestinationNode;
    meter: AnalyserNode;
  };
  bed = 0.12;
  spatial = true;
  onMic: (x: Float32Array) => void = () => {};
  muted = false;
  private ttsVol = 1;
  micRing = new Ring();
  constructor() {
    this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    const lim = this.ctx.createDynamicsCompressor();
    lim.threshold.value = -6;
    lim.ratio.value = 12;
    lim.attack.value = 0.002;
    lim.release.value = 0.12;
    this.master.connect(lim).connect(this.ctx.destination);
    this.ready = this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
  }
  private heardOut?: MediaStreamAudioDestinationNode;
  /** Everything this computer plays, voices and translations, as one stream (renderer/research.ts). */
  heard(): MediaStream {
    if (!this.heardOut) {
      this.heardOut = this.ctx.createMediaStreamDestination();
      this.master.connect(this.heardOut);
    }
    return this.heardOut.stream;
  }
  /** What the microphone sends to the others, for the same purpose. */
  sent(): MediaStream | undefined {
    return this.mic?.out.stream;
  }
  async setOutput(id: string) {
    try {
      await (this.ctx as any).setSinkId(id === 'default' ? '' : id);
    } catch {
      /* device vanished: stay on default */
    }
  }
  private meter() {
    const a = this.ctx.createAnalyser();
    a.fftSize = 512;
    a.smoothingTimeConstant = 0.5;
    return a;
  }
  static level(a?: AnalyserNode) {
    if (!a) return 0;
    const b = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(b);
    let s = 0;
    for (const v of b) s += v * v;
    return Math.min(1, Math.sqrt(s / b.length) * 6);
  }
  /** Opens the microphone with echo cancellation; `track` is what peers receive. */
  async openMic(o: { deviceId?: string; noise: boolean; echo: boolean; gain: number }): Promise<MediaStreamTrack> {
    await this.ready;
    await this.ctx.resume();
    const c = (id?: string): MediaStreamConstraints => ({
      audio: {
        deviceId: id ? { exact: id } : undefined,
        echoCancellation: o.echo,
        noiseSuppression: o.noise,
        autoGainControl: true,
        channelCount: 1,
        sampleRate: 48000,
      },
    });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(
        c(o.deviceId && o.deviceId !== 'default' ? o.deviceId : undefined),
      );
    } catch (e) {
      if (!o.deviceId || o.deviceId === 'default' || (e as Error).name === 'NotAllowedError') throw e;
      stream = await navigator.mediaDevices.getUserMedia(c());
    }
    this.closeMic();
    const src = this.ctx.createMediaStreamSource(stream),
      gain = this.ctx.createGain(),
      tap = new AudioWorkletNode(this.ctx, 'tap', { numberOfOutputs: 0 }),
      out = this.ctx.createMediaStreamDestination(),
      meter = this.meter();
    gain.gain.value = this.muted ? 0 : o.gain;
    src.connect(meter);
    src.connect(gain);
    gain.connect(tap);
    gain.connect(out);
    tap.port.onmessage = e => {
      if (this.muted) return;
      this.micRing.push(e.data);
      this.onMic(e.data);
    };
    this.mic = { stream, src, gain, tap, out, meter };
    (this.mic as any).base = o.gain;
    return out.stream.getAudioTracks()[0];
  }
  onMicLost(f: () => void) {
    const t = this.mic?.stream.getAudioTracks()[0];
    if (t) t.onended = f;
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (m) this.setTalking(false);
    if (this.mic) this.mic.gain.gain.setTargetAtTime(m ? 0 : (this.mic as any).base, this.ctx.currentTime, 0.01);
  }
  micLevel() {
    return Mixer.level(this.mic?.meter);
  }
  closeMic() {
    if (!this.mic) return;
    this.mic.stream.getTracks().forEach(t => {
      t.onended = null;
      t.stop();
    });
    for (const n of [this.mic.src, this.mic.gain, this.mic.tap]) n.disconnect();
    this.mic = undefined;
  }
  private voice(id: string): Voice {
    let v = this.voices.get(id);
    if (!v) {
      const c = this.ctx,
        orig = c.createGain(),
        tts = c.createGain(),
        vol = c.createGain(),
        opan = c.createStereoPanner(),
        tpan = c.createStereoPanner(),
        meter = this.meter();
      tts.gain.value = this.ttsVol;
      orig.connect(opan).connect(vol);
      tts.connect(tpan).connect(vol);
      vol.connect(this.master);
      vol.connect(meter);
      v = {
        orig,
        tts,
        vol,
        opan,
        tpan,
        meter,
        ring: new Ring(),
        next: 0,
        gate: new SilenceGate(),
        st: new Stretcher(),
        pace: new Pacer(),
        pend: new Float32Array(0),
        nodes: new Map(),
        foreign: false,
        duckedTo: -Infinity,
      };
      this.voices.set(id, v);
      this.seat();
    }
    return v;
  }
  /**
   * Gives everyone a stable place between left and right, which makes overlapping voices much easier to tell apart. With one
   * other person, their own voice sits a little to the left and their translation in the middle: in listening tests it felt
   * more like being with them (research notes, 2026-12-20).
   */
  private seat() {
    const ids = [...this.voices.keys()].filter(k => !k.startsWith('~')).sort(),
      n = ids.length,
      t = this.ctx.currentTime;
    ids.forEach((id, i) => {
      const v = this.voices.get(id)!,
        at = this.spatial && n > 1 ? -0.55 + (1.1 * i) / (n - 1) : 0;
      v.opan.pan.setTargetAtTime(this.spatial && n === 1 ? -0.6 : at, t, 0.05);
      v.tpan.pan.setTargetAtTime(at, t, 0.05);
    });
  }
  setSpatial(b: boolean) {
    this.spatial = b;
    this.seat();
  }
  async addRemote(id: string, s: MediaStream) {
    await this.ready;
    const v = this.voice(id);
    v.src?.disconnect();
    v.tap?.disconnect();
    if (v.el) v.el.srcObject = null;
    const el = new Audio();
    el.muted = true;
    el.srcObject = s;
    void el.play().catch(() => {});
    v.el = el;
    /* Chromium only pulls remote audio that is attached to an element */ v.src = this.ctx.createMediaStreamSource(s);
    v.tap = new AudioWorkletNode(this.ctx, 'tap', { numberOfOutputs: 0 });
    v.tap.port.onmessage = e => {
      v.ring.push(e.data);
      v.onAudio?.(e.data);
      v.onLive?.(e.data);
    };
    v.src.connect(v.orig);
    v.src.connect(v.tap);
  }
  // ---- listening only: for a call this computer merely translates ------------------------------------------------------------
  private taps = new Map<string, { el: HTMLAudioElement; src: MediaStreamAudioSourceNode; tap: AudioWorkletNode }>();
  async tap(id: string, s: MediaStream, f: (x: Float32Array) => void) {
    await this.ready;
    this.untap(id);
    const el = new Audio();
    el.muted = true;
    el.srcObject = s;
    void el.play().catch(() => {});
    const src = this.ctx.createMediaStreamSource(s),
      tap = new AudioWorkletNode(this.ctx, 'tap', { numberOfOutputs: 0 });
    tap.port.onmessage = e => f(e.data);
    src.connect(tap);
    this.taps.set(id, { el, src, tap });
    void this.ctx.resume();
  }
  untap(id?: string) {
    for (const [k, t] of this.taps)
      if (!id || k === id) {
        t.src.disconnect();
        t.tap.disconnect();
        t.el.srcObject = null;
        this.taps.delete(k);
      }
  }
  listen(id: string, f?: (x: Float32Array) => void) {
    this.voice(id).onAudio = f;
  }
  listenLive(id: string, f?: (x: Float32Array) => void) {
    this.voice(id).onLive = f;
  }
  /** the last `sec` seconds of somebody's voice as heard here (24 kHz) */
  recent(id: string, sec: number) {
    const r = this.voices.get(id)?.ring;
    return r ? r.get(r.total - 24000 * sec, r.total) : new Float32Array(0);
  }
  remove(id: string) {
    const v = this.voices.get(id);
    if (!v) return;
    this.hush(id);
    v.src?.disconnect();
    v.tap?.disconnect();
    if (v.el) {
      v.el.pause();
      v.el.srcObject = null;
    }
    v.vol.disconnect();
    this.voices.delete(id);
    this.seat();
  }
  /**
   * The original voice of somebody who will be translated is a channel of its own and follows the conversation: low only while
   * their translation plays; clear while I talk (what comes then is mostly laughs, "mm", "oh"); in between while they have
   * started and their translation has not come yet, so I hear who talks and how. `bed` (a setting) is the low level and scales
   * the other two. Research notes 2026-12-20 (backlog §6): the owner kept this after listening.
   */
  setForeign(id: string, foreign: boolean) {
    const v = this.voice(id);
    if (v.foreign === foreign) return;
    v.foreign = foreign;
    this.bedFor(id, v);
  }
  setBed(b: number) {
    this.bed = b;
    for (const [id, v] of this.voices) this.bedFor(id, v);
  }
  private meTalking = false;
  /** whether I am talking now (my own voice activity) */
  setTalking(on: boolean) {
    if (this.meTalking === on) return;
    this.meTalking = on;
    for (const [id, v] of this.voices) this.bedFor(id, v);
  }
  private bedFor(id: string, v: Voice) {
    if (id.startsWith('~')) return;
    // A scheduled dub overrides predictions from language and helper availability.
    // Bridge a short underrun of an unfinished sentence, never wait for a missing end packet.
    clearTimeout(v.release);
    const remaining = v.duckedTo + 0.32 - this.ctx.currentTime;
    const bridge = !v.nodes.size && !!v.clip && remaining > 0;
    if (bridge) v.release = setTimeout(() => this.bedFor(id, v), Math.ceil(remaining * 1000));
    const dub = (v.nodes.size > 0 || bridge) && this.ttsVol > 0 && (this.own.get(id)?.d ?? 1) > 0,
      want = (dub ? this.bed : v.foreign ? (this.meTalking ? 6.5 : 3.3) * this.bed : 1) * (this.own.get(id)?.o ?? 1),
      x = Math.min(1, want),
      t = this.ctx.currentTime;
    if (dub) v.duckedTo = Math.max(v.duckedTo, v.next);
    if (v.bedNow === x) return;
    // stepping back is quick so a translation never starts over the original; coming back is a little softer
    v.orig.gain.setTargetAtTime(x, t, x < (v.bedNow ?? 1) ? 0.03 : !dub && t - v.duckedTo < 0.1 ? 0.24 : 0.08);
    v.bedNow = x;
  }
  /** Was somebody's original stepped back under a translation during the last `sec` seconds? Then it was not really heard. */
  masked(id: string, sec: number) {
    const v = this.voices.get(id);
    return !!v && v.duckedTo > this.ctx.currentTime - sec;
  }
  /** When the first sound of a clip was scheduled, against when its first samples came (diagnostics: where the gap goes). */
  onFirst?: (id: string, clip: string, x: Record<string, number>) => void;
  setVolume(id: string, x: number) {
    this.voice(id).vol.gain.setTargetAtTime(x, this.ctx.currentTime, 0.03);
  }
  /** how loud somebody's own voice and their translation are for me */
  private own = new Map<string, { o: number; d: number }>();
  setOwn(id: string, o: number, d: number) {
    this.own.set(id, { o, d });
    const v = this.voice(id),
      t = this.ctx.currentTime;
    this.bedFor(id, v);
    v.tts.gain.setTargetAtTime(this.ttsVol * d, t, 0.03);
  }
  /** How loud translated voices are, apart from everything else. */
  setDub(x: number) {
    this.ttsVol = x;
    for (const [id, v] of this.voices) {
      v.tts.gain.setTargetAtTime(x * (this.own.get(id)?.d ?? 1), this.ctx.currentTime, 0.03);
      this.bedFor(id, v);
    }
  }
  /** Is a translated voice speaking at the moment? */
  get dubbing() {
    for (const [id, v] of this.voices) if (!id.startsWith('~') && v.nodes.size) return true;
    return false;
  }
  setMaster(x: number) {
    this.master.gain.setTargetAtTime(x, this.ctx.currentTime, 0.03);
  }
  level(id: string) {
    return Mixer.level(this.voices.get(id)?.meter);
  }
  speaking(id: string) {
    const v = this.voices.get(id);
    return !!v && v.nodes.size > 0;
  }
  playingLines() {
    const lines = new Set<string>(),
      now = this.ctx.currentTime;
    for (const [id, v] of this.voices) {
      if (id.startsWith('~') || !this.ttsVol || !(this.own.get(id)?.d ?? 1)) continue;
      for (const b of v.nodes.values()) if (b.line && b.start <= now && now < b.end) lines.add(b.line);
    }
    return lines;
  }
  backlog(id: string) {
    const v = this.voices.get(id);
    return v ? Math.max(0, v.next - this.ctx.currentTime) : 0;
  }
  private emit(v: Voice, x: Float32Array, id?: string) {
    if (!x.length) return;
    const b = this.ctx.createBuffer(1, x.length, 24000);
    b.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
    const n = this.ctx.createBufferSource();
    n.buffer = b;
    n.connect(v.tts);
    const t = Math.max(v.next, this.ctx.currentTime + 0.05);
    n.start(t);
    v.next = t + x.length / 24000;
    v.nodes.set(n, { start: t, end: v.next, line: v.line });
    if (id) {
      const f = v.first;
      if (f && f.clip === v.clip) {
        v.first = undefined;
        const c = this.ctx as AudioContext & { outputLatency?: number };
        this.onFirst?.(id, f.clip, {
          waitMs: Math.round(performance.now() - f.wall), // first samples in → first sound scheduled
          heldMs: Math.round((f.got / 24000) * 1000), // what had come in by then
          leadMs: Math.round((t - this.ctx.currentTime) * 1000), // scheduled this far ahead
          baseMs: Math.round(this.ctx.baseLatency * 1000),
          outMs: Math.round((c.outputLatency ?? 0) * 1000),
        });
      }
      this.bedFor(id, v);
    }
    n.onended = () => {
      v.nodes.delete(n);
      n.disconnect();
      n.buffer = null; /* frees the samples now instead of at some distant GC */
      if (id && !v.nodes.size) this.bedFor(id, v);
    };
  }
  /** Streams one translated clip; `null` ends it. Clips from the same person never overlap. */
  /** `live`: a voice that streams at speaking pace as it is made (live-translate.ts): played as it comes, without gathering first */
  /** `rate`: one fixed speed for the whole clip instead of following the backlog (simultaneous interpretation: no audible speed changes) */
  play(id: string, clip: string, pcm: Int16Array | null, line = clip, live = false, rate?: number) {
    const v = this.voice(id);
    const put = (x: Float32Array, last = false) => {
      if (x.length) {
        const y = v.st.push(x, rate ?? speedFor(this.backlog(id)));
        const j = new Float32Array(v.pend.length + y.length);
        j.set(v.pend);
        j.set(y, v.pend.length);
        v.pend = j;
      }
      // play at once when running dry (once enough has come to last, if the voice arrives slower than it plays), otherwise in larger blocks
      if (
        v.pend.length &&
        (last || live || (this.backlog(id) < 0.12 ? v.pend.length >= v.pace.need() * 24000 : v.pend.length >= 4800))
      ) {
        v.pace.played += v.pend.length;
        this.emit(v, v.pend, id);
        v.pend = new Float32Array(0);
      }
    };
    const finish = () => {
      put(v.gate.end(), true);
      this.emit(v, v.st.end(), id);
      if (!live) v.pace.end();
      v.clip = undefined;
      if (!v.nodes.size) this.bedFor(id, v);
      v.line = undefined;
      v.first = undefined;
    };
    if (!pcm && v.clip !== clip) return;
    if (v.clip && v.clip !== clip) finish();
    if (pcm) {
      if (v.clip !== clip) {
        v.first = { clip, wall: performance.now(), got: 0 };
        if (!live) v.pace.begin(performance.now());
      }
      if (!live) v.pace.add(pcm.length, performance.now());
      v.clip = clip;
      v.line = line;
      if (v.first) v.first.got += pcm.length;
      const f = new Float32Array(pcm.length);
      for (let i = 0; i < f.length; i++) f[i] = pcm[i] / 32768;
      put(v.gate.push(f));
    } else if (v.clip === clip) finish();
  }
  /** Short interface sounds, made here so there are no files to load. */
  chime(kind: 'message' | 'joined' | 'left' | 'ring' | 'test') {
    const notes: Record<string, [number, number][]> = {
      message: [
        [740, 0],
        [988, 0.09],
      ],
      joined: [
        [523, 0],
        [784, 0.1],
      ],
      left: [
        [659, 0],
        [440, 0.1],
      ],
      ring: [
        [587, 0],
        [740, 0.18],
        [880, 0.36],
        [740, 0.54],
      ],
      test: [
        [523, 0],
        [659, 0.16],
        [784, 0.32],
      ],
    };
    const loud = kind === 'ring' ? 0.12 : kind === 'test' ? 0.16 : 0.06,
      x = new Float32Array(24000 * 1.2);
    for (const [f, at] of notes[kind])
      for (let i = 0; i < 12000 && at * 24000 + i < x.length; i++) {
        const t = i / 24000,
          soft = Math.min(1, i / 120);
        x[(at * 24000 + i) | 0] +=
          loud * soft * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 9);
      }
    void this.ctx.resume();
    this.hush('~ui');
    this.playRaw('~ui', x);
  }
  playRaw(id: string, x: Float32Array) {
    if (x.length) this.emit(this.voice(id), x, id);
  }
  hush(id: string) {
    const v = this.voices.get(id);
    if (!v) return;
    for (const n of v.nodes.keys()) {
      n.onended = null;
      try {
        n.stop();
      } catch {
        /* not started */
      }
    }
    v.nodes.clear();
    v.line = undefined;
    v.duckedTo = -Infinity;
    v.next = 0;
    v.pend = new Float32Array(0);
    v.gate = new SilenceGate();
    v.st = new Stretcher();
    v.clip = undefined;
    v.first = undefined;
    this.bedFor(id, v);
  }
  ring(id: string) {
    return this.voices.get(id)?.ring;
  }
  close() {
    this.closeMic();
    for (const id of [...this.voices.keys()]) this.remove(id);
    void this.ctx.close();
  }
}
// ---- Opus packets for translated speech computed on behalf of someone else (WebCodecs, ~28 kbit/s) --------------------------
// Encoders run independently. The ordered channel must see the previous end before
// the next packet for the same speaker and listener, even if flush finishes late.
export class ClipSenders {
  private live = new Map<string, ClipSender>();
  private endings = new Map<string, Promise<void>>();
  clear() {
    for (const sender of this.live.values()) void sender.end();
    this.live.clear();
    this.endings.clear();
  }
  push(
    to: string,
    h: { s: string; u: number; q: number },
    pcm: Int16Array | null,
    session: () => () => boolean,
    send: (b: ArrayBuffer) => void,
  ) {
    const lane = to + '|' + h.s,
      key = lane + '|' + h.u + '|' + h.q;
    for (const [k, v] of this.live)
      if (!v.current()) {
        this.live.delete(k);
        void v.end();
      }
    let sender = this.live.get(key);
    if (pcm) {
      if (!sender) {
        const before = this.endings.get(lane);
        sender = new ClipSender(h, send, session(), before);
        this.live.set(key, sender);
      }
      sender.push(pcm);
    } else if (sender) {
      this.live.delete(key);
      const end = sender.end();
      this.endings.set(lane, end);
      void end.then(() => {
        if (this.endings.get(lane) === end) this.endings.delete(lane);
      });
    }
  }
}
class ClipSender {
  private before?: Promise<void>;
  private enc: AudioEncoder;
  readonly current: () => boolean;
  private t = 0;
  private head: Uint8Array;
  private out: (b: ArrayBuffer) => void;
  constructor(
    head: { s: string; u: number; q: number },
    out: (b: ArrayBuffer) => void,
    current: () => boolean,
    before?: Promise<void>,
  ) {
    this.current = current;
    this.before = before;
    this.out = out;
    this.head = new TextEncoder().encode(JSON.stringify(head));
    this.enc = new AudioEncoder({
      output: c => {
        const d = new Uint8Array(c.byteLength);
        c.copyTo(d);
        this.frame(1, d);
      },
      error: () => {},
    });
    this.enc.configure({ codec: 'opus', sampleRate: 24000, numberOfChannels: 1, bitrate: 28000 });
  }
  private frame(kind: number, d: Uint8Array) {
    const b = new Uint8Array(3 + this.head.length + d.length);
    b[0] = kind;
    new DataView(b.buffer).setUint16(1, this.head.length);
    b.set(this.head, 3);
    b.set(d, 3 + this.head.length);
    const send = () => {
      if (this.current()) this.out(b.buffer);
    };
    if (this.before) void this.before.then(send);
    else send();
  }
  push(p: Int16Array) {
    const a = new AudioData({
      format: 's16',
      sampleRate: 24000,
      numberOfChannels: 1,
      numberOfFrames: p.length,
      timestamp: this.t,
      data: p as Int16Array<ArrayBuffer>,
    });
    this.t += (p.length / 24000) * 1e6;
    this.enc.encode(a);
    a.close();
  }
  async end() {
    await this.enc.flush().catch(() => {});
    if (this.enc.state !== 'closed') this.enc.close();
    if (this.before) await this.before;
    this.before = undefined;
    this.frame(2, new Uint8Array(0));
  }
}
export class ClipReceiver {
  private dec = new Map<string, { d: AudioDecoder; t: number }>();
  // A decoder can still deliver frames during flush, after leaving the map.
  private active = new Map<
    AudioDecoder,
    {
      from: string;
      head: { s: string; u: number; q: number };
      pending: Int16Array[];
      done: boolean;
      timer?: ReturnType<typeof setTimeout>;
    }
  >();
  // WebCodecs delivers independent clips concurrently. Drain one speaker in first-packet order.
  private drain(s: string) {
    for (const [d, c] of this.active) {
      if (c.head.s !== s) continue;
      for (const pcm of c.pending) this.on(c.head, pcm);
      c.pending.length = 0;
      if (!c.done) return;
      this.active.delete(d);
      this.on(c.head, null);
    }
  }
  private finish(d: AudioDecoder) {
    const c = this.active.get(d);
    if (!c) return;
    clearTimeout(c.timer);
    c.done = true;
    if (d.state !== 'closed') d.close();
    this.drain(c.head.s);
  }
  forget(id?: string) {
    const affected = new Set<string>();
    for (const [d, c] of this.active)
      if (!id || c.from === id || c.head.s === id) {
        this.active.delete(d);
        clearTimeout(c.timer);
        affected.add(c.head.s);
        if (d.state !== 'closed') d.close();
      }
    for (const [k, e] of this.dec) if (!this.active.has(e.d)) this.dec.delete(k);
    for (const s of affected) this.drain(s);
  }
  private on: (head: { s: string; u: number; q: number }, pcm: Int16Array | null) => void;
  constructor(on: (head: { s: string; u: number; q: number }, pcm: Int16Array | null) => void) {
    this.on = on;
  }
  push(from: string, b: ArrayBuffer) {
    const u = new Uint8Array(b);
    if (u.length < 4 || typeof AudioDecoder === 'undefined') return; // Safari before 26: captions only
    const n = new DataView(b).getUint16(1);
    if (n > 400 || 3 + n > u.length) return;
    let head;
    try {
      head = JSON.parse(new TextDecoder().decode(u.subarray(3, 3 + n)));
    } catch {
      return;
    }
    const k = `${from}|${head.s}|${head.u}|${head.q}`;
    let e = this.dec.get(k);
    if (u[0] === 1) {
      if (!e) {
        const d = new AudioDecoder({
          output: a => {
            if (!this.active.has(d)) {
              a.close();
              return;
            }
            const f = new Float32Array(a.numberOfFrames);
            a.copyTo(f, { planeIndex: 0, format: 'f32-planar' });
            const step = a.sampleRate / 24000,
              o = new Int16Array(Math.floor(f.length / step));
            for (let i = 0; i < o.length; i++) o[i] = Math.max(-1, Math.min(1, f[Math.floor(i * step)])) * 32767;
            a.close();
            this.active.get(d)!.pending.push(o);
            this.drain(head.s);
          },
          error: () => {
            this.finish(d);
            if (this.dec.get(k)?.d === d) this.dec.delete(k);
          },
        });
        this.active.set(d, { from, head, pending: [], done: false });
        d.configure({ codec: 'opus', sampleRate: 24000, numberOfChannels: 1 });
        e = { d, t: 0 };
        this.dec.set(k, e);
      }
      const c = this.active.get(e.d)!;
      clearTimeout(c.timer);
      const decoder = e.d;
      c.timer = setTimeout(() => {
        if (this.dec.get(k)?.d === decoder) {
          this.dec.delete(k);
          this.finish(decoder);
        }
      }, 3000);
      e.d.decode(new EncodedAudioChunk({ type: 'key', timestamp: e.t, data: u.slice(3 + n) }));
      e.t += 20000;
    } else if (u[0] === 2) {
      this.dec.delete(k);
      if (e)
        void e.d
          .flush()
          .catch(() => {})
          .then(() => this.finish(e!.d));
    }
  }
}
