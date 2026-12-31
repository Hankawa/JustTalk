import type { Caps, EngineStatus, Piece, ProbeResult, SpeakRequest, VoiceProfile } from '../shared/types.ts';
import type { ModelState } from '../engine/models.ts';
import type { Lang } from '../shared/langs.ts';
import type { UpdateState } from '../shared/update.ts';
import type { CloudState } from '../web/cloud.ts';
import type { CallRecord, RecordHead } from '../shared/records.ts';
import { forTranslation } from '../shared/spoken.ts';
export type { CloudState };
export type CardInfo = { kind: 'identity'; at: number } | { kind: 'name'; code: string; name: string };
export interface CardOwner {
  name: string;
  pk: string;
  hue: number;
  face?: number;
  picture?: string;
  friends: number;
  groups: number;
  talks: boolean;
  /** already the identity of this computer */ same: boolean;
  /** name of the identity that would be replaced */ replaces?: string;
}
/** Present only in the browser version. */
export interface WebInfo {
  /** where this page lives, with a slash at the end; links for other people start with it */ base: string;
  /** what the server offers; known after `load` */ relays(): string[];
  /** the paid service of this server, if it has one: which companies do the work, and where voices would be stored */
  cloud(): { by: string; voices: boolean; ours?: boolean; auto?: boolean } | undefined;
  ice(): Promise<RTCIceServer[]>;
  /** what else the server offers (0.6.1): files can wait there for somebody offline; where feedback goes */ home(): {
    drop?: boolean;
    feedback?: string;
    pic?: boolean;
    /** accounts can be kept there, sealed (0.6.23, net/keep.ts) */ keep?: boolean;
    voiceSync?: boolean;
  };
  /** a passkey can hold the key to a kept account here (web/passkey.ts); the desktop window cannot */ passkey: {
    can(): Promise<boolean>;
    make(id: string, name: string): Promise<{ prf: Uint8Array; c: string } | undefined>;
    use(): Promise<{ id: string; prf: Uint8Array } | undefined>;
    forget(c: string): Promise<void>;
  };
  /** messages can be translated by the paid service */ canText(): boolean;
  /** a Windows computer without a touch screen: the desktop program would run here */ desktop: boolean;
  /** pushes while the page is closed: 'no' where the browser or the server cannot, 'install' on an iPhone that has to add the page to its home screen first */
  canPush(): 'yes' | 'no' | 'install';
  /** subscribe this browser, or no longer; `sign` proves the identity to our server */
  push(on: boolean, sign: (endpoint: string) => object): Promise<'ok' | 'denied' | 'failed'>;
}
export interface Source {
  id: string;
  kind: 'screen' | 'window';
  title: string;
  picture: string;
  icon?: string;
}
/** files: what was sent and received; diag: kept for fault reports; logs: what the program writes about itself (only added to on the desktop by itself) */
export type BlobArea = 'files' | 'diag' | 'logs';
export interface BlobInfo {
  name: string;
  size: number;
  /** last written, ms */ at: number;
}
export interface Bridge {
  overlay?: import('../shared/overlay.ts').OverlayBridge;
  /** desktop only: the in-game overlay (shared/hud.ts, 0.7.6) */
  hud?: import('../shared/hud.ts').HudBridge;
  /** desktop only: browsers show a list of their own */
  /** `quick`: without pictures, at once */ screens?(quick?: boolean): Promise<Source[]>;
  /** pictures of it arrive on a port of their own, see feed.ts */ screenPictures?(id: string): Promise<boolean>;
  chooseScreen?(c: { id: string; sound: 'app' | 'all' | 'none' }): Promise<void>;
  web?: WebInfo;
  load(): Promise<any>;
  save(k: string, v: unknown): Promise<void>;
  /** a line for logs/call.log on this computer (not in browsers): decisions, never what people said */ log?(
    line: string,
  ): Promise<void>;
  info(): Promise<{
    version: string;
    cpu: string;
    cores: number;
    ramGB: number;
    locale: string;
    /** the languages this device or browser lists, most wanted first (0.6.23) */
    langs?: string[];
    link?: string;
    e2e: boolean;
    data: string;
    /** tests only */
    sleepMs?: number;
  }>;
  /** picture hash -> base64 WebP */
  pictures(): Promise<Record<string, string>>;
  savePicture(hash: string, b64: string): Promise<void>;
  keepPictures(hashes: string[]): Promise<void>;
  /** research recordings, desktop only (renderer/research.ts) */
  research?: { put(id: string, file: string, data: string | Uint8Array, append: boolean): Promise<void> };
  /** transcripts somebody chose to keep (shared/records.ts); `drop()` without an id deletes all */
  records: {
    list(): Promise<RecordHead[]>;
    get(id: string): Promise<CallRecord | undefined>;
    put(r: CallRecord): Promise<void>;
    drop(id?: string): Promise<void>;
  };
  /** Files sent and received (net/files.ts), diagnostics kept by themselves (renderer/diag.ts), and the logs. 0.6.1. Names: [\w.-]{1,100} */
  blobs: {
    put(area: BlobArea, name: string, data: string | Uint8Array, append?: boolean): Promise<void>;
    read(area: BlobArea, name: string, from?: number, to?: number): Promise<Uint8Array | undefined>;
    list(area: BlobArea): Promise<BlobInfo[]>;
    move(area: BlobArea, from: string, to: string): Promise<void>;
    /** these, or all of the area */ drop(area: BlobArea, names?: string[]): Promise<void>;
    /** to a place the person chooses (a save dialog, or the browser's downloads) */ saveAs(
      area: BlobArea,
      name: string,
      as: string,
      type?: string,
    ): Promise<boolean>;
  };
  setBackground(p: { tray?: boolean; askClose?: boolean; ui?: string; dnd?: boolean }): Promise<void>;
  checkUpdate(): Promise<void>;
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<void>;
  autoUpdate(on: boolean): Promise<void>;
  linkTaken(): void;
  openExternal(u: string): void;
  pickModel(): Promise<string[]>;
  pickModelsDir(): Promise<string | undefined>;
  showFolder(w: 'logs' | 'models' | 'data' | 'research'): void;
  inCall(b: boolean): void;
  attention(): void;
  focus(): void;
  engineLink(): Promise<void>;
  setDevice(d: string): void;
  reload(): Promise<void>;
  cardLoad(b: Uint8Array): Promise<CardInfo | { error: string }>;
  cardPick(): Promise<CardInfo | { error: string } | undefined>;
  cardSave(o: {
    png: Uint8Array;
    kind: 'identity' | 'name';
    password?: string;
    talks?: boolean;
    code: string;
    name: string;
  }): Promise<{ path: string } | { error: string } | undefined>;
  /** an identity card as bytes, for signing in on another device (net/handoff.ts); not a backup, so not counted as one */
  cardMake(o: {
    png: Uint8Array;
    password: string;
    talks: boolean;
    recovery?: boolean;
  }): Promise<Uint8Array | { error: string }>;
  cardOpen(password: string, recovery?: boolean): Promise<CardOwner | { error: string }>;
  cardApply(): Promise<true | { error: string }>;
  cardForget(): Promise<void>;
  cardRenew(sk: string): Promise<true | { error: string }>;
  win(a: 'min' | 'max' | 'close' | 'hide' | 'quit'): void;
  onCloseRequest?(f: () => void): () => void;
  onLink(f: (l: string) => void): () => void;
  onMax(f: (b: boolean) => void): () => void;
  onHidden(f: (b: boolean) => void): () => void;
  onDnd(f: (b: boolean) => void): () => void;
  onUpdate(f: (s: UpdateState) => void): () => void;
}
export const jt: Bridge = (window as any).jt;
type Ev = {
  status: EngineStatus;
  model: ModelState;
  speech: { stream: string; uid: number; active: boolean };
  partial: { stream: string; uid: number; seq: number; text: string; lang?: Lang };
  tentative: { stream: string; uid: number; seq: number; text: string; lang: Lang };
  piece: Piece;
  utteranceEnd: { stream: string; uid: number };
  dropped: { stream: string; uid: number; seq: number };
  fault: string;
  link: null;
  /** browsers only: what the paid service can do at the moment */ cloud: CloudState;
  need: { r: number; id: string; sha: string; from: number; to: number };
  needless: { r: number };
};
/** Typed client for the engine process. Survives engine restarts: pending calls fail fast and `link` fires when a new engine is attached. */
export class EngineClient {
  private port?: MessagePort;
  /** the computer's own engine, kept while the community cloud stands in for it */
  private own?: MessagePort;
  private n = 0;
  private wait = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; pcm?: (p: Int16Array) => void }>();
  private subs = new Map<string, Set<(d: any) => void>>();
  private linked: Promise<void>;
  private mark!: () => void;
  constructor() {
    this.linked = new Promise(r => {
      this.mark = r;
    });
    window.addEventListener('message', e => {
      if (e.source !== window || e.data !== 'jt:engine-port') return;
      if (this.own) {
        // the engine process started again while the cloud stands in: keep the new one for later
        this.own.close();
        this.own = e.ports[0];
        return;
      }
      this.attach(e.ports[0], true);
    });
    void jt.engineLink();
  }
  private attach(p: MessagePort, close: boolean) {
    const previous = this.pair;
    this.pair = undefined;
    previous?.lost();
    if (close) this.port?.close();
    for (const w of this.wait.values()) w.no(new Error('engine-restarted'));
    this.wait.clear();
    this.port = p;
    this.port.onmessage = m => this.got(m.data);
    this.mark();
    this.fire('link', null);
  }
  /** Desktop only: the community cloud does this computer's work (`port` of a WebEngine), or the computer's own engine again (no port). */
  async useCloud(port?: MessagePort) {
    if (port && !this.own) {
      await this.linked;
      await this.call('stop').catch(() => {}); // frees the graphics card
      this.own = this.port;
      this.own!.onmessage = null;
      this.attach(port, false);
    } else if (!port && this.own) {
      const p = this.own;
      this.own = undefined;
      this.attach(p, true);
    }
  }
  get onCloud() {
    return !!this.own;
  }
  // A local conversation never enters call listeners (including diagnostics).
  // Discard late events even if another conversation has already started.
  private pair?: { id: string; piece(p: Piece): void; draft(s: string): void; lost(): void };
  localPair(piece: (p: Piece) => void, draft: (s: string) => void, lost: () => void) {
    const port = this.port;
    if (jt.web || this.onCloud || !port || this.pair) throw new Error('local-only');
    const id = 'pair:' + crypto.randomUUID();
    this.pair = { id, piece, draft, lost };
    const active = () => this.port === port && this.pair?.id === id && !this.onCloud;
    // Dispatch synchronously on the original port. A cloud switch must never
    // redirect a request that was awaiting the engine link.
    const send = <T>(m: string, a: unknown, pcm?: (x: Int16Array) => void) =>
      active() ? this.post<T>(m, a, pcm) : Promise.reject(new Error('ended'));
    return {
      open: (langs: Lang[]) => send<boolean>('openStream', { id, expressive: false, langs }),
      push: (pcm: Float32Array) => {
        if (active()) port.postMessage({ push: id, pcm });
      },
      translate: (text: string, src: Lang, to: Lang) =>
        send<string>('translate', { text: forTranslation(text), to, o: { src } }),
      say: (text: string, lang: Lang, spk: string, pcm: (x: Int16Array) => void) =>
        send('speak', { id, text, lang, spk }, pcm),
      close: () => {
        if (!active()) return;
        void send('cancelSpeak', { id }).catch(() => {});
        void send('closeStream', { id }).catch(() => {});
        this.pair = undefined;
      },
    };
  }
  private got(m: any) {
    if (m.ev && typeof m.d?.stream === 'string' && m.d.stream.startsWith('pair:')) {
      if (this.pair?.id === m.d.stream) {
        if (m.ev === 'piece') this.pair?.piece(m.d);
        if (m.ev === 'partial') this.pair?.draft(m.d.text);
        if (m.ev === 'dropped') this.pair?.draft('');
      }
      return;
    }
    if (m.ev) return this.fire(m.ev, m.d);
    const w = this.wait.get(m.i);
    if (!w) return;
    if (m.pcm) return w.pcm?.(m.pcm);
    this.wait.delete(m.i);
    if ('e' in m) w.no(new Error(m.e));
    else w.ok(m.r);
  }
  private fire(ev: string, d: any) {
    for (const f of this.subs.get(ev) ?? []) f(d);
  }
  on<K extends keyof Ev>(ev: K, f: (d: Ev[K]) => void) {
    let s = this.subs.get(ev);
    if (!s) this.subs.set(ev, (s = new Set()));
    s.add(f);
    if (ev === 'link' && this.port) queueMicrotask(() => f(null as any));
    return () => {
      s!.delete(f);
    };
  }
  async call<T = any>(m: string, a?: any, pcm?: (p: Int16Array) => void, transfer: Transferable[] = []): Promise<T> {
    await this.linked;
    return this.post<T>(m, a, pcm, transfer);
  }
  private post<T>(m: string, a?: unknown, pcm?: (p: Int16Array) => void, transfer: Transferable[] = []) {
    return new Promise<T>((ok, no) => {
      const i = ++this.n;
      this.wait.set(i, { ok, no, pcm });
      this.port!.postMessage({ i, m, a }, transfer);
    });
  }
  push(id: string, x: Float32Array) {
    this.port?.postMessage({ push: id, pcm: x });
  }
  status() {
    return this.call<EngineStatus>('status');
  }
  caps() {
    return this.call<Caps>('caps');
  }
  models() {
    return this.call<{ list: ModelState[]; free: number; dir: string }>('models');
  }
  start() {
    return this.call<EngineStatus>('start');
  }
  probe() {
    return this.call<ProbeResult>('probe');
  }
  /** Everything this client has translated passes here, for itself and for others; spoken versions and decimals go as digits (shared/spoken.ts). */
  preview(text: string, to: Lang, o: any) {
    if (jt.web || this.onCloud || !this.port) return Promise.reject(new Error('local-only'));
    return this.post<string>('translate', { text: forTranslation(text), to, o });
  }
  translate(text: string, to: Lang, o: any) {
    return this.call<string>('translate', { text: forTranslation(text), to, o });
  }
  speakLocal(r: SpeakRequest, f: (p: Int16Array) => void) {
    if (jt.web || this.onCloud || !this.port) return Promise.reject(new Error('local-only'));
    return this.post<{ seconds: number; mute?: boolean }>('speak', r, f);
  }
  speak(r: SpeakRequest, f: (p: Int16Array) => void) {
    return this.call<{ seconds: number }>('speak', r, f);
  }
  cancelSpeak(id: string) {
    void this.call('cancelSpeak', { id }).catch(() => {});
  }
  /** Simultaneous interpretation (experimental, 0.7.8), only with this computer's own models: true when its voice is ready */
  simul(variant: 'zhen' | 'ml' | undefined) {
    if (jt.web || this.onCloud || !this.port) return Promise.resolve(false);
    return this.call<boolean>('simul', { variant });
  }
  quickParts(on: boolean) {
    if (jt.web || this.onCloud || !this.port) return;
    void this.call('quickParts', { on }).catch(() => {});
  }
  prefix(text: string, to: Lang, forced: string, lora: number) {
    if (jt.web || this.onCloud || !this.port) return Promise.reject(new Error('local-only'));
    return this.post<string>('prefix', { text: forTranslation(text), to, forced, lora });
  }
  pacedSpeak(r: { id: string; text: string; spk?: string }, f: (p: Int16Array) => void) {
    if (jt.web || this.onCloud || !this.port) return Promise.reject(new Error('local-only'));
    return this.post<{ seconds: number }>('pacedSpeak', r, f);
  }
  pacedFeed(id: string, f: { text?: string; final?: boolean; allow?: number; stop?: boolean }) {
    if (jt.web || this.onCloud || !this.port) return Promise.resolve(undefined);
    return this.post<{ step: number; nxt: number; eos: number } | undefined>('pacedFeed', { id, f });
  }
  openStream(id: string, expressive: boolean, langs: Lang[]) {
    return this.call<boolean>('openStream', { id, expressive, langs });
  }
  closeStream(id: string) {
    void this.call('closeStream', { id }).catch(() => {});
  }
  flush(id: string) {
    void this.call('flushStream', { id }).catch(() => {});
  }
  enrol(pcm: Float32Array, langs: Lang[]) {
    return this.call<{ profile: VoiceProfile; lang: Lang; text: string }>('enrol', { pcm, langs });
  }
  /** a voice message's words (16 kHz); empty when nothing here can recognise them */
  transcribe(pcm: Float32Array, langs: Lang[]) {
    // copied, not transferred: the engine's MessagePortMain only carries ports, and a transferred buffer arrives as an empty message
    return this.call<{ text: string; lang?: Lang }>('transcribe', { pcm, langs });
  }
  voiceFromCall(pcm: Float32Array) {
    return this.call<VoiceProfile | undefined>('voiceFromCall', { pcm });
  }
}
