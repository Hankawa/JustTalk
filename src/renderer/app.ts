// Application state and behaviour. The UI only reads `state` and calls methods here.
import { ClipReceiver, ClipSender, Mixer } from './audio.ts';
import { EngineClient, jt, type CardInfo } from './engine-client.ts';
import { Interpreter, type Line, type WirePiece } from '../net/interpreter.ts';
import { assignee, duties, type VoiceShare } from '../net/plan.ts';
import { Mesh, type PeerStats } from '../net/mesh.ts';
import { DEFAULT_RELAYS, Signal, type Envelope, type RelayState } from '../net/signal.ts';
import {
  bytesToHex,
  friendCode,
  generateSecretKey,
  getPublicKey,
  hexToBytes,
  isPk,
  parseFriendCode,
  parseInvite,
  roomInvite,
  token,
  finalizeEvent,
  verifyEvent,
} from '../net/crypto.ts';
import { ModelShare } from '../net/share.ts';
import { fromB64, isPicture, pictureHash, Pictures, toB64 } from '../net/pictures.ts';
import {
  checkMessage,
  groupProof,
  inventory,
  merge,
  missing,
  signMessage,
  wire,
  type GroupMsg,
} from '../net/groupchat.ts';
import { isLang, LANG, scriptLang, type Lang } from '../shared/langs.ts';
import { latinLang } from '../shared/latin.ts';
import { CATALOG, filesFor, type Stage } from '../shared/catalog.ts';
import { spoken } from '../shared/names.ts';
import { fromRecording, learn, milestone, voiceOf, type Learned } from '../shared/voicebank.ts';
import type { Background, Caps, EngineStatus, LoreInput, Piece, VoiceProfile, Word } from '../shared/types.ts';
import type { ModelState } from '../engine/models.ts';
import { makeT, UI_LANGS, type UiLang } from './i18n.ts';
import type { UpdateState } from '../shared/update.ts';

export interface Settings {
  mic: string;
  spk: string;
  echo: boolean;
  noise: boolean;
  micGain: number;
  volume: number;
  bed: number;
  spatial: boolean;
  aloud: boolean;
  tone: 'auto' | 'casual' | 'polite';
  voiceShare: VoiceShare;
  callVoice: boolean;
  publicRelays: boolean;
  relays: string[];
  turn: { url: string; user: string; pass: string };
  relayOnly: boolean;
  ui: UiLang;
  theme: 'system' | 'light' | 'dark';
  replay: boolean;
  ptt: boolean;
  device: string;
  /** system notifications while the window is not in front */
  notify: boolean;
  /** short sounds for messages and people coming and going */
  sounds: boolean;
  /** closing the window keeps the app reachable in the notification area */
  tray: boolean;
  autoUpdate: boolean;
  /** friends may fetch the standard models from this computer */
  giveModels: 'ask' | 'yes' | 'no';
  /** the voice gets better from ordinary talk; stays on this computer */
  learnVoice: boolean;
  /** the user has decided who may use their voice. A voice that was only learned is shared with nobody before that. */
  voiceAsked: boolean;
  /** has been told that the voice is learned */
  learnTold: boolean;
}
/** How somebody appears everywhere: their picture, or a generated face in their colour. */
export interface Look {
  hue: number;
  av?: string;
  face?: number;
}
export interface Friend extends Look {
  pk: string;
  name: string;
  /** what I call them; only on this computer */
  note?: string;
  bio?: string;
  learning?: Lang[];
  dnd?: boolean;
  ver?: string;
  hears: Lang[];
  state: 'friend' | 'in' | 'out';
  /** this is somebody I know, with a new identity */ was?: string;
  seen?: number;
  room?: boolean;
  /** my notes about us; stay here unless `share` */ lore?: Background;
  share?: boolean;
  /** what they chose to share with me */ got?: Background;
  /** I understand them: play the original */ plain?: boolean;
}
export interface Group {
  secret: string;
  name: string;
  members: ({ pk: string; name: string; lang?: Lang; aka?: string[] } & Look)[];
  at: number;
  lore?: Background;
  av?: string;
  /** when name and picture were last changed, by anybody */
  metaAt?: number;
  mute?: boolean;
}
/** Seen on the group's channel. */
export interface Presence {
  seen: number;
  /** in the voice room until */
  voice: number;
}
export type View = { k: 'home' } | { k: 'dm'; pk: string } | { k: 'group'; secret: string } | { k: 'call' };
export interface Dm {
  id: string;
  mine: boolean;
  text: string;
  at: number;
  state?: 'sending' | 'sent';
  out?: string;
}
export interface Person extends Look {
  id: string;
  name: string;
  ver?: string;
  hears: Lang[];
  caps: Caps;
  muted: boolean;
  stats?: PeerStats;
  volume: number;
  ready: boolean;
  speakingLang?: Lang;
  talking: boolean;
  friend: boolean;
  voice: boolean;
  aka: string[];
  plain?: boolean;
}
export interface ChatMsg {
  id: string;
  who: string;
  name: string;
  hue: number;
  text: string;
  at: number;
  out?: string;
  mine: boolean;
  system?: boolean;
}
export interface Call {
  /** the friend this call belongs to */ with?: string;
  secret: string;
  name: string;
  kind: 'friend' | 'group' | 'room';
  since: number;
  people: Person[];
  lines: Line[];
  chat: ChatMsg[];
  muted: boolean;
  ringing?: string;
  micError?: string;
  full?: boolean;
  /** background of a temporary room; lives as long as the room */ lore?: Background;
  /** lines somebody did not understand: line key -> their names */ huh: Record<string, string[]>;
  /** line key -> a word worth remembering after a correction */ learn: Record<string, string>;
}
export interface State {
  booted: boolean;
  onboarded: boolean;
  me: {
    pk: string;
    code: string;
    name: string;
    hears: Lang[];
    aka: string[];
    bio: string;
    learning: Lang[];
    dnd: boolean;
  } & Look;
  view: View;
  /** group secret -> messages */
  gmsgs: Record<string, GroupMsg[]>;
  /** group secret -> person -> presence */
  live: Record<string, Record<string, Presence>>;
  /** picture hash -> data URL */
  pics: Record<string, string>;
  update: UpdateState;
  /** models being fetched in this round */
  fetching?: string[];
  /** a friend asks for model files */
  wantsModels?: string;
  /** an identity card waiting for its password */
  cardIn?: Extract<CardInfo, { kind: 'identity' }>;
  /** the same identity is in use on another computer, which took over later */
  elsewhere?: boolean;
  /** models unloaded while the app waits in the background */
  asleep?: boolean;
  set: Settings;
  friends: Friend[];
  groups: Group[];
  dms: Record<string, Dm[]>;
  unread: Record<string, number>;
  engine?: EngineStatus;
  models: ModelState[];
  freeDisk: number;
  modelsDir: string;
  relays: RelayState[];
  call?: Call;
  incoming?: { from: string; secret: string; name: string; at: number };
  voice?: { id: string; /** sentences learned from */ n: number; /** only learned, never recorded */ only: boolean };
  toast?: { text: string; kind: 'info' | 'bad'; n: number };
  invite?: { secret: string; name: string };
  info?: Awaited<ReturnType<typeof jt.info>>;
  busy?: string;
}

const NO: Caps = { hear: false, translate: false, speak: false, power: 0 };
const DEF: Settings = {
  mic: 'default',
  spk: 'default',
  echo: true,
  noise: true,
  micGain: 1,
  volume: 1,
  bed: 0.12,
  spatial: true,
  aloud: true,
  tone: 'auto',
  voiceShare: 'all',
  callVoice: false,
  publicRelays: true,
  relays: [],
  turn: { url: '', user: '', pass: '' },
  relayOnly: false,
  ui: 'zh',
  theme: 'system',
  replay: true,
  ptt: false,
  device: 'auto',
  notify: true,
  sounds: true,
  tray: true,
  autoUpdate: true,
  giveModels: 'ask',
  learnVoice: true,
  voiceAsked: false,
  learnTold: false,
};
// Everything from the network is untrusted: strip control / bidi characters, clamp numbers, whitelist languages.
const str = (x: unknown, n: number) =>
  typeof x === 'string' ? x.replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, ' ').slice(0, n) : '';
