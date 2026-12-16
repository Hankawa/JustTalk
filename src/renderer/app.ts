// Application state and behaviour. The UI only reads `state` and calls methods here.
import { ClipReceiver, ClipSender, Mixer } from './audio.ts';
import { EngineClient, jt } from './engine-client.ts';
import { Interpreter, type Line, type WirePiece } from '../net/interpreter.ts';
import { duties, type VoiceShare } from '../net/plan.ts';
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
} from '../net/crypto.ts';
import { isLang, scriptLang, type Lang } from '../shared/langs.ts';
import { latinLang } from '../shared/latin.ts';
import { CATALOG, filesFor, type Stage } from '../shared/catalog.ts';
import { spoken } from '../shared/names.ts';
import type { Background, Caps, EngineStatus, LoreInput, VoiceProfile, Word } from '../shared/types.ts';
import type { ModelState } from '../engine/models.ts';
import type { UiLang } from './i18n.ts';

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
}
export interface Friend {
  pk: string;
  name: string;
  hue: number;
  hears: Lang[];
  state: 'friend' | 'in' | 'out';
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
  members: { pk: string; name: string; hue: number; lang?: Lang; aka?: string[] }[];
  at: number;
  lore?: Background;
}
export interface Dm {
  id: string;
  mine: boolean;
  text: string;
  at: number;
  state?: 'sending' | 'sent';
  out?: string;
}
export interface Person {
  id: string;
  name: string;
  hue: number;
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
  me: { pk: string; code: string; name: string; hue: number; hears: Lang[]; aka: string[] };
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
  voice?: { id: string };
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
};
// Everything from the network is untrusted: strip control / bidi characters, clamp numbers, whitelist languages.
const str = (x: unknown, n: number) =>
  typeof x === 'string' ? x.replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, ' ').slice(0, n) : '';