const num = (x: unknown, lo: number, hi: number, d: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
const langs = (x: unknown): Lang[] => (Array.isArray(x) ? [...new Set(x.filter(isLang))] : []);
const akas = (x: unknown): string[] =>
  Array.isArray(x)
    ? x
        .map(a => str(a, 24).trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];
const words = (x: unknown): Word[] =>
  Array.isArray(x)
    ? x
        .slice(0, 80)
        .map((w: any) => ({
          w: str(w?.w, 40).trim(),
          aka: (Array.isArray(w?.aka) ? w.aka : [])
            .map((a: unknown) => str(a, 60).trim())
            .filter(Boolean)
            .slice(0, 5),
        }))
        .filter(w => w.w)
    : [];
const background = (x: any): Background | undefined =>
  x && typeof x === 'object'
    ? { about: str(x.about, 500), words: words(x.words), at: num(x.at, 0, Date.now() + 6e4, 0) }
    : undefined;
const caps = (c: any): Caps => ({
  hear: !!c?.hear,
  translate: !!c?.translate,
  speak: !!c?.speak,
  ...(Array.isArray(c?.writes) ? { writes: langs(c.writes) } : {}),
  ...(Array.isArray(c?.says) ? { says: langs(c.says) } : {}),
  power: num(c?.power, 0, 4, 0),
});
const pic = (x: unknown) => (isPicture(x) ? x : undefined);
/** Negative when `a` is the older version. */
export const versionCmp = (a: string, b: string) => {
  const [x, y] = [a, b].map(v => v.split(/[.-]/).map(n => parseInt(n) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
const GROUP_BEAT = 60e3;
const MOVED = 25052;
const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478'];
const hueOf = (pk: string) => parseInt(pk.slice(0, 6), 16) % 360;
const uiFrom = (l: string): UiLang => UI_LANGS.find(([c]) => l.toLowerCase().startsWith(c))?.[0] ?? 'en';

/** The one stretch that differs between two versions of a sentence, if it looks like a word: "那个分明" -> "那个风评" gives "风评". */
export function corrected(a: string, b: string): string | undefined {
  let i = 0,
    j = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  if (/\p{Script=Latin}/u.test(b[i] ?? '')) {
    while (i > 0 && /[\p{L}'’]/u.test(b[i - 1])) i--;
    while (j > 0 && /[\p{L}'’]/u.test(b[b.length - j])) j--;
  }
  const w = b.slice(i, b.length - j).replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '');
  return [...w].length >= 2 && [...w].length <= 16 && !/[，。！？,.!?]/.test(w) && w.split(' ').length <= 3
    ? w
    : undefined;
}

const clean = (s: string) => s.replace(/[\u0000-\u0009\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ');
/** A profile card from the network. Versions before 0.2.1 send only name, colour and languages. */
function readCard(from: string, d: any) {
  return {
    name: str(d.name, 32),
    hue: num(d.hue, 0, 360, hueOf(from)),
    hears: langs(d.hears),
    av: pic(d.av),
    face: Number.isInteger(d.face) ? num(d.face, 0, 999, 0) : undefined,
    bio: str(d.bio, 160) || undefined,
    learning: langs(d.learning),
    dnd: !!d.dnd,
    ver: typeof d.ver === 'string' && /^\d+\.\d+\.\d+/.test(d.ver) ? str(d.ver, 20) : undefined,
  };
}

export class App {
  state: State;
  readonly ai = new EngineClient();
  mixer!: Mixer;
  metrics: { who: string; firstAudioMs: number; translateMs: number; at: number }[] = [];
  private subs = new Set<() => void>();
  private signal!: Signal;
  private mesh?: Mesh;
  private talk?: Interpreter;
  private sk!: Uint8Array;
  private voice?: VoiceProfile;
  private caps: Caps = NO;
  private clips?: ClipReceiver;
  private senders = new Map<string, ClipSender>();
  private marks = new Map<string, { a: number; b?: number }>();
  private lastLang = new Map<string, Lang>();
  private listening = new Set<string>();
  private callVoiceOk = new Set<string>();
  private callVoiceBusy = new Set<string>();
  private pttDown = false;
  private ringTimer?: any;
  private pictures!: Pictures;
  private sleepTimer?: any;
  constructor() {
    this.state = {
      booted: false,
      onboarded: false,
      me: { pk: '', code: '', name: '', hue: 200, hears: ['zh'], aka: [], bio: '', learning: [], dnd: false },
      view: { k: 'home' },
      gmsgs: {},
      live: {},
      pics: {},
      update: { state: 'idle' },
      set: DEF,
      friends: [],
      groups: [],
      dms: {},
      unread: {},
      models: CATALOG.map(m => ({ id: m.id, have: 0, bytes: m.bytes, status: 'missing' as const })),
      freeDisk: 0,
      modelsDir: '',
      relays: [],
    };
  }
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => {
      this.subs.delete(f);
    };
  };
  get = () => this.state;
  private up(p: Partial<State>) {
    this.state = { ...this.state, ...p };
    for (const f of this.subs) f();
  }
  toast(text: string, kind: 'info' | 'bad' = 'info') {
    const n = Date.now() + Math.random();
    this.up({ toast: { text, kind, n } });
    setTimeout(() => {
      if (this.state.toast?.n === n) this.up({ toast: undefined });
    }, 5000);
  }

  // ---- start-up -------------------------------------------------------------------------------------------------------
  async boot() {
    const [db, info, pics] = await Promise.all([jt.load(), jt.info(), jt.pictures()]);
    this.sk = typeof db.sk === 'string' ? hexToBytes(db.sk) : generateSecretKey();
    if (!db.sk) await jt.save('sk', bytesToHex(this.sk));
    const pk = getPublicKey(this.sk);
    this.voice = db.voice?.v === 2 ? db.voice : undefined;
    // a voice recorded with an earlier version is where learning starts
    this.learned = db.learned ?? (this.voice ? fromRecording(this.voice.spk) : undefined);
    this.here =
      typeof db.here?.id === 'string'
        ? { id: db.here.id, since: +db.here.since || 0 }
        : { id: token(10), since: Date.now() };
    if (!db.here) void jt.save('here', this.here);
    if (typeof db.formerly === 'string') this.former = App.moved(hexToBytes(db.formerly), pk);
    const set: Settings = {
      ...DEF,
      ui: uiFrom(info.locale),
      ...db.settings,
      turn: { ...DEF.turn, ...db.settings?.turn },
    };
    this.mixer = new Mixer();
    this.mixer.bed = set.bed;
    this.mixer.spatial = set.spatial;
    this.mixer.setMaster(set.volume);
    void this.mixer.setOutput(set.spk);
    this.up({
      booted: true,
      onboarded: !!db.onboarded,
      info,
      set,
      me: {
        pk,
        code: friendCode(pk),
        name: db.name ?? '',
        hue: db.hue ?? hueOf(pk),
        hears: langs(db.hears).length ? langs(db.hears) : [set.ui],
        aka: akas(db.aka),
        av: pic(db.av),
        face: db.face,
        bio: str(db.bio, 160),
        learning: langs(db.learning),
        dnd: !!db.dnd,
      },
      gmsgs: db.gmsgs ?? {},
      pics: Object.fromEntries(Object.entries(pics).map(([h, b]) => [h, 'data:image/webp;base64,' + b])),
      friends: (db.friends ?? []).filter((f: any) => isPk(f?.pk)),
      groups: db.groups ?? [],
      dms: db.dms ?? {},
      voice: this.voiceInfo(),
      invite: info.link ? parseInvite(info.link) : undefined,
    });
    if (info.link) jt.linkTaken();
    this.pictures = new Pictures({
      send: (to, m) => {
        if (!this.mesh?.send(to, m)) this.signal.send(to, m, 20e3);
      },
      has: h => !!this.state.pics[h],
      load: async h => {
        const u = this.state.pics[h];
        return u ? fromB64(u.slice(u.indexOf(',') + 1)) : undefined;
      },
      save: (h, b) => this.keepPicture(h, b),
      trusted: id =>
        this.friend(id)?.state === 'friend' ||
        !!this.state.call?.people.some(p => p.id === id) ||
        this.state.groups.some(g => g.members.some(m => m.pk === id)),
      member: p => typeof p === 'string' && this.state.groups.some(g => groupProof(g.secret) === p),
      offers: (_id, h) => h === this.state.me.av || this.state.groups.some(g => g.av === h),
    });
    this.bindShare();
    this.signal = new Signal(this.sk, this.relayUrls());
    this.signal.onMessage = m => {
      try {
        this.onSignal(m);
      } catch (e) {
        console.warn(e);
      }
    };
    this.signal.onState = relays => this.up({ relays });
    this.up({ relays: this.signal.states() });
    for (const g of this.state.groups) this.signal.enter(g.secret);
    void jt.keepPictures(this.picturesInUse());
    jt.onUpdate(update => this.up({ update }));
    jt.onHidden(h => this.background(h));
    jt.onDnd(dnd => this.setProfile({ dnd }));
    window.addEventListener('focus', () => this.seen());
    jt.setBackground({ tray: set.tray, ui: set.ui, dnd: this.state.me.dnd });
    jt.autoUpdate(set.autoUpdate);
    jt.onLink(l => {
      const i = parseInvite(l);
      jt.linkTaken();
      if (i) this.up({ invite: i });
    });
    this.ai.on('status', s => {
      this.up({ engine: s });
      void this.refreshCaps();
    });
    this.ai.on('model', m => this.up({ models: this.state.models.map(x => (x.id === m.id ? m : x)) }));
    this.ai.on('fault', f => console.warn('engine:', f));
    this.ai.on('link', () => void this.engineLinked());
    this.bindSpeech();
    setInterval(() => this.presence(false), 40e3);
    for (const ms of [900, 5000]) setTimeout(() => this.claim(), ms);
    setInterval(() => this.claim(), 45e3);
    setInterval(() => this.expire(), 15e3);
    setTimeout(() => this.presence(true), 1500);
    setTimeout(() => this.presence(true), 6000);
    for (const ms of [2000, 7000]) setTimeout(() => this.beat(true), ms);
    setInterval(() => this.beat(false), GROUP_BEAT);
    navigator.mediaDevices.addEventListener('devicechange', () => {
      if (this.state.call?.micError) void this.mic();
    });
  }
  private async engineLinked() {
    this.world = false;
    const m = await this.ai.models();
    this.up({ models: m.list, freeDisk: m.free, modelsDir: m.dir });
    const p = (await jt.load()).probe;
    if (p) await this.ai.call('setProbe', { probe: p });
    await this.startEngine();
  }
  async startEngine() {
    this.up({ busy: 'engine' });
    const st = await this.ai.start().catch(() => undefined);
    this.up({ busy: undefined, ...(st ? { engine: st } : {}) });
    await this.refreshCaps();
    if (
      st &&
      st.hear === 'ready' &&
      st.translate === 'ready' &&
      (!st.probe || (st.speak === 'ready' && !st.probe.voiceRtf))
    )
      await this.probe();
    void this.pushLore();
    if (this.state.call) this.restartStreams();
    else void this.catchUp();
  }
  async probe() {
    this.up({ busy: 'probe' });
    try {
      await jt.save('probe', await this.ai.probe());
    } catch {
      /* engine restarting */
    } finally {
      this.up({ busy: undefined });
    }
    await this.refreshCaps();
  }
  private async refreshCaps() {
    const c = await this.ai.caps().catch(() => NO);
    if (JSON.stringify(c) === JSON.stringify(this.caps)) return;
    const had = this.caps.hear;
    this.caps = c;
    this.syncSelf();
    this.mesh?.sendAll(this.card());
    this.syncWorld();
    for (const p of this.state.call?.people ?? []) this.refreshForeign(p.id);
    if (this.state.call && c.hear !== had) this.restartStreams();
  }
  private relayUrls() {
    const s = this.state.set;
    return [...s.relays, ...(s.publicRelays || !s.relays.length ? DEFAULT_RELAYS : [])];
  }
  private voiceInfo() {
    return this.voice
      ? { id: this.voice.id, n: this.learned?.n ?? 0, only: !!this.learned && !this.learned.rec }
      : undefined;
  }
  setProfile(
    p: Partial<Pick<State['me'], 'name' | 'hue' | 'hears' | 'aka' | 'av' | 'face' | 'bio' | 'learning' | 'dnd'>>,
  ) {
    this.up({ me: { ...this.state.me, ...p } });
    for (const k of Object.keys(p) as (keyof typeof p)[]) void jt.save(k, p[k] ?? null);
    void jt.save('profileAt', Date.now());
    if (p.dnd !== undefined) jt.setBackground({ dnd: p.dnd });
    this.announceSoon();
    this.syncSelf();
    this.mesh?.sendAll(this.card());
    this.loreSoon();
    if (p.hears && this.state.call) {
      this.ai.closeStream('self');
      this.openSelf();
    }
    for (const x of this.state.call?.people ?? []) this.refreshForeign(x.id);
  }
  finishOnboarding() {
    this.up({ onboarded: true });
    void jt.save('onboarded', true);
    this.setSetting({ learnTold: true }); // setting up has just explained it
    this.presence(true);
    this.beat(true);
  }
  setSetting(p: Partial<Settings>) {
    const set = { ...this.state.set, ...p };
    this.up({ set });
    void jt.save('settings', set);
    if (p.tray !== undefined || p.ui) jt.setBackground({ tray: set.tray, ui: set.ui });
    if (p.autoUpdate !== undefined) jt.autoUpdate(p.autoUpdate);
    const m = this.mixer,
      live = !!this.state.call;
    if (p.bed !== undefined) m.setBed(p.bed);
    if (p.spatial !== undefined) m.setSpatial(p.spatial);
    if (p.volume !== undefined) m.setMaster(p.volume);
    if (p.spk !== undefined) void m.setOutput(p.spk);
    if (this.talk) {
      this.talk.tone = set.tone;
      this.talk.speakAloud = set.aloud;
    }
    if (p.aloud !== undefined)
      for (const x of this.state.call?.people ?? []) {
        if (!p.aloud) m.hush(x.id);
        this.refreshForeign(x.id);
      }
    if (p.relays || p.publicRelays !== undefined) this.signal.setRelays(this.relayUrls());
    if (p.voiceShare !== undefined || p.callVoice !== undefined || p.voiceAsked !== undefined) {
      this.syncSelf();
      this.mesh?.sendAll(this.card());
      this.shareVoice();
    }
    if (live && (p.mic !== undefined || p.echo !== undefined || p.noise !== undefined || p.micGain !== undefined))
      void this.mic();
    if (p.ptt !== undefined && live) this.setMuted(p.ptt);
    if (p.device !== undefined) {
      jt.setDevice(p.device);
      this.up({ busy: 'engine' });
      void this.ai
        .call('device', { device: p.device === 'auto' || p.device === 'cpu' ? p.device : +p.device })
        .then(() => this.probe())
        .catch(() => {})
        .finally(() => this.up({ busy: undefined }));
    }
  }
  /** Recognition comes in two sizes; below 7 GB of graphics memory the small one leaves room for the rest, and without a graphics card it keeps up. */
  get lite() {
    const g = this.state.engine?.gpus;
    return (!!g && !g.some(x => !x.integrated && x.totalMB >= 7000)) || this.state.set.device === 'cpu';
  }
  stageReady(g: Stage) {
    const ok = (lite: boolean) =>
      filesFor([g], lite).every(m => this.state.models.find(x => x.id === m.id)?.status === 'ready');
    return ok(false) || ok(true);
  }
  /** Set up by an earlier version whose recogniser has since been replaced. */
  get outdated() {
    return this.state.onboarded && this.stageReady('translate') && !this.stageReady('hear');
  }
  async download(stages: Stage[]) {
    const st = (id: string) => this.state.models.find(x => x.id === id);
    const todo = filesFor(stages, this.lite).filter(m => st(m.id)?.status !== 'ready');
    const need = todo.reduce((n, m) => n + m.bytes - (st(m.id)?.have ?? 0), 0),
      free = (await this.ai.models()).free;
    if (free < need + 300e6) throw new Error('disk-full:' + Math.ceil((need + 300e6 - free) / 1e6));
    let bad: Error | undefined;
    const q = [...todo];
    this.up({ fetching: [...new Set([...(this.state.fetching ?? []), ...todo.map(m => m.id)])] });
    const ask = [setTimeout(() => this.askFriends(), 7000), setInterval(() => this.askFriends(), 30e3)] as const;
    await Promise.all(
      [0, 1].map(async () => {
        for (let m; (m = q.shift());) {
          await this.ai.call('download', { id: m.id }).catch(e => {
            bad ??= e;
          });
          // hearing and translating start as soon as they can, while the voice is still on its way
          if (q.length && !this.state.engine?.pids.length && this.stageReady('hear') && this.stageReady('translate'))
            void this.startEngine();
        }
      }),
    ).finally(() => {
      clearTimeout(ask[0]);
      clearInterval(ask[1]);
      this.share.stop();
      this.up({ fetching: undefined });
    });
    if (bad) throw bad;
    if (filesFor(stages, this.lite).every(m => st(m.id)?.status === 'ready')) await this.startEngine();
  }
  // ---- models from friends ------------------------------------------------------------------------------------------------
  private share!: ModelShare;
  private declined = new Set<string>();
  private allow?: () => void;
  private bindShare() {
    const needs = new Map<number, AbortController>();
    this.share = new ModelShare({
      send: (to, m) => this.signal.send(to, m, 20e3),
      ice: () => [{ urls: STUN }],
      have: () => this.ai.call<string[]>('shareable'),
      read: (h, a, b) => this.ai.call('readShared', { h, a, b }),
      busy: () => !!this.state.call || this.state.set.relayOnly,
      allowed: (from, later) => {
        const g = this.state.set.giveModels;
        if (g === 'ask' && !this.declined.has(from) && !this.state.wantsModels) {
          this.allow = later;
          this.up({ wantsModels: from });
        }
        return g === 'yes';
      },
      found: (id, ids) => void this.ai.call('friendHas', { id, ids }).catch(() => {}),
      lost: id => void this.ai.call('friendGone', { id }).catch(() => {}),
    });
    this.ai.on('needless', ({ r }) => needs.get(r)?.abort());
    this.ai.on('need', async ({ r, id, sha, from, to }) => {
      const ac = new AbortController();
      needs.set(r, ac);
      try {
        for await (const b of this.share.read(id, sha, from, to, ac.signal)) void this.ai.call('feed', { r, b });
        void this.ai.call('feed', { r, end: true });
      } catch (e) {
        void this.ai.call('feed', { r, e: String((e as Error).message) }).catch(() => {});
      } finally {
        needs.delete(r);
      }
    });
  }
  answerModels(yes: boolean) {
    const from = this.state.wantsModels;
    this.up({ wantsModels: undefined });
    if (yes) {
      this.setSetting({ giveModels: 'yes' });
      this.allow?.();
    } else if (from) this.declined.add(from);
    this.allow = undefined;
  }
  /** The public sites are slow or unreachable: see whether a friend who is online has the same files. */
  private askFriends() {
    const s = this.state,
      open = s.models.filter(m => s.fetching?.includes(m.id) && m.status !== 'ready'),
      bps = open.reduce((n, m) => n + (m.bps ?? 0), 0),
      left = open.reduce((n, m) => n + m.bytes - m.have, 0);
    if (!open.length || s.call || s.set.relayOnly || (bps > 0 && left / bps < 60) || bps > 12e6) return;
    this.share.ask(
      s.friends.filter(f => f.state === 'friend' && this.online(f.pk)).map(f => f.pk),
      open.map(m => CATALOG.find(x => x.id === m.id)!.sha256),
    );
  }
  cancelDownloads() {
    for (const m of this.state.models)
      if (m.status === 'downloading' || m.status === 'verifying') void this.ai.call('cancelDownload', { id: m.id });
  }
  async removeStage(s: Stage) {
    await this.ai.call('stop');
    for (const m of CATALOG.filter(x => x.stage === s)) await this.ai.call('removeModel', { id: m.id });
    await this.startEngine();
  }
  async importModels() {
    const f = await jt.pickModel();
    let n = 0;
    for (const p of f) if (await this.ai.call('importModel', { path: p }).catch(() => undefined)) n++;
    if (n) await this.startEngine();
    return { n, of: f.length };
  }

  // ---- my voice ---------------------------------------------------------------------------------------------------------
  async enrol(pcm: Float32Array) {
    const r = await this.ai.enrol(pcm, this.state.me.hears);
    this.voice = r.profile;
    this.learned = fromRecording(r.profile.spk);
    await Promise.all([jt.save('voice', r.profile), jt.save('learned', this.learned)]);
    this.up({ voice: this.voiceInfo() });
    this.syncSelf();
    this.shareVoice();
    return r;
  }
  private learned?: Learned;
  private learnSave?: any;
  /** May others have a description of my voice? Only after recording one on purpose or answering the question; learning it is no permission to pass it on. */
  private voiceOpen() {
    const s = this.state.set;
    return s.voiceShare === 'all' && (!!this.learned?.rec || s.voiceAsked);
  }
  /** One of my sentences in a call. Costs nothing: its description was made anyway. */
  private learnFrom(p: Piece) {
    if (!this.state.set.learnVoice || !p.spk || p.nonverbal) return;
    // without a voice to compare with, sound from the loudspeakers could pass for me
    if (!this.learned?.w && Object.values(this.state.call?.people ?? []).some(x => this.mixer.backlog(x.id) > 0))
      return;
    const had = this.learned,
      next = learn(had, { spk: p.spk, sec: (p.endMs - p.startMs) / 1000, conf: p.conf, mood: p.mood });
    if (next === had) return;
    this.learned = next;
    clearTimeout(this.learnSave);
    this.learnSave = setTimeout(() => {
      void jt.save('learned', this.learned ?? null);
      if (this.voice) void jt.save('voice', this.voice);
    }, 4000);
    const spk = voiceOf(next);
    if (!spk || next!.n === had?.n) return;
    this.voice = { v: 2, id: this.voice?.id ?? 'v' + token(12), spk };
    this.up({ voice: this.voiceInfo() });
    this.syncSelf();
    if (milestone(next!.n)) this.shareVoice();
  }
  async previewVoice(lang: Lang, text: string) {
    if (!this.voice) return;
    const clip = 'pv' + Date.now();
    await this.mixer.ctx.resume();
    await this.ai.speak({ id: clip, text, lang, voice: this.voice }, p => this.mixer.play('~preview', clip, p));
    this.mixer.play('~preview', clip, null);
  }
  async deleteVoice() {
    this.voice = this.learned = undefined;
    await Promise.all([jt.save('voice', null), jt.save('learned', null)]);
    this.up({ voice: undefined });
    this.setSetting({ voiceAsked: false }); // a new voice is a new question
    this.syncSelf();
    this.shareVoice();
  }
  /** Sends my voice profile, or an explicit withdrawal that makes receivers erase it. */
  private shareVoice(to?: string) {
    const p = this.voice && this.voiceOpen() ? this.voice : null;
    for (const id of to ? [to] : (this.mesh?.ids() ?? [])) this.mesh?.send(id, { t: 'voice', p });
  }

  // ---- friends ------------------------------------------------------------------------------------------------------------
  private saveFriends(friends: Friend[]) {
    this.up({ friends });
    void jt.save(
      'friends',
      friends.map(({ seen: _s, room: _r, ...f }) => f),
    );
  }
  private meCard() {
    const m = this.state.me;
    return {
      name: m.name,
      hue: m.hue,
      hears: m.hears,
      av: m.av ?? '',
      face: m.face,
      bio: m.bio,
      learning: m.learning,
      dnd: m.dnd,
      ver: this.state.info?.version,
    };
  }
  private announceTimer?: any;
  /** Tells friends and groups about a changed profile, once, when the typing has stopped. */
  private announceSoon() {
    clearTimeout(this.announceTimer);
    this.announceTimer = setTimeout(() => {
      this.presence(false);
      this.beat(false);
    }, 1200);
  }
  /** The name I know somebody by: my own note first. */
  nameOf(pk: string): string {
    if (pk === this.state.me.pk) return this.state.me.name;
    const f = this.friend(pk);
    return (
      f?.note ||
      this.state.call?.people.find(p => p.id === pk && p.ready)?.name ||
      f?.name ||
      this.member(pk)?.name ||
      '…'
    );
  }
  private member(pk: string) {
    for (const g of this.state.groups) {
      const m = g.members.find(x => x.pk === pk);
      if (m) return m;
    }
    return undefined;
  }
  look(pk: string): Look & { pk: string; name: string } {
    const x: Look | undefined =
      pk === this.state.me.pk
        ? this.state.me
        : (this.state.call?.people.find(p => p.id === pk && p.ready) ?? this.friend(pk) ?? this.member(pk));
    return { pk, name: this.nameOf(pk), hue: x?.hue ?? hueOf(pk), av: x?.av, face: x?.face };
  }

  // ---- pictures -----------------------------------------------------------------------------------------------------------
  private keepPicture(h: string, b: Uint8Array) {
    const s = toB64(b);
    this.up({ pics: { ...this.state.pics, [h]: 'data:image/webp;base64,' + s } });
    void jt.savePicture(h, s);
  }
  private picturesInUse() {
    const s = this.state;
    return [s.me, ...s.friends, ...s.groups, ...s.groups.flatMap(g => g.members)].flatMap(x => (x.av ? [x.av] : []));
  }
  setPicture(b: Uint8Array | undefined) {
    const av = b && pictureHash(b);
    if (b && av) this.keepPicture(av, b);
    this.setProfile({ av });
  }
  friend(pk: string) {
    return this.state.friends.find(f => f.pk === pk);
  }
  private patchFriend(pk: string, p: Partial<Friend>, persist = false) {
    const l = this.state.friends.map(f => (f.pk === pk ? { ...f, ...p } : f));
    if (persist) this.saveFriends(l);
    else this.up({ friends: l });
  }
  addFriend(code: string): 'ok' | 'bad' | 'self' | 'have' {
    const pk = parseFriendCode(code);
    if (!pk) return 'bad';
    if (pk === this.state.me.pk) return 'self';
    const f = this.friend(pk);
    if (f?.state === 'friend') return 'have';
    if (f?.state === 'in') {
      this.accept(pk);
      return 'ok';
    }
    if (!f) this.saveFriends([...this.state.friends, { pk, name: '', hue: hueOf(pk), hears: [], state: 'out' }]);
    this.signal.send(pk, { t: 'freq', ...this.meCard() }, 30e3);
    return 'ok';
  }
  accept(pk: string) {
    const was = this.friend(pk)?.was,
      old = was ? this.friend(was) : undefined;
    if (old) {
      // the same person with a new key: what I know about them moves along, the old key is no friend any more
      const dms = {
        ...this.state.dms,
        [pk]: [...(this.state.dms[was!] ?? []), ...(this.state.dms[pk] ?? [])].slice(-300),
      };
      delete dms[was!];
      this.up({ dms });
      void jt.save('dms', dms);
      const { note, lore, share, plain } = old;
      this.saveFriends(
        this.state.friends
          .filter(f => f.pk !== was)
          .map(f => (f.pk === pk ? { ...f, note, lore, share, plain, was: undefined } : f)),
      );
    }
    this.patchFriend(pk, { state: 'friend', seen: Date.now() }, true);
    this.signal.send(pk, { t: 'fok', ...this.meCard() }, 30e3);
    this.presence(true);
  }
  setNote(pk: string, note: string) {
    this.patchFriend(pk, { note: note.trim().slice(0, 32) || undefined }, true);
    this.loreSoon();
  }
  removeFriend(pk: string) {
    if (this.state.view.k === 'dm' && this.state.view.pk === pk) this.go({ k: 'home' });
    this.signal.send(pk, { t: 'fdel' }, 30e3);
    this.saveFriends(this.state.friends.filter(f => f.pk !== pk));
    const { [pk]: _gone, ...dms } = this.state.dms;
    this.up({ dms });
    void jt.save('dms', dms);
  }
  private presence(ask: boolean) {
    if (!this.state.onboarded) return;
    for (const f of this.state.friends)
      if (f.state === 'friend')
        this.signal.send(f.pk, { t: 'pres', ask, busy: !!this.state.call, ...this.meCard() }, ask ? 10e3 : 0);
      else if (f.state === 'out') this.signal.send(f.pk, { t: 'freq', ...this.meCard(), ...this.former }, 0);
    for (const [pk, l] of Object.entries(this.state.dms))
      if (this.online(pk))
        for (const d of l)
          if (d.mine && d.state === 'sending') this.signal.send(pk, { t: 'dm', id: d.id, text: d.text, at: d.at }, 0);
  }
  online(pk: string) {
    const f = this.friend(pk);
    return !!f?.seen && Date.now() - f.seen < 100e3;
  }
  private expire() {
    if (this.state.incoming && Date.now() - this.state.incoming.at > 45e3) this.up({ incoming: undefined });
    else if (!this.state.call) this.up({});
  }
  sendDm(pk: string, text: string) {
    const t = text.trim().slice(0, 4000);
    if (!t) return;
    const d: Dm = { id: token(12), mine: true, text: t, at: Date.now(), state: 'sending' };
    this.putDm(pk, d);
    this.signal.send(pk, { t: 'dm', id: d.id, text: d.text, at: d.at }, 20e3);
  }
  private putDm(pk: string, d: Dm) {
    const l = this.state.dms[pk] ?? [];
    if (l.some(x => x.id === d.id)) return false;
    const dms = { ...this.state.dms, [pk]: [...l, d].slice(-300) };
    this.up({ dms });
    void jt.save('dms', dms);
    return true;
  }
  private patchDm(pk: string, id: string, p: Partial<Dm>) {
    const l = this.state.dms[pk];
    if (!l) return;
    const dms = { ...this.state.dms, [pk]: l.map(d => (d.id === id ? { ...d, ...p } : d)) };
    this.up({ dms });
    void jt.save('dms', dms);
  }
  /** Opening a conversation marks it read. */
  go(view: View) {
    const id = view.k === 'dm' ? view.pk : view.k === 'group' ? view.secret : '';
    this.up({ view, ...(id && this.state.unread[id] ? { unread: { ...this.state.unread, [id]: 0 } } : {}) });
  }
  private reading(id: string) {
    const v = this.state.view;
    return document.hasFocus() && ((v.k === 'dm' && v.pk === id) || (v.k === 'group' && v.secret === id));
  }
  private count(id: string) {
    if (!this.reading(id)) this.up({ unread: { ...this.state.unread, [id]: (this.state.unread[id] ?? 0) + 1 } });
  }
  /** The window came to the front: what is on screen counts as read. */
  seen() {
    const v = this.state.view;
    if (v.k === 'dm' || v.k === 'group') this.go(v);
  }
  /** Something happened that deserves attention while the window is elsewhere. */
  private notify(title: string, body: string, view: View, av?: string) {
    const s = this.state;
    if (s.me.dnd || document.hasFocus()) return;
    jt.attention();
    if (s.set.sounds && !s.call) this.mixer.chime('message');
    if (!s.set.notify) return;
    const n = new Notification(title, { body: body.slice(0, 160), icon: av && s.pics[av], silent: true });
    n.onclick = () => {
      jt.focus();
      this.go(view);
    };
  }
  private t(k: string, v?: Record<string, string | number>) {
    return makeT(this.state.set.ui)(k, v);
  }

  // ---- waiting in the background --------------------------------------------------------------------------------------------
  /** Out of sight for a few minutes and not in a call: hand the graphics memory back. */
  private background(hidden: boolean) {
    clearTimeout(this.sleepTimer);
    if (!hidden) return void this.wake();
    this.sleepTimer = setTimeout(() => {
      const s = this.state;
      if (s.call || s.incoming || s.busy || !s.engine) return;
      this.up({ asleep: true });
      void this.ai.call('stop').catch(() => {});
    }, this.state.info?.sleepMs ?? 180e3);
  }
  private async wake() {
    clearTimeout(this.sleepTimer);
    if (!this.state.asleep) return;
    this.up({ asleep: false });
    await this.startEngine();
  }
  /** Messages that came in while nothing could translate them. */
  private async catchUp() {
    if (!this.caps.translate) return;
    const recent = Date.now() - 7 * 864e5;
    for (const [pk, l] of Object.entries(this.state.dms)) {
      const todo = l.slice(-30).filter(m => !m.mine && !m.out && m.at > recent && this.foreign(m.text));
      if (todo.length) await this.pushLore({ kind: 'friend', id: pk });
      for (const m of todo) {
        const out = await this.translateText(m.text);
        if (out) this.patchDm(pk, m.id, { out });
      }
    }
    for (const [g, l] of Object.entries(this.state.gmsgs)) {
      const me = this.state.me.pk,
        todo = l.slice(-30).filter(m => m.who !== me && !m.out && m.at > recent && this.foreign(m.text));
      for (const m of todo) await this.translateGroup(g, m);
    }
    if (!this.state.call) await this.pushLore();
  }
  private foreign(text: string): Lang | undefined {
    const l = scriptLang(text) ?? (/[a-z]{2}/i.test(text) ? latinLang(text) : undefined);
    return l && !this.state.me.hears.includes(l) ? l : undefined;
  }
  private async translateText(text: string): Promise<string | undefined> {
    if (!this.foreign(text) || !this.caps.translate) return undefined;
    return this.ai.translate(text, this.state.me.hears[0], {}).catch(() => undefined);
  }

  /** Something written once, such as an introduction, in my language; nothing when I understand it as it is. */
  read(text: string) {
    return this.translateText(text);
  }

  // ---- names, words and background ------------------------------------------------------------------------------------------
  private loreTimer?: any;
  private loreSoon() {
    clearTimeout(this.loreTimer);
    this.loreTimer = setTimeout(() => void this.pushLore(), 150);
  }
  /** The notes that apply to the conversation in front of me, and whom they are shared with. */
  scope(): { kind: 'group' | 'friend' | 'room'; id: string } | undefined {
    const c = this.state.call;
    if (!c) return undefined;
    if (c.kind === 'group' || this.state.groups.some(g => g.secret === c.secret))
      return { kind: 'group', id: c.secret };
    const f = c.with && this.friend(c.with);
    return f ? { kind: 'friend', id: f.pk } : { kind: 'room', id: c.secret };
  }
  loreFor(s: { kind: 'group' | 'friend' | 'room'; id: string } | undefined): Background {
    const b = !s
      ? undefined
      : s.kind === 'group'
        ? this.state.groups.find(g => g.secret === s.id)?.lore
        : s.kind === 'friend'
          ? this.friend(s.id)?.lore
          : this.state.call?.lore;
    return b ?? { about: '', words: [], at: 0 };
  }
  setLore(s: { kind: 'group' | 'friend' | 'room'; id: string }, p: { about?: string; words?: Word[] }) {
    const b: Background = { ...this.loreFor(s), ...p, at: Date.now() };
    this.storeLore(s, b);
    if (s.kind === 'friend') this.shareNotes(s.id);
    else {
      if (this.state.call?.secret === s.id) this.mesh?.sendAll({ t: 'lore', ...b });
      if (s.kind === 'group') this.signal.broadcast(s.id, { t: 'glore', ...b });
    }
  }
  private storeLore(s: { kind: 'group' | 'friend' | 'room'; id: string }, b: Background) {
    if (s.kind === 'group') this.saveGroups(this.state.groups.map(g => (g.secret === s.id ? { ...g, lore: b } : g)));
    else if (s.kind === 'friend') this.patchFriend(s.id, { lore: b }, true);
    else this.patchCall({ lore: b });
    this.loreSoon();
  }
  /** Notes about a friend are mine alone until I decide otherwise; switching off withdraws them. */
  setShare(pk: string, share: boolean) {
    this.patchFriend(pk, { share }, true);
    this.shareNotes(pk);
  }
  private shareNotes(pk: string) {
    const f = this.friend(pk);
    if (f?.state !== 'friend') return;
    const b = f.share ? f.lore : undefined;
    this.signal.send(pk, { t: 'flore', b: b ?? null }, 30e3);
  }
  learn(key: string) {
    const c = this.state.call,
      w = c?.learn[key],
      s = this.scope();
    if (!c || !w || !s) return;
    const { [key]: _x, ...learn } = c.learn;
    this.patchCall({ learn });
    const b = this.loreFor(s);
    if (!b.words.some(x => x.w === w)) this.setLore(s, { words: [...b.words, { w, aka: [] }].slice(-80) });
    this.toast('toast.learned');
  }
  private loreInput(at?: { kind: 'group' | 'friend'; id: string }): LoreInput {
    const c = this.state.call,
      s = at ?? this.scope(),
      b = this.loreFor(s),
      f = s?.kind === 'friend' ? this.friend(s.id) : undefined,
      g = s?.kind === 'group' ? this.state.groups.find(x => x.secret === s.id) : undefined,
      me = this.state.me;
    const people = new Map<string, LoreInput['people'][number]>(),
      add = (id: string, name: string, lang: Lang | undefined, aka: string[] = []) => {
        if (name && name !== '…' && !people.has(id))
          people.set(id, { name, lang: lang ?? scriptLang(name) ?? 'en', aka });
      };
    add(me.pk, me.name, me.hears[0], me.aka);
    for (const p of c?.people ?? []) add(p.id, p.name, p.hears[0], p.aka);
    for (const m of g?.members ?? []) add(m.pk, m.name, m.lang, m.aka);
    for (const x of this.state.friends) if (x.state === 'friend') add(x.pk, x.name, x.hears[0], x.note ? [x.note] : []); // mutual friends get mentioned too
    return {
      people: [...people.values()],
      words: [...b.words, ...(f?.got?.words ?? [])],
      about: [b.about, f?.got?.about].filter(Boolean).join(' '),
      langs: [...new Set([...me.hears, ...(c?.people ?? []).flatMap(p => p.hears), ...(f?.hears ?? [])])],
    };
  }
  /** The extra voice is loaded only while it is my job to speak one of its languages, for myself or for somebody here. */
  private world = false;
  private syncWorld() {
    const far = (l?: Lang) => !!l && !!LANG[l].world,
      all = [...(this.talk?.members.values() ?? [])],
      me = this.state.me.pk,
      on =
        this.stageReady('world') &&
        (this.talk ? all.some(s => duties(me, s, all).some(d => d.audio && far(d.lang))) : far(this.state.me.hears[0]));
    if (on === this.world) return;
    this.world = on;
    void this.ai
      .call('world', { on })
      .then(() => this.refreshCaps())
      .catch(() => {});
  }
  private async pushLore(at?: { kind: 'group' | 'friend'; id: string }) {
    this.syncWorld();
    await this.ai.call('lore', this.loreInput(at)).catch(() => {});
  }

  // ---- one identity, several computers ---------------------------------------------------------------------------------------
  // Two computers that answer with the same key would throw each other out of calls and take turns in showing different profiles. So only one is in use:
  // whichever was taken into use last. They find out by themselves, over the same encrypted messages as everything else; no server keeps a list.
  private here = { id: '', since: 0 };
  private there = 0;
  private claim() {
    if (this.state.onboarded && !this.state.elsewhere)
      this.signal.send(this.state.me.pk, { t: 'dev', id: this.here.id, since: this.here.since }, 0);
  }
  private onSelf(d: any) {
    if (d?.t !== 'dev' || typeof d.id !== 'string' || d.id === this.here.id || this.state.elsewhere) return;
    const since = num(d.since, 0, Number.MAX_SAFE_INTEGER, 0);
    if (since > this.here.since || (since === this.here.since && d.id > this.here.id)) {
      this.there = since;
      this.hangup();
      this.up({ elsewhere: true, incoming: undefined });
      this.share.stop();
      this.signal.close();
      void this.ai.call('stop').catch(() => {});
    } else this.claim();
  }
  /** A card was chosen or dropped: a name card adds a friend, an identity card asks for its password. */
  gotCard(c: CardInfo | { error: string } | undefined) {
    if (c && 'error' in c) return this.toast('card.e.' + c.error, 'bad');
    if (c?.kind === 'name') {
      this.toast('add.' + this.addFriend(c.code));
      return;
    }
    this.up({ cardIn: c });
  }
  /** Use this computer from now on. */
  async useHere() {
    await jt.save('here', { id: this.here.id, since: Math.max(Date.now(), this.there + 1) });
    await jt.reload();
  }
  /** My key is known to somebody else: take a new one. Friends are told, signed with the old key, and decide themselves. */
  async renew() {
    this.hangup();
    await jt.cardRenew(bytesToHex(generateSecretKey()));
  }
  /** Says in every request to old friends who I was. */
  private former?: { was: string; proof: string };
  private static moved(sk: Uint8Array, to: string) {
    const e = finalizeEvent(
      { kind: MOVED, created_at: Math.floor(Date.now() / 1000), tags: [['p', to]], content: 'moved' },
      sk,
    );
    return { was: e.pubkey, proof: JSON.stringify(e) };
  }
  private cameFrom(from: string, d: any): string | undefined {
    try {
      const e = JSON.parse(str(d.proof, 2000));
      return e.kind === MOVED && e.pubkey === d.was && e.tags[0]?.[1] === from && verifyEvent(e) ? e.pubkey : undefined;
    } catch {
      return undefined;
    }
  }

  // ---- signalling ---------------------------------------------------------------------------------------------------------
  private onSignal({ from, data: d, room }: Envelope) {
    if (!d || typeof d !== 'object') return;
    if (from === this.state.me.pk) return this.onSelf(d);
    if (room) this.onGroup(from, d, room);
    if (this.mesh?.handle(from, d, room)) return;
    if (room) return;
    if (this.pictures.handle(from, d)) return;
    if (this.share.handle(from, d, this.friend(from)?.state === 'friend')) return;
    const f = this.friend(from),
      card = readCard(from, d),
      isFriend = f?.state === 'friend';
    if (isFriend || f?.state === 'out') this.pictures.want(from, card.av);
    switch (d.t) {
      case 'freq':
        if (isFriend) {
          this.signal.send(from, { t: 'fok', ...this.meCard() });
          this.patchFriend(from, { ...card, seen: Date.now() }, true);
        } else if (f?.state === 'out') {
          this.patchFriend(from, { ...card, state: 'friend', seen: Date.now() }, true);
          this.signal.send(from, { t: 'fok', ...this.meCard() });
        } else if (!f && this.state.friends.filter(x => x.state === 'in').length < 30) {
          const was = this.cameFrom(from, d);
          this.saveFriends([
            ...this.state.friends,
            { pk: from, ...card, state: 'in', ...(was && this.friend(was)?.state === 'friend' ? { was } : {}) },
          ]);
          this.notify(card.name, this.t('n.friend'), { k: 'home' });
        }
        break;
      case 'fok':
        if (f?.state === 'out') {
          this.patchFriend(from, { ...card, state: 'friend', seen: Date.now() }, true);
          this.presence(true);
        }
        break;
      case 'fdel':
        if (f) this.saveFriends(this.state.friends.filter(x => x.pk !== from));
        break;
      case 'pres':
        if (f && isFriend) {
          const changed = (Object.keys(card) as (keyof typeof card)[]).some(
              k => JSON.stringify(f[k] ?? null) !== JSON.stringify(card[k] ?? null),
            ),
            wasOff = !this.online(from);
          this.patchFriend(from, { ...card, seen: Date.now(), room: !!d.busy }, changed);
          if (d.ask) this.signal.send(from, { t: 'pres', busy: !!this.state.call, ...this.meCard() }, 0);
          if (wasOff) setTimeout(() => this.presence(false), 300);
        }
        break;
      case 'dm':
        if (isFriend && typeof d.text === 'string' && typeof d.id === 'string') {
          this.signal.send(from, { t: 'dmok', id: d.id });
          const m: Dm = {
            id: str(d.id, 20),
            mine: false,
            text: str(d.text, 4000),
            at: num(d.at, 0, Date.now() + 6e4, Date.now()),
          };
          if (this.putDm(from, m)) {
            this.count(from);
            this.notify(this.nameOf(from), m.text, { k: 'dm', pk: from }, f.av);
            void (this.state.call ? Promise.resolve() : this.pushLore({ kind: 'friend', id: from }))
              .then(() => this.translateText(m.text))
              .then(out => {
                if (out) this.patchDm(from, m.id, { out });
              });
          }
        }
        break;
      case 'dmok':
        this.patchDm(from, str(d.id, 20), { state: 'sent' });
        break;
      case 'ring':
        if (!isFriend || typeof d.secret !== 'string' || !parseInvite(d.secret)) break;
        if (this.state.me.dnd) this.signal.send(from, { t: 'nope', secret: d.secret, busy: 1 });
        else if (this.state.call) {
          if (this.state.call.secret !== d.secret) this.signal.send(from, { t: 'nope', secret: d.secret, busy: 1 });
        } else if (!this.state.incoming || this.state.incoming.from === from) {
          if (!this.state.incoming) {
            this.notify(this.nameOf(from), this.t('n.call'), this.state.view, f.av);
            void this.wake();
          }
          this.up({ incoming: { from, secret: d.secret, name: str(d.room, 40), at: Date.now() } });
        }
        break;
      case 'unring':
        if (this.state.incoming?.from === from) this.up({ incoming: undefined });
        break;
      case 'nope':
        if (this.state.call?.ringing === from && this.state.call.secret === d.secret) {
          clearInterval(this.ringTimer);
          this.patchCall({ ringing: undefined });
          this.toast(d.busy ? 'toast.busy' : 'toast.declined');
        }
        break;
      case 'flore':
        if (isFriend) {
          this.patchFriend(from, { got: background(d.b) }, true);
          this.loreSoon();
        }
        break;
      case 'gsync': {
        const g = this.state.groups.find(x => groupProof(x.secret) === d.g);
        if (!g) break;
        if (Array.isArray(d.m)) this.addGroup(g.secret, d.m.slice(0, 80));
        this.takeMeta(from, g, d.meta);
        const b = background(d.lore);
        if (b && b.at > (g.lore?.at ?? 0)) this.storeLore({ kind: 'group', id: g.secret }, b);
        break;
      }
      case 'glore': {
        // 0.2.0 sends this from friend to friend; newer versions use the group's channel
        const b = background(d),
          g = this.state.groups.find(x => x.secret === d.secret);
        if (isFriend && b && g && b.at > (g.lore?.at ?? 0)) this.storeLore({ kind: 'group', id: g.secret }, b);
        break;
      }
      case 'group':
        if (
          isFriend &&
          typeof d.secret === 'string' &&
          parseInvite(d.secret) &&
          !this.state.groups.some(g => g.secret === d.secret)
        ) {
          const label = str(d.label, 40) || 'Group';
          this.addToGroups({
            secret: d.secret,
            name: label,
            members: [{ pk: from, name: f.name, hue: f.hue, av: f.av, face: f.face }],
            at: Date.now(),
          });
          this.notify(label, this.t('toast.group'), { k: 'group', secret: d.secret });
          this.toast('toast.group');
        }
        break;
    }
  }
  private saveGroups(groups: Group[]) {
    this.up({ groups });
    void jt.save('groups', groups);
  }
  createGroup(name: string, pks: string[]) {
    const g: Group = {
      secret: token(20),
      name: name.trim().slice(0, 40),
      at: Date.now(),
      members: pks.map(p => ({ pk: p, name: this.friend(p)?.name ?? '', hue: this.friend(p)?.hue ?? 0 })),
    };
    this.addToGroups(g);
    this.inviteToGroup(g, pks);
    return g;
  }
  private addToGroups(g: Group) {
    this.saveGroups([g, ...this.state.groups]);
    this.signal.enter(g.secret);
    setTimeout(() => this.beat(true, g.secret), 400);
  }
  /** An invitation to a place that stays: keep it, and go there. */
  keepGroup(secret: string, name: string) {
    if (!this.state.groups.some(g => g.secret === secret))
      this.addToGroups({ secret, name: name || 'Group', members: [], at: Date.now() });
    this.up({ invite: undefined });
    this.go({ k: 'group', secret });
  }

  // ---- the group's own channel ----------------------------------------------------------------------------------------------
  // Everybody in a group listens to one encrypted channel: who is around, who is in the voice room, messages, name and picture.
  private beat(ask: boolean, only?: string) {
    if (!this.state.onboarded) return;
    for (const g of this.state.groups)
      if (!only || g.secret === only)
        this.signal.broadcast(g.secret, {
          t: 'ghi',
          ...this.meCard(),
          aka: this.state.me.aka,
          meta: g.metaAt ?? 0,
          lore: g.lore?.at ?? 0,
          ...(ask ? { have: inventory(this.state.gmsgs[g.secret] ?? []) } : {}),
        });
  }
  private onGroup(from: string, d: any, secret: string) {
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g) return;
    const now = Date.now(),
      was = this.state.live[secret]?.[from];
    if (d.t === 'hello' || d.t === 'bye')
      this.setLive(secret, from, { seen: now, voice: d.t === 'hello' ? now + 30e3 : 0 });
    else if (d.t === 'ghi') {
      const c = readCard(from, d);
      this.setLive(secret, from, { seen: now, voice: was?.voice ?? 0 });
      const { name, hue, av, face } = c;
      this.roster(secret, from, { name, hue, av, face, lang: c.hears[0], aka: akas(d.aka) });
      this.pictures.want(from, av, groupProof(secret));
      // also makes up for a picture of the group that did not arrive the first time
      if (d.meta === g.metaAt) this.pictures.want(from, g.av, groupProof(secret));
      this.hand(from, g, d);
      // somebody new here: say who I am, and ask for what I may have missed
      if (!was || now - was.seen > 2 * GROUP_BEAT)
        setTimeout(() => this.beat(Array.isArray(d.have), secret), 500 + Math.random() * 1500);
    } else if (d.t === 'gm') this.addGroup(secret, [d.m], true);
    else if (d.t === 'gmeta') this.takeMeta(from, g, d);
    else if (d.t === 'glore') {
      const b = background(d);
      if (b && b.at > (g.lore?.at ?? 0)) this.storeLore({ kind: 'group', id: secret }, b);
    }
  }
  /** Whoever is out of date gets what they miss; in a large group a few answers are enough. */
  private hand(to: string, g: Group, d: any) {
    const m = Array.isArray(d.have) ? missing(this.state.gmsgs[g.secret] ?? [], d.have) : [],
      meta = (g.metaAt ?? 0) > num(d.meta, 0, 1e15, 0),
      lore = (g.lore?.at ?? 0) > num(d.lore, 0, 1e15, 0);
    if (!(m.length || meta || lore) || Math.random() > 3 / Math.max(3, this.around(g.secret).length)) return;
    const msg = {
      t: 'gsync',
      g: groupProof(g.secret),
      m,
      ...(meta ? { meta: this.metaOf(g) } : {}),
      ...(lore ? { lore: g.lore } : {}),
    };
    setTimeout(() => this.signal.send(to, msg, 15e3), 200 + Math.random() * 900);
  }
  private setLive(secret: string, pk: string, p: Presence) {
    this.up({ live: { ...this.state.live, [secret]: { ...this.state.live[secret], [pk]: p } } });
  }
  /** Who is in the group's voice room right now, without me. */
  inVoice(secret: string): string[] {
    const c = this.state.call;
    if (c?.secret === secret) return c.people.map(p => p.id);
    const now = Date.now();
    return Object.entries(this.state.live[secret] ?? {}).flatMap(([pk, p]) => (p.voice > now ? [pk] : []));
  }
  around(secret: string): string[] {
    const now = Date.now();
    return Object.entries(this.state.live[secret] ?? {}).flatMap(([pk, p]) =>
      now - p.seen < 2.2 * GROUP_BEAT || p.voice > now ? [pk] : [],
    );
  }
  private metaOf(g: Group) {
    return { name: g.name, av: g.av ?? '', at: g.metaAt ?? 0 };
  }
  private takeMeta(from: string, g: Group, m: any) {
    const at = num(m?.at, 0, Date.now() + 6e4, 0);
    if (!m || at <= (g.metaAt ?? 0)) return;
    const name = str(m.name, 40).trim() || g.name,
      av = pic(m.av);
    this.saveGroups(this.state.groups.map(x => (x.secret === g.secret ? { ...x, name, av, metaAt: at } : x)));
    if (this.state.call?.secret === g.secret) this.patchCall({ name });
    this.pictures.want(from, av, groupProof(g.secret));
  }
  /** Name and picture belong to everybody in the group; the latest change wins. Muting is mine alone. */
  setGroup(secret: string, p: { name?: string; picture?: Uint8Array | null; mute?: boolean }) {
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g) return;
    const next: Group = { ...g };
    if (p.mute !== undefined) next.mute = p.mute;
    if (p.name !== undefined) next.name = p.name.trim().slice(0, 40) || g.name;
    if (p.picture !== undefined) {
      next.av = p.picture ? pictureHash(p.picture) : undefined;
      if (p.picture) this.keepPicture(next.av!, p.picture);
    }
    const shared = next.name !== g.name || next.av !== g.av;
    if (shared) next.metaAt = Date.now();
    this.saveGroups(this.state.groups.map(x => (x.secret === secret ? next : x)));
    if (!shared) return;
    if (this.state.call?.secret === secret) this.patchCall({ name: next.name });
    this.signal.broadcast(secret, { t: 'gmeta', ...this.metaOf(next) });
  }
  sendGroup(secret: string, text: string) {
    const t = text.trim();
    if (!t) return;
    const m = signMessage(secret, this.sk, t);
    this.addGroup(secret, [m]);
    this.signal.broadcast(secret, { t: 'gm', m: wire(m) });
    return m;
  }
  private addGroup(secret: string, raw: unknown[], live = false) {
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g) return;
    const me = this.state.me.pk,
      have = this.state.gmsgs[secret] ?? [],
      all = merge(
        have,
        raw.flatMap(x => checkMessage(secret, x) ?? []),
      );
    if (all === have) return;
    const known = new Set(have.map(m => m.id)),
      fresh = all.filter(m => !known.has(m.id));
    this.up({ gmsgs: { ...this.state.gmsgs, [secret]: all } });
    void jt.save('gmsgs', this.state.gmsgs);
    for (const m of fresh) {
      if (this.state.call?.secret === secret)
        this.putChat({ id: m.id.slice(0, 16), who: m.who, text: clean(m.text), at: m.at, mine: m.who === me });
      if (m.who === me) continue;
      this.count(secret);
      void this.translateGroup(secret, m);
    }
    const last = fresh.filter(m => m.who !== me).at(-1);
    if (last && live && !g.mute)
      this.notify(g.name, `${this.nameOf(last.who)}: ${clean(last.text)}`, { k: 'group', secret }, g.av);
  }
  private async translateGroup(secret: string, m: GroupMsg) {
    if (!this.foreign(m.text)) return;
    if (!this.state.call) await this.pushLore({ kind: 'group', id: secret });
    const out = await this.translateText(m.text);
    if (!out) return;
    const l = (this.state.gmsgs[secret] ?? []).map(x => (x.id === m.id ? { ...x, out } : x));
    this.up({ gmsgs: { ...this.state.gmsgs, [secret]: l } });
    void jt.save('gmsgs', this.state.gmsgs);
    this.patchChat(m.id.slice(0, 16), out);
  }
  inviteToGroup(g: Group, pks: string[]) {
    for (const p of pks) this.signal.send(p, { t: 'group', secret: g.secret, label: g.name }, 60e3);
  }
  leaveGroup(secret: string) {
    if (this.state.call?.secret === secret) this.hangup();
    this.signal.exit(secret);
    this.saveGroups(this.state.groups.filter(g => g.secret !== secret));
    const { [secret]: _gone, ...gmsgs } = this.state.gmsgs;
    this.up({ gmsgs });
    void jt.save('gmsgs', gmsgs);
    this.go({ k: 'home' });
  }
  inviteLink(secret: string, name: string) {
    return roomInvite(secret, name);
  }
  dismissInvite() {
    this.up({ invite: undefined });
  }

  // ---- calls --------------------------------------------------------------------------------------------------------------
  private patchCall(p: Partial<Call>) {
    if (this.state.call) this.up({ call: { ...this.state.call, ...p } });
  }
  private patchPerson(id: string, p: Partial<Person>) {
    const c = this.state.call;
    if (c) this.patchCall({ people: c.people.map(x => (x.id === id ? { ...x, ...p } : x)) });
  }
  async callFriend(pk: string) {
    const f = this.friend(pk);
    if (!f) return;
    const secret = token(20);
    await this.join(secret, f.note || f.name, 'friend', pk);
    this.ring(pk, secret);
  }
  private ring(pk: string, secret: string) {
    const go = () => this.signal.send(pk, { t: 'ring', secret, room: this.state.me.name }, 0);
    this.patchCall({ ringing: pk });
    go();
    let n = 0;
    clearInterval(this.ringTimer);
    this.ringTimer = setInterval(() => {
      if (!this.state.call?.ringing || ++n > 12) {
        clearInterval(this.ringTimer);
        if (this.state.call?.ringing) {
          this.patchCall({ ringing: undefined });
          this.toast('toast.noanswer');
        }
        return;
      }
      go();
    }, 3000);
  }
  answer(yes: boolean) {
    const i = this.state.incoming;
    if (!i) return;
    this.up({ incoming: undefined });
    if (yes) void this.join(i.secret, this.nameOf(i.from), 'friend', i.from);
    else this.signal.send(i.from, { t: 'nope', secret: i.secret });
  }
  newRoom(name: string) {
    return this.join(token(20), name, 'room');
  }
  async join(secret: string, name: string, kind: Call['kind'], withPk?: string) {
    if (this.state.call) {
      if (this.state.call.secret === secret) return;
      this.hangup();
    }
    const s = this.state.set,
      me = this.state.me.pk;
    this.up({
      invite: undefined,
      incoming: undefined,
      call: {
        secret,
        name,
        kind,
        since: Date.now(),
        people: [],
        lines: [],
        chat: [],
        muted: s.ptt,
        with: withPk,
        huh: {},
        learn: {},
      },
    });
    this.go({ k: 'call' });
    this.share.pause();
    void this.wake();
    this.loreSoon();
    jt.inCall(true);
    this.lastLang.clear();
    this.marks.clear();
    this.listening.clear();
    this.callVoiceOk.clear();
    this.talk = new Interpreter(me, this.ai, {
      lines: l => this.putLine(l),
      play: (w, c, p) => this.mixer.play(w, c, p),
      backlog: w => this.mixer.backlog(w),
      original: (w, sec) => this.playLaugh(w, sec),
      send: (to, m) => {
        this.mesh?.send(to, m);
      },
      sendAudio: (to, h, p) => this.relayClip(to, h, p),
      metric: m => {
        this.metrics.push({ ...m, at: Date.now() });
        if (this.metrics.length > 500) this.metrics.shift();
      },
    });
    this.talk.tone = s.tone;
    this.talk.speakAloud = s.aloud;
    this.syncSelf();
    this.clips = new ClipReceiver((h, p) => {
      if (this.state.set.aloud && this.state.call?.people.some(x => x.id === h.s && !x.plain))
        this.mixer.play(h.s, `r${h.u}:${h.q}`, p);
    });
    this.mixer.setMuted(s.ptt);
    let track: MediaStreamTrack | null = null;
    try {
      track = await this.openMic();
    } catch (e) {
      this.patchCall({ micError: (e as Error).name });
    }
    if (this.state.call?.secret !== secret) return;
    const ice: RTCIceServer[] = [{ urls: STUN }];
    if (s.turn.url)
      ice.push({ urls: s.turn.url.split(/[\s,]+/).filter(Boolean), username: s.turn.user, credential: s.turn.pass });
    this.mesh = new Mesh(
      this.signal,
      secret,
      track,
      ice,
      {
        join: id => this.peerIn(id),
        leave: id => this.peerOut(id),
        track: (id, st) => void this.mixer.addRemote(id, st).then(() => this.refreshForeign(id)),
        open: id => {
          this.mesh?.send(id, this.card());
          this.shareVoice(id);
          {
            const s = this.scope(),
              b = this.loreFor(s);
            if (s && s.kind !== 'friend' && b.at) this.mesh?.send(id, { t: 'lore', ...b });
          }
          if (this.state.call?.muted) this.mesh?.send(id, { t: 'mute', on: true });
        },
        message: (id, m) => this.onPeer(id, m),
        bulk: (id, b) => this.clips?.push(id, b),
        stats: (id, st) => this.patchPerson(id, { stats: st }),
        full: () => {
          if (!this.state.call?.full) this.patchCall({ full: true });
        },
      },
      { relayOnly: s.relayOnly && !!s.turn.url },
    );
    this.mesh.start();
    this.openSelf();
    this.presence(false);
  }
  private async openMic() {
    const s = this.state.set;
    const t = await this.mixer.openMic({ deviceId: s.mic, echo: s.echo, noise: s.noise, gain: s.micGain });
    this.mixer.onMicLost(() => void this.mic());
    return t;
  }
  async mic() {
    try {
      const t = await this.openMic();
      this.mesh?.setTrack(t);
      this.patchCall({ micError: undefined });
    } catch (e) {
      this.mesh?.setTrack(null);
      this.patchCall({ micError: (e as Error).name });
    }
  }
  hangup() {
    const c = this.state.call;
    if (!c) return;
    clearInterval(this.ringTimer);
    if (c.ringing) this.signal.send(c.ringing, { t: 'unring', secret: c.secret });
    for (const p of c.people) if (this.listening.has(p.id)) this.ai.closeStream(p.id);
    this.ai.closeStream('self');
    this.mesh?.close();
    this.mesh = undefined;
    this.talk?.stop();
    this.talk = undefined;
    this.clips = undefined;
    for (const p of c.people) this.mixer.remove(p.id);
    this.mixer.closeMic();
    this.senders.clear();
    this.mixer.onMic = () => {};
    jt.inCall(false);
    const back = this.state.view.k === 'call',
      group = this.state.groups.some(g => g.secret === c.secret);
    this.up({ call: undefined });
    if (back && c.with && this.friend(c.with)) this.go({ k: 'dm', pk: c.with });
    else if (back) this.go(group ? { k: 'group', secret: c.secret } : { k: 'home' });
    this.loreSoon();
    this.presence(false);
  }
  setMuted(m: boolean) {
    const c = this.state.call;
    if (!c || c.muted === m) return;
    this.mixer.setMuted(m);
    this.patchCall({ muted: m });
    this.mesh?.sendAll({ t: 'mute', on: m });
    if (m) this.ai.flush('self');
  }
  ptt(down: boolean) {
    if (!this.state.set.ptt || this.pttDown === down) return;
    this.pttDown = down;
    this.setMuted(!down);
  }
  setVolume(id: string, v: number) {
    this.mixer.setVolume(id, v);
    this.patchPerson(id, { volume: v });
  }
  /** Listen to someone as they are, with captions only: for languages I half understand. Remembered for friends. */
  setPlain(id: string, plain: boolean) {
    if (plain) {
      this.talk?.plain.add(id);
      this.mixer.hush(id);
    } else this.talk?.plain.delete(id);
    this.patchPerson(id, { plain });
    if (this.friend(id)) this.patchFriend(id, { plain }, true);
    this.refreshForeign(id);
  }
  /** I said something else: everybody gets the corrected sentence, and the word can be remembered. */
  fixLine(key: string, text: string) {
    const c = this.state.call,
      l = c?.lines.find(x => x.key === key),
      t = text.trim().slice(0, 1200);
    if (!c || !l || l.who !== this.state.me.pk || l.live || !t || t === l.text) return;
    const s = scriptLang(t),
      lang = !s
        ? l.lang && !/^(zh|ja|ko|ru|th)$/.test(l.lang)
          ? l.lang
          : (latinLang(t) ?? 'en')
        : s === 'zh' && l.lang === 'ja'
          ? 'ja'
          : s,
      w = corrected(l.text, t);
    const { [key]: _h, ...huh } = c.huh;
    this.patchCall({
      huh,
      learn: w && !this.loreFor(this.scope()).words.some(x => x.w === w) ? { ...c.learn, [key]: w } : c.learn,
    });
    this.talk?.amend(l.who, { uid: l.uid, seq: l.seq, text: t, lang });
    this.mesh?.sendAll({ t: 'fix', u: l.uid, q: l.seq, text: t, lang });
  }
  /** "I didn't get that" - the only way a speaker can learn that the translation came out wrong. */
  huh(l: Line) {
    const c = this.state.call;
    if (!c || c.huh[l.key]) return;
    this.patchCall({ huh: { ...c.huh, [l.key]: [this.state.me.name] } });
    this.mesh?.send(l.who, { t: 'huh', u: l.uid, q: l.seq });
  }
  sendChat(text: string) {
    const t = text.trim().slice(0, 4000),
      c = this.state.call;
    if (!t || !c) return;
    // in a group's room, or with a friend, what is typed belongs to that conversation and stays there
    if (this.state.groups.some(g => g.secret === c.secret)) {
      const m = this.sendGroup(c.secret, t)!;
      this.mesh?.sendAll({ t: 'chat', id: m.id.slice(0, 16), text: t, m: wire(m) });
      return;
    }
    const id = token(10);
    this.putChat({ id, who: this.state.me.pk, text: t, at: Date.now(), mine: true });
    this.mesh?.sendAll({ t: 'chat', id, text: t });
    if (c.with && c.people.some(p => p.id === c.with))
      this.putDm(c.with, { id, mine: true, text: t, at: Date.now(), state: 'sent' });
  }
  private putChat(m: { id: string; who: string; text: string; at: number; mine: boolean }) {
    const c = this.state.call;
    if (!c || c.chat.some(x => x.id === m.id)) return false;
    const l = this.look(m.who);
    this.patchCall({ chat: [...c.chat, { ...m, name: l.name, hue: l.hue }].slice(-300) });
    return true;
  }
  private patchChat(id: string, out: string) {
    const c = this.state.call;
    if (c?.chat.some(x => x.id === id)) this.patchCall({ chat: c.chat.map(x => (x.id === id ? { ...x, out } : x)) });
  }
  inviteToCall(pk: string) {
    const c = this.state.call;
    if (c) {
      this.signal.send(pk, { t: 'ring', secret: c.secret, room: c.name }, 5000);
      this.toast('toast.invited');
    }
  }
  private card() {
    const m = this.state.me,
      s = this.state.set;
    return {
      t: 'info',
      ...this.meCard(),
      aka: m.aka,
      caps: this.caps,
      share: s.voiceShare,
      callVoice: s.callVoice,
    };
  }
  private syncSelf() {
    const m = this.state.me;
    this.talk?.members.set(m.pk, {
      id: m.pk,
      name: m.name,
      hears: m.hears,
      caps: this.caps,
      voiceShare: this.state.set.voiceShare,
      voice: this.voice,
      connected: true,
    });
  }
  private peerIn(id: string) {
    const f = this.friend(id),
      c = this.state.call;
    if (!c) return;
    if (c.ringing) clearInterval(this.ringTimer);
    const p: Person = {
      id,
      name: f?.name || '…',
      hue: f?.hue ?? hueOf(id),
      av: f?.av,
      face: f?.face,
      hears: f?.hears ?? [],
      caps: NO,
      muted: false,
      volume: 1,
      ready: false,
      talking: false,
      friend: f?.state === 'friend',
      voice: false,
      aka: [],
      plain: !!f?.plain,
      stats: { state: 'connecting' },
    };
    if (p.plain) this.talk?.plain.add(id);
    this.patchCall({ ringing: undefined, people: [...c.people.filter(x => x.id !== id), p] });
    this.loreSoon();
  }
  private peerOut(id: string) {
    const c = this.state.call,
      p = c?.people.find(x => x.id === id);
    this.talk?.leave(id);
    /* drops their voice from memory too */ if (this.listening.delete(id)) this.ai.closeStream(id);
    this.mixer.remove(id);
    this.lastLang.delete(id);
    for (const k of this.marks.keys()) if (k.startsWith(id + ':')) this.marks.delete(k);
    if (c && p) {
      this.patchCall({ people: c.people.filter(x => x.id !== id) });
      if (p.ready) this.system('left', p);
      this.loreSoon();
    }
  }
  /** A group remembers who has been in it, so absent members' names are understood too. */
  private roster(secret: string, pk: string, m: { name: string; lang?: Lang; aka: string[] } & Look) {
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g || !m.name) return;
    const old = g.members.find(x => x.pk === pk);
    if (old && JSON.stringify({ ...old, pk: 0 }) === JSON.stringify({ ...old, ...m, pk: 0 })) return;
    this.saveGroups(
      this.state.groups.map(x =>
        x === g ? { ...g, members: [...g.members.filter(x => x.pk !== pk), { pk, ...m }].slice(-40) } : x,
      ),
    );
  }
  private system(kind: 'joined' | 'left', p: Person) {
    const c = this.state.call;
    if (c && this.state.set.sounds) this.mixer.chime(kind);
    if (c)
      this.patchCall({
        chat: [
          ...c.chat,
          { id: token(8), who: p.id, name: p.name, hue: p.hue, text: kind, at: Date.now(), mine: false, system: true },
        ].slice(-300),
      });
  }
  private onPeer(id: string, m: any) {
    const t = this.talk,
      c = this.state.call;
    if (!t || !c || !m || typeof m !== 'object') return;
    const person = c.people.find(p => p.id === id);
    if (!person) return;
    if (this.pictures.handle(id, m)) return;
    const u = num(m.u, 0, 1e9, 0),
      q = num(m.q, 0, 999, 0);
    switch (m.t) {
      case 'info': {
        const hears = langs(m.hears),
          k = caps(m.caps),
          card = readCard(id, m),
          name = card.name || '…',
          look = { hue: card.hue, av: card.av, face: card.face },
          prev = t.members.get(id);
        t.update({
          id,
          name,
          hears,
          caps: k,
          voiceShare: m.share === 'self' || m.share === 'none' ? m.share : 'all',
          voice: prev?.voice,
          connected: true,
        });
        this.patchPerson(id, {
          name,
          ...look,
          ver: card.ver ?? '0.2.0',
          hears,
          caps: k,
          ready: true,
          aka: akas(m.aka),
        });
        this.roster(c.secret, id, { name, ...look, lang: hears[0], aka: akas(m.aka) });
        this.pictures.want(id, card.av);
        this.loreSoon();
        if (!person.ready) this.system('joined', { ...person, name });
        if (person.friend) this.patchFriend(id, { ...card, seen: Date.now() }, true);
        if (m.callVoice) this.callVoiceOk.add(id);
        else this.callVoiceOk.delete(id);
        this.refreshForeign(id);
        void this.syncListening();
        break;
      }
      case 'voice': {
        const mem = t.members.get(id);
        if (mem) {
          mem.voice = m.p && typeof m.p === 'object' && mem.voiceShare === 'all' ? m.p : null;
        }
        if (!m.p) t.callVoices.delete(id);
        this.patchPerson(id, { voice: !!m.p });
        break;
      }
      case 'mute':
        this.patchPerson(id, { muted: !!m.on, talking: false });
        break;
      case 'talk':
        this.mark(id, u, !!m.on);
        this.patchPerson(id, { talking: !!m.on });
        break;
      case 'part':
        if (isLang(m.lang)) this.noteLang(id, m.lang);
        t.partial(id, { uid: u, seq: q, text: str(m.text, 600), lang: isLang(m.lang) ? m.lang : undefined });
        break;
      case 'void':
        t.drop(id, u, q);
        break;
      case 'fix':
        if (isLang(m.lang)) {
          t.amend(id, { uid: u, seq: q, text: str(m.text, 1200), lang: m.lang });
          const k = `${id}:${u}:${q}`;
          if (c.huh[k]) {
            const { [k]: _x, ...huh } = c.huh;
            this.patchCall({ huh });
          }
        }
        break;
      case 'huh': {
        const k = `${this.state.me.pk}:${u}:${q}`,
          l = c.huh[k] ?? [];
        if (c.lines.some(x => x.key === k) && !l.includes(person.name))
          this.patchCall({ huh: { ...c.huh, [k]: [...l, person.name] } });
        break;
      }
      case 'lore': {
        const b = background(m),
          s = this.scope();
        if (b && s && s.kind !== 'friend') {
          const own = this.loreFor(s);
          if (b.at > own.at) this.storeLore(s, b);
          else if (b.at < own.at) this.mesh?.send(id, { t: 'lore', ...own });
        }
        break;
      }
      case 'tent':
        if (isLang(m.lang)) t.tentative(id, { uid: u, text: str(m.text, 600), lang: m.lang });
        break;
      case 'piece':
        if (isLang(m.lang)) {
          this.noteLang(id, m.lang);
          t.piece(id, {
            uid: u,
            seq: q,
            text: str(m.text, 1200),
            lang: m.lang,
            sec: num(m.sec, 0, 60, 1),
            mood: num(m.mood, 0, 1.5, 0),
            nonverbal: !!m.nv,
            unsure: !!m.un,
            spk: typeof m.spk === 'string' && m.spk.length < 6000 ? m.spk : undefined,
          });
        }
        break;
      case 'redo':
        if (isLang(m.lang) && typeof m.s === 'string' && str(m.text, 1200))
          t.redo(id, {
            who: m.s,
            uid: u,
            seq: q,
            text: str(m.text, 1200),
            lang: m.lang,
            sec: num(m.sec, 0, 60, 2),
            mood: num(m.mood, 0, 1, 0),
          });
        break;
      case 'tr':
        if (
          isLang(m.lang) &&
          isLang(m.sl) &&
          typeof m.s === 'string' &&
          (m.s === id || c.people.some(p => p.id === m.s))
        )
          t.remote({
            s: m.s,
            u,
            q,
            lang: m.lang,
            text: str(m.text, 1500),
            fail: m.fail ? 1 : undefined,
            src: str(m.src, 1200),
            sl: m.sl,
          });
        break;
      case 'chat': {
        const text = str(m.text, 4000),
          mid = str(m.id, 16) || token(10);
        if (m.m && this.state.groups.some(g => g.secret === c.secret)) {
          this.addGroup(c.secret, [m.m]);
          break;
        }
        if (!text || !this.putChat({ id: mid, who: id, text, at: Date.now(), mine: false })) break;
        const dm = c.with === id && this.putDm(id, { id: mid, mine: false, text, at: Date.now() });
        void this.translateText(text).then(out => {
          if (!out) return;
          this.patchChat(mid, out);
          if (dm) this.patchDm(id, mid, { out });
        });
        break;
      }
    }
  }
  private mark(id: string, u: number, on: boolean) {
    const r = id === 'self' ? this.mixer.micRing : this.mixer.ring(id);
    if (!r) return;
    const k = `${id}:${u}`,
      m = this.marks.get(k);
    if (on) this.marks.set(k, { a: r.total - 24000 * 0.6 });
    else if (m) m.b = r.total;
    if (this.marks.size > 200) this.marks.delete(this.marks.keys().next().value!);
  }
  /** "Hear the original": the last ~100 s of sound stay in memory only. */
  replay(who: string, uid: number) {
    const mine = who === this.state.me.pk,
      m = this.marks.get(`${mine ? 'self' : who}:${uid}`),
      r = mine ? this.mixer.micRing : this.mixer.ring(who);
    if (!m || !r || !this.state.set.replay) return false;
    const x = r.get(m.a, m.b ?? r.total);
    if (x.length < 2400) return false;
    this.mixer.hush('~replay');
    this.mixer.playRaw('~replay', x);
    return true;
  }
  private playLaugh(who: string, sec: number) {
    const r = this.mixer.ring(who);
    if (r && this.state.set.aloud)
      this.mixer.playRaw(who, r.get(r.total - 24000 * (sec + 0.75), r.total - 24000 * 0.3));
  }
  private noteLang(id: string, l: Lang) {
    if (this.lastLang.get(id) !== l) {
      this.lastLang.set(id, l);
      this.patchPerson(id, { speakingLang: l });
    }
    this.refreshForeign(id);
  }
  /** Only duck the original when somebody can actually provide a spoken translation; otherwise leave it at full volume. */
  private refreshForeign(id: string) {
    const all = [...(this.talk?.members.values() ?? [])],
      p = this.talk?.members.get(id),
      l = this.lastLang.get(id) ?? p?.hears[0];
    // the original steps back only for a translated voice that will really come
    const me = this.talk?.members.get(this.state.me.pk),
      covered = !!p && !!me && !!assignee(p, me, all)?.audio;
    this.mixer.setForeign(
      id,
      !!p && !!this.talk?.expects(id, l) && covered && this.state.set.aloud && !this.talk!.plain.has(id),
    );
  }
  /** Names in a caption, so the interface can show who is meant. */
  namesIn(text: string): { name: string; hue: number }[] {
    const c = this.state.call,
      all = [
        this.state.me,
        ...(c?.people ?? []),
        ...(this.state.groups.find(g => g.secret === c?.secret)?.members ?? []),
      ];
    return all
      .map(p => ({ name: spoken(p.name), hue: p.hue }))
      .filter(
        (p, i, a) => [...p.name].length > 1 && text.includes(p.name) && a.findIndex(x => x.name === p.name) === i,
      );
  }
  private putLine(l: Line) {
    const c = this.state.call;
    if (!c) return;
    if (l.gone) return this.patchCall({ lines: c.lines.filter(x => x.key !== l.key) });
    const i = c.lines.findIndex(x => x.key === l.key);
    this.patchCall({ lines: i >= 0 ? c.lines.map((x, k) => (k === i ? l : x)) : [...c.lines, l].slice(-200) });
  }
  private relayClip(to: string, h: { s: string; u: number; q: number }, pcm: Int16Array | null) {
    const k = `${to}|${h.s}|${h.u}|${h.q}`;
    let s = this.senders.get(k);
    if (pcm) {
      if (!s) this.senders.set(k, (s = new ClipSender(h, b => this.mesh?.sendBulk(to, b))));
      s.push(pcm);
    } else if (s) {
      this.senders.delete(k);
      void s.end();
    }
  }

  // ---- speech recognition wiring ----------------------------------------------------------------------------------------------
  private openSelf() {
    this.mixer.onMic = x => this.ai.push('self', x);
    void this.ai.openStream('self', true, this.state.me.hears).catch(() => {});
  }
  private restartStreams() {
    this.ai.closeStream('self');
    this.openSelf();
    for (const id of [...this.listening]) {
      this.ai.closeStream(id);
      this.listening.delete(id);
    }
    void this.syncListening();
  }
  /** Someone without local AI still gets understood: whoever interprets for them also does the listening. */
  private async syncListening() {
    const t = this.talk;
    if (!t) return;
    const all = [...t.members.values()];
    for (const s of all) {
      if (s.id === this.state.me.pk) continue;
      const mine = !s.caps.hear && this.caps.hear && duties(this.state.me.pk, s, all).length > 0,
        on = this.listening.has(s.id);
      if (mine && !on) {
        this.listening.add(s.id);
        this.mixer.listen(s.id, x => this.ai.push(s.id, x));
        await this.ai.openStream(s.id, s.voiceShare !== 'none', s.hears).catch(() => {});
      } else if (!mine && on) {
        this.listening.delete(s.id);
        this.mixer.listen(s.id);
        this.ai.closeStream(s.id);
      }
    }
  }
  private bindSpeech() {
    const e = this.ai,
      who = (s: string) => (s === 'self' ? this.state.me.pk : s);
    e.on('speech', d => {
      this.mark(d.stream, d.uid, d.active);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'talk', u: d.uid, on: d.active });
      else this.patchPerson(d.stream, { talking: d.active });
    });
    e.on('partial', d => {
      this.talk?.partial(who(d.stream), d);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'part', u: d.uid, q: d.seq, text: d.text, lang: d.lang });
      else if (d.lang) this.noteLang(d.stream, d.lang);
    });
    e.on('dropped', d => {
      this.talk?.drop(who(d.stream), d.uid, d.seq);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'void', u: d.uid, q: d.seq });
    });
    e.on('tentative', d => {
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'tent', u: d.uid, text: d.text, lang: d.lang });
      this.talk?.tentative(who(d.stream), d);
    });
    e.on('piece', p => {
      const w: WirePiece = {
        uid: p.uid,
        seq: p.seq,
        text: p.text,
        lang: p.lang,
        sec: +((p.endMs - p.startMs) / 1000).toFixed(2),
        mood: p.mood,
        nonverbal: p.nonverbal,
        unsure: (p.conf ?? 1) < 0.85,
        spk: p.spk,
      };
      if (p.stream === 'self') {
        this.learnFrom(p);
        this.mesh?.sendAll({
          t: 'piece',
          u: w.uid,
          q: w.seq,
          text: w.text,
          lang: w.lang,
          sec: w.sec,
          mood: w.mood,
          un: w.unsure ? 1 : 0,
          nv: w.nonverbal ? 1 : 0,
          // up to 0.2.1 this went out for people who had never agreed to anything as well
          spk:
            this.voiceOpen() || (this.state.set.callVoice && this.state.set.voiceShare === 'all') ? w.spk : undefined,
        });
      } else {
        this.noteLang(p.stream, p.lang);
        void this.learnCallVoice(p.stream);
      }
      this.talk?.piece(who(p.stream), w);
    });
  }
  /** For people who allowed it explicitly but could not record a profile: learn a temporary voice from the call itself. */
  private async learnCallVoice(id: string) {
    const m = this.talk?.members.get(id),
      r = this.mixer.ring(id);
    if (
      !m ||
      !r ||
      m.voice ||
      m.voiceShare !== 'all' ||
      !this.callVoiceOk.has(id) ||
      this.talk!.callVoices.has(id) ||
      this.callVoiceBusy.has(id)
    )
      return;
    const parts: Float32Array[] = [];
    let n = 0;
    for (const [k, v] of this.marks)
      if (k.startsWith(id + ':') && v.b && n < 24000 * 18) {
        const x = r.get(v.a + 7200, v.b - 14400);
        parts.push(x);
        n += x.length;
      }
    if (n < 24000 * 6) return;
    this.callVoiceBusy.add(id);
    const all = new Float32Array(n);
    let o = 0;
    for (const p of parts) {
      all.set(p, o);
      o += p.length;
    }
    const v = await this.ai.voiceFromCall(all).catch(() => undefined);
    if (v && this.callVoiceOk.has(id)) this.talk?.callVoices.set(id, v);
    this.callVoiceBusy.delete(id);
  }
}
export const app = new App();