const num = (x: unknown, lo: number, hi: number, d: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
const langs = (x: unknown): Lang[] => (Array.isArray(x) ? [...new Set(x.filter(isLang))].slice(0, 9) : []);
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
  power: num(c?.power, 0, 4, 0),
});
const hueOf = (pk: string) => parseInt(pk.slice(0, 6), 16) % 360;
const uiFrom = (l: string): UiLang =>
  l.startsWith('zh') ? 'zh' : l.startsWith('ja') ? 'ja' : l.startsWith('ko') ? 'ko' : 'en';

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
  constructor() {
    this.state = {
      booted: false,
      onboarded: false,
      me: { pk: '', code: '', name: '', hue: 200, hears: ['zh'], aka: [] },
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
    const [db, info] = await Promise.all([jt.load(), jt.info()]);
    this.sk = typeof db.sk === 'string' ? hexToBytes(db.sk) : generateSecretKey();
    if (!db.sk) await jt.save('sk', bytesToHex(this.sk));
    const pk = getPublicKey(this.sk);
    this.voice = db.voice?.v === 2 ? db.voice : undefined;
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
      },
      friends: (db.friends ?? []).filter((f: any) => isPk(f?.pk)),
      groups: db.groups ?? [],
      dms: db.dms ?? {},
      voice: this.voiceInfo(),
      invite: info.link ? parseInvite(info.link) : undefined,
    });
    if (info.link) jt.linkTaken();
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
    setInterval(() => this.expire(), 15e3);
    setTimeout(() => this.presence(true), 1500);
    setTimeout(() => this.presence(true), 6000);
    navigator.mediaDevices.addEventListener('devicechange', () => {
      if (this.state.call?.micError) void this.mic();
    });
  }
  private async engineLinked() {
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
    this.caps = c;
    this.syncSelf();
    this.mesh?.sendAll(this.card());
    if (this.state.call) this.restartStreams();
  }
  private relayUrls() {
    const s = this.state.set;
    return [...s.relays, ...(s.publicRelays || !s.relays.length ? DEFAULT_RELAYS : [])];
  }
  private voiceInfo() {
    return this.voice ? { id: this.voice.id } : undefined;
  }
  setProfile(p: { name?: string; hue?: number; hears?: Lang[]; aka?: string[] }) {
    this.up({ me: { ...this.state.me, ...p } });
    for (const k of ['name', 'hue', 'hears', 'aka'] as const) if (p[k] !== undefined) void jt.save(k, p[k]);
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
    this.presence(true);
  }
  setSetting(p: Partial<Settings>) {
    const set = { ...this.state.set, ...p };
    this.up({ set });
    void jt.save('settings', set);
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
    if (p.voiceShare !== undefined || p.callVoice !== undefined) {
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
    await Promise.all(
      [0, 1].map(async () => {
        for (let m; (m = q.shift());)
          await this.ai.call('download', { id: m.id }).catch(e => {
            bad = e;
          });
      }),
    );
    if (bad) throw bad;
    if (filesFor(stages, this.lite).every(m => st(m.id)?.status === 'ready')) await this.startEngine();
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
    await jt.save('voice', r.profile);
    this.up({ voice: this.voiceInfo() });
    this.syncSelf();
    this.shareVoice();
    return r;
  }
  async previewVoice(lang: Lang, text: string) {
    if (!this.voice) return;
    const clip = 'pv' + Date.now();
    await this.mixer.ctx.resume();
    await this.ai.speak({ id: clip, text, lang, voice: this.voice }, p => this.mixer.play('~preview', clip, p));
    this.mixer.play('~preview', clip, null);
  }
  async deleteVoice() {
    this.voice = undefined;
    await jt.save('voice', null);
    this.up({ voice: undefined });
    this.syncSelf();
    this.shareVoice();
  }
  /** Sends my voice profile, or an explicit withdrawal that makes receivers erase it. */
  private shareVoice(to?: string) {
    const p = this.voice && this.state.set.voiceShare === 'all' ? this.voice : null;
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
    return { name: m.name, hue: m.hue, hears: m.hears };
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
    this.patchFriend(pk, { state: 'friend', seen: Date.now() }, true);
    this.signal.send(pk, { t: 'fok', ...this.meCard() }, 30e3);
    this.presence(true);
  }
  removeFriend(pk: string) {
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
      else if (f.state === 'out') this.signal.send(f.pk, { t: 'freq', ...this.meCard() }, 0);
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
  readDm(pk: string) {
    if (this.state.unread[pk]) this.up({ unread: { ...this.state.unread, [pk]: 0 } });
  }
  private async translateText(text: string): Promise<string | undefined> {
    const l = scriptLang(text) ?? (/[a-z]{2}/i.test(text) ? latinLang(text) : undefined),
      me = this.state.me.hears;
    if (!l || me.includes(l) || !this.caps.translate) return undefined;
    return this.ai.translate(text, me[0], {}).catch(() => undefined);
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
      if (s.kind === 'group')
        for (const m of this.state.groups.find(g => g.secret === s.id)?.members ?? [])
          if (
            this.friend(m.pk)?.state === 'friend' &&
            this.online(m.pk) &&
            !this.state.call?.people.some(x => x.id === m.pk)
          )
            this.signal.send(m.pk, { t: 'glore', secret: s.id, ...b }, 10e3);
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
  private loreInput(pk?: string): LoreInput {
    const c = this.state.call,
      s = pk ? { kind: 'friend' as const, id: pk } : this.scope(),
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
    for (const x of this.state.friends) if (x.state === 'friend') add(x.pk, x.name, x.hears[0]); // mutual friends get mentioned too
    return {
      people: [...people.values()],
      words: [...b.words, ...(f?.got?.words ?? [])],
      about: [b.about, f?.got?.about].filter(Boolean).join(' '),
      langs: [...new Set([...me.hears, ...(c?.people ?? []).flatMap(p => p.hears), ...(f?.hears ?? [])])],
    };
  }
  private async pushLore(pk?: string) {
    await this.ai.call('lore', this.loreInput(pk)).catch(() => {});
  }

  // ---- signalling ---------------------------------------------------------------------------------------------------------
  private onSignal({ from, data: d, room }: Envelope) {
    if (!d || typeof d !== 'object') return;
    if (this.mesh?.handle(from, d, room)) return;
    if (room) return;
    const f = this.friend(from),
      card = { name: str(d.name, 32), hue: num(d.hue, 0, 360, hueOf(from)), hears: langs(d.hears) },
      isFriend = f?.state === 'friend';
    switch (d.t) {
      case 'freq':
        if (isFriend) {
          this.signal.send(from, { t: 'fok', ...this.meCard() });
          this.patchFriend(from, { ...card, seen: Date.now() }, true);
        } else if (f?.state === 'out') {
          this.patchFriend(from, { ...card, state: 'friend', seen: Date.now() }, true);
          this.signal.send(from, { t: 'fok', ...this.meCard() });
        } else if (!f && this.state.friends.filter(x => x.state === 'in').length < 30) {
          this.saveFriends([...this.state.friends, { pk: from, ...card, state: 'in' }]);
          jt.attention();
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
          const changed = f.name !== card.name || f.hue !== card.hue || f.hears.join() !== card.hears.join(),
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
            this.up({ unread: { ...this.state.unread, [from]: (this.state.unread[from] ?? 0) + 1 } });
            jt.attention();
            void (this.state.call ? Promise.resolve() : this.pushLore(from))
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
        if (this.state.call) {
          if (this.state.call.secret !== d.secret) this.signal.send(from, { t: 'nope', secret: d.secret, busy: 1 });
        } else if (!this.state.incoming || this.state.incoming.from === from) {
          if (!this.state.incoming) jt.attention();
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
      case 'glore': {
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
          this.saveGroups([
            ...this.state.groups,
            { secret: d.secret, name: str(d.label, 40) || 'Group', members: [], at: Date.now() },
          ]);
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
    this.saveGroups([g, ...this.state.groups]);
    this.inviteToGroup(g, pks);
    return g;
  }
  inviteToGroup(g: Group, pks: string[]) {
    for (const p of pks) this.signal.send(p, { t: 'group', secret: g.secret, label: g.name }, 60e3);
  }
  leaveGroup(secret: string) {
    this.saveGroups(this.state.groups.filter(g => g.secret !== secret));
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
    await this.join(secret, f.name, 'friend', pk);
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
    if (yes) void this.join(i.secret, this.friend(i.from)?.name ?? i.name, 'friend', i.from);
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
    const ice: RTCIceServer[] = [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478'] },
    ];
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
    this.up({ call: undefined });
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
        ? l.lang && !/^(zh|ja|ko)$/.test(l.lang)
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
    const t = text.trim().slice(0, 4000);
    if (!t || !this.state.call) return;
    const me = this.state.me,
      m: ChatMsg = { id: token(10), who: me.pk, name: me.name, hue: me.hue, text: t, at: Date.now(), mine: true };
    this.patchCall({ chat: [...this.state.call.chat, m].slice(-300) });
    this.mesh?.sendAll({ t: 'chat', id: m.id, text: t });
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
      name: m.name,
      aka: m.aka,
      hue: m.hue,
      hears: m.hears,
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
  private roster(pk: string, m: { name: string; hue: number; lang?: Lang; aka: string[] }) {
    const c = this.state.call,
      g = c && this.state.groups.find(x => x.secret === c.secret);
    if (!g) return;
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
    const u = num(m.u, 0, 1e9, 0),
      q = num(m.q, 0, 999, 0);
    switch (m.t) {
      case 'info': {
        const hears = langs(m.hears),
          k = caps(m.caps),
          name = str(m.name, 32) || '…',
          prev = t.members.get(id);
        t.members.set(id, {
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
          hue: num(m.hue, 0, 360, person.hue),
          hears,
          caps: k,
          ready: true,
          aka: akas(m.aka),
        });
        this.roster(id, { name, hue: num(m.hue, 0, 360, person.hue), lang: hears[0], aka: akas(m.aka) });
        this.loreSoon();
        if (!person.ready) this.system('joined', { ...person, name });
        if (person.friend) this.patchFriend(id, { name, hears, seen: Date.now() }, true);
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
        if (!text || c.chat.some(x => x.id === mid)) break;
        this.patchCall({
          chat: [
            ...c.chat,
            { id: mid, who: id, name: person.name, hue: person.hue, text, at: Date.now(), mine: false },
          ].slice(-300),
        });
        void this.translateText(text).then(out => {
          const cc = this.state.call;
          if (out && cc) this.patchCall({ chat: cc.chat.map(x => (x.id === mid ? { ...x, out } : x)) });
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
    const covered = all.some(m => m.caps.translate && m.caps.speak) && all.some(m => m.caps.hear);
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
      if (p.stream === 'self')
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
          spk: this.state.set.voiceShare === 'all' ? w.spk : undefined,
        });
      else {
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
