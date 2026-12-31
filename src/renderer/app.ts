import { activeGroups, successor, withHistory } from '../net/successor.ts';
import { voiceRequest, storedAfter, type VoiceOp, type Slot } from '../net/voice-sync.ts';
// Application state and behaviour. The UI only reads `state` and calls methods here.
import { ClipReceiver, ClipSenders, Mixer, speechTail } from './audio.ts';
import { Knowledge, narrow } from './knowledge.ts';
import { explained, Lexicon, wanted, type Hit } from '../shared/lexicon.ts';
import { EngineClient, jt, type CardInfo, type CloudState, type Source } from './engine-client.ts';
import { FPS, Screens, type ScreenKind, type ScreenMode } from '../net/screens.ts';
import { feedOf } from './feed.ts';
import { Interpreter, type Line, type WirePiece } from '../net/interpreter.ts';
import { assignee, cloudDemand, duties, type Member, type VoiceShare } from '../net/plan.ts';
import { Mesh, type PeerStats } from '../net/mesh.ts';
import { generic } from '../shared/voices.ts';
import { simulVariant } from '../core/simul.ts';
import { DEFAULT_RELAYS, Signal, type Envelope, type RelayState } from '../net/signal.ts';
import {
  appLogin,
  fromCode,
  HANDOFF_MIN,
  handoffPk,
  MOVE_MIN,
  readGo,
  type Go,
  newHandoff,
  parseLogin,
  pieces,
  receive,
  webLogin,
  type Handoff,
} from '../net/handoff.ts';
import { merge as mergeCard } from '../shared/card.ts';
import {
  bytesToHex,
  sha,
  utf8,
  friendCode,
  generateSecretKey,
  getPublicKey,
  hexToBytes,
  isPk,
  newRecovery,
  recoverySk,
  parseFriendCode,
  parseInvite,
  roomInvite,
  type InviteChannel,
  token,
  finalizeEvent,
  verifyEvent,
  WEB_HOME,
  tagHash,
} from '../net/crypto.ts';
import { ModelShare } from '../net/share.ts';
import { FileShare, MAX_DROP, MAX_FILE, readFileRef, type FileRef } from '../net/files.ts';
import { AUTO_BYTES, FileBox, type FileProgress } from './filebox.ts';
import { fromB64, isPicture, pictureHash, Pictures, toB64 } from '../net/pictures.ts';
import {
  checkMessage,
  groupProof,
  inventory,
  merge,
  missing,
  signMessage,
  wire,
  type Explained,
  type GroupMsg,
} from '../net/groupchat.ts';
import {
  actsDigest,
  fold,
  mergeActs,
  readAct,
  readExtra,
  signAct,
  type Act,
  type ActKind,
  type Extra,
  type Outcome,
} from '../net/acts.ts';
import { isLang, LANG, scriptLang, shows, speechUnits, type Lang } from '../shared/langs.ts';
import { defaultName, guessLang, isDefaultName } from '../shared/newcomer.ts';
import { guessRegion, markOf, regionChoices } from '../shared/marks.ts';
import { speaksThere } from '../shared/regions.ts';
import {
  boxOf,
  download,
  keepLink,
  newKey,
  openBox,
  parseKeep,
  readKept,
  remove,
  TINY_PNG,
  unwrapKey,
  upload,
  wrapKey,
  type Kept,
} from '../net/keep.ts';
/** a kept account is looked at this often, and written at most this often (net/keep.ts) */
const KEEP_TICK = 2 * 60e3,
  KEEP_GAP = 5 * 60e3;
import { latinLang } from '../shared/latin.ts';
import { animated, pictureType } from '../shared/anim.ts';
import { CATALOG, filesFor, type Stage } from '../shared/catalog.ts';
import { fit, knows, OLDEST } from '../shared/compat.ts';
import { akas, background, caps, langs, num, ownWords, readPiece, region, str, writePiece } from '../net/wire.ts';
import { fromEngine, Lend, LENT } from './lend.ts';
import {
  checkRec,
  digest,
  found,
  manages,
  MAX_CHANNELS,
  chatOf,
  kickOf,
  mergeRecs,
  newChannel,
  roomOf,
  VOICE,
  provenFounder,
  readPlace,
  voiceRoom,
  writeRec,
  type Channel,
  type ChannelKind,
  type Founder,
  type Place,
  type Rec,
} from '../net/place.ts';
import { spoken } from '../shared/names.ts';
import { netCheck, type NetReport } from '../net/netcheck.ts';
import { fromRecording, learn, milestone, voiceOf, type Learned } from '../shared/voicebank.ts';
import type { Background, Caps, EngineStatus, LoreInput, VoiceProfile, Word } from '../shared/types.ts';
import type { ModelState } from '../engine/models.ts';
import { makeT, preferredUi, type UiLang } from './i18n.ts';
import type { UpdateState } from '../shared/update.ts';
import type { CallRecord, RecLine, RecordHead } from '../shared/records.ts';
import { isDeveloper, mayResearch, Research } from './research.ts';
import { Diag, type CallScope } from './diag.ts';
import { LiveTranslate } from './live-translate.ts';
const LIVE_FAIL = {
  key: 'live.fail.key',
  quota: 'live.fail.quota',
  region: 'live.fail.region',
  net: 'live.fail.net',
  other: 'live.fail.other',
} as const;

export interface Settings {
  overlay?: import('../shared/overlay.ts').Overlay;
  /** how captions look everywhere: font, size, weight (0.7.6, shared/captions.ts) */ captions?: import('../shared/captions.ts').CaptionLook;
  /** the in-game overlay (0.7.6, shared/hud.ts), desktop only */ hud?: import('../shared/hud.ts').Hud;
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
  /** when speech this computer recognises is translated: sooner, whole sentences, or learnt from how each person pauses (engine/segmenter.ts) */
  pace: 'quick' | 'auto' | 'whole';
  voiceShare: VoiceShare;
  callVoice: boolean;
  /** 'auto': a voice like mine (learned, or a generic one about as high); or one of shared/voices.ts that I chose (0.4.12) */ genVoice: string;
  publicRelays: boolean;
  relays: string[];
  turn: { url: string; user: string; pass: string };
  relayOnly: boolean;
  ui: UiLang;
  /** the person picked the interface language themselves (0.7.2); otherwise a browser follows its own languages */
  uiChosen?: boolean;
  theme: 'system' | 'light' | 'dark';
  replay: boolean;
  /** keep the transcript of every call, without asking each time (shared/records.ts) */ keepCalls: boolean;
  /** research recordings may be started in a call; only offered to the owner (renderer/research.ts) */ research: boolean;
  /** keep recent logs, call lines and voices for fault reports (renderer/diag.ts), 0.6.1 */ diag: boolean;
  /** others may keep my voice and words in theirs (`dk`, 0.6.2); off: `nr` in every call */ letDiag: boolean;
  /** was told once what diagnostics keep, in a call (0.6.2) */ diagTold: boolean;
  /** what others keep of me, and reports I send, may also be used to improve JustChat: research, evaluation, training (`st`, 0.6.3) */ study: boolean;
  ptt: boolean;
  device: string;
  /** system notifications while the window is not in front */
  notify: boolean;
  /** short sounds for messages and people coming and going */
  sounds: boolean;
  /** closing the window keeps the app reachable in the notification area */
  tray: boolean;
  askClose?: boolean;
  autoUpdate: boolean;
  /** friends may fetch the standard models from this computer */
  giveModels: 'ask' | 'yes' | 'no';
  /** this computer may translate calls of friends that it is not part of */
  lend: 'ask' | 'yes' | 'no';
  /** other computers translate for other people first; this one still does it when nobody else can */
  holdBack: boolean;
  /** the web version may suggest the desktop program */
  appHint: boolean;
  /** the web version: messages and calls are announced while the page is closed */
  push: boolean;
  /** volume of translated voices */
  dub: number;
  /** what others show becomes quieter while a translation is spoken */
  duck: boolean;
  showMode: ScreenMode;
  /** where what others show goes in a call: above or beside the conversation, how large, or folded into a line (0.7.6) */
  share?: { mode: 'auto' | 'stack' | 'side'; split: number; side: number; collapsed: boolean };
  showSound: boolean;
  /** what was said shows among the written messages of a voice channel */ spoken: boolean;
  translationMode: 'stream' | 'sentence';
  translationModeChosen?: boolean;
  /** low latency (experimental, 0.7.3): Google Gemini Live Translate with my own key translates people who agreed, for me */ live: boolean;
  /** simultaneous interpretation (experimental, 0.7.8): the voice this computer makes for me starts while the other person is still talking */
  simul: boolean;
  /** under my own lines in a call: how the others read them (`mt`, PROTOCOL.md) */ seeMine: boolean;
  /** how I hear somebody, whatever the call: `o` their own voice, `d` the translation, `m` not at all */
  tune: Record<string, { o?: number; d?: number; m?: 1 }>;
  /** people I don't want to hear from; only this computer knows */ blocked: string[];
  /** conversations kept at the top of the list: 'd:<pk>', 'g:<secret>' (0.6.5) */ pins: string[];
  /** browsers only: the person has agreed that a paid service may recognise and translate for them */
  cloud: boolean;
  /** Browser permission for calls only. Absent on legacy devices that never made this choice. */
  cloudCalls?: boolean;
  /** desktop only: the community cloud does this computer's recognition, translation and voice, by choice (a game needs the card, or it is slow) */
  cloudSelf: boolean;
  /** the voice gets better from ordinary talk; stays on this computer */
  learnVoice: boolean;
  /** the user has decided who may use their voice. A voice that was only learned is shared with nobody before that. */
  voiceAsked: boolean;
  /** has been told that the voice is learned */
  learnTold: boolean;
  /** has read, once, what explaining a picture sends and to whom (0.6.7) */ picTold: boolean;
  /** has read, once, what "什么意思？" sends and to whom: words too, and pictures to Google Lens (0.6.13) */ meaningTold: boolean;
  /** announcements read or closed, as id:edited (0.6.14) */ newsSeen: string[];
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
  /** the oldest version theirs can work with */ min?: string;
  hears: Lang[];
  state: 'friend' | 'in' | 'out';
  /** when this device or another of mine added them; a removal that is newer wins */ added?: number;
  /** the public half of their recovery code, as first seen: only it can move them to a new key without asking */ rk?: string;
  /** this is somebody I know, with a new identity */ was?: string;
  seen?: number;
  room?: boolean;
  /** my notes about us; stay here unless `share` */ lore?: Background;
  share?: boolean;
  /** what they chose to share with me */ got?: Background;
  /** I understand them: play the original */ plain?: boolean;
  /** no notifications for their messages (0.6.5) */ mute?: boolean;
  /** the country their way of speaking comes from (ISO 3166), shown with their language beside their picture */ from?: string;
}
export interface Group {
  secret: string;
  name: string;
  members: ({ pk: string; name: string; lang?: Lang; from?: string; aka?: string[] } & Look)[];
  at: number;
  lore?: Background;
  av?: string;
  /** when name and picture were last changed, by anybody */
  metaAt?: number;
  mute?: boolean;
  /** who made the group; absent in groups from before 0.3.0 */ founder?: Founder;
  /** channels, introduction and who may change them, signed */ recs?: Rec[];
}
/** Seen on the group's channel. */
export interface Presence {
  seen: number;
  /** in the voice room until */
  voice: number;
  /** which one, when the group has several */ ch?: string;
  /** shows a screen there */ show?: boolean;
  /** has the microphone off */ muted?: boolean;
  /** said something in the last minute */ active?: boolean;
  ver?: string;
}
export type View =
  { k: 'home' } | { k: 'dm'; pk: string } | { k: 'group'; secret: string; /** channel */ ch?: string } | { k: 'call' };
export interface Dm {
  id: string;
  mine: boolean;
  text: string;
  at: number;
  /** stored: waits in a mailbox until they come online */
  state?: 'sending' | 'stored' | 'sent';
  out?: string;
  /** a file (net/files.ts), 0.6.1 */ f?: FileRef;
  /** written with "Send feedback": what kind (0.6.1) */ fb?: FeedbackKind;
  /** reply, mentions, sticker, voice, poll (0.6.5, net/acts.ts) */ x?: Extra;
  /** the corrected words `out` translates (local) */ outOf?: string;
  /** the words of a voice message that came without them, as this computer heard them (local) */ heard?: string;
  /** a picture explained (0.6.7, local) */ ex?: Explained;
}
export type FeedbackKind = 'bug' | 'idea' | 'note';
export interface Sticker {
  h: string;
  /** type, image/webp, image/gif... */ m: string;
  s: number;
  /** last sent or added */ at: number;
  /** sealed on our server for my other devices (filebox.ts), since `ut` */ u?: string;
  k?: string;
  ut?: number;
}
/** a sticker that moves is kept as it is up to this size (GIF, animated WebP, APNG); a still one up to STILL_BYTES, bigger ones are drawn again */
export const STICKER_BYTES = 3 * 1024 * 1024;
const STILL_BYTES = 600 * 1024;
/** base-64 characters per request about a picture: our proxy takes 64 KB */
const PIC_PIECE = 48_000;
const extOf = (m: string) => '.' + (m.split('/')[1] ?? 'webp').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
const isFeedback = (x: unknown): x is FeedbackKind => x === 'bug' || x === 'idea' || x === 'note';
/** what a message with a file but no words says, for versions before 0.6.1 that do not know files */
export const fileLine = (f: FileRef) => '📎 ' + f.n;
export interface Person extends Look {
  id: string;
  name: string;
  ver?: string;
  min?: string;
  hears: Lang[];
  caps: Caps;
  muted: boolean;
  stats?: PeerStats;
  volume: number;
  ready: boolean;
  speakingLang?: Lang;
  /** the country their way of speaking comes from (ISO 3166, `from`) */ from?: string;
  talking: boolean;
  friend: boolean;
  voice: boolean;
  aka: string[];
  /** what they often say, when computers of others have to recognise it */ words?: string[];
  plain?: boolean;
  /** not a person: a computer that only translates */ helper?: boolean;
  /** keeps a transcript of this call */ keeps?: boolean;
  /** records this call for research; asked that their voice is not recorded */ researching?: boolean;
  noRec?: boolean;
  /** keeps recent diagnostics of this call on their computer (0.6.1, renderer/diag.ts) */ diag?: boolean;
  /** lets the others keep their voice and words in diagnostics (0.6.2, `dk`); earlier versions never say so */ keepOk?: boolean;
  /** and lets them be used to improve JustChat (0.6.3, `st`) */ study?: boolean;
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
  /** typed by somebody who came by a link and is not in the group or the friendship this call belongs to: it lives in the call only */
  aside?: boolean;
  /** a picture, by its hash: in a group's message that reached a guest, who asks its author for it */
  p?: string;
}
export interface Call {
  /** the friend this call belongs to */ with?: string;
  /** other people this computer translates for */ serving?: number;
  /** whose computers translate for me, when it is not mine */ via?: string[];
  /** why not mine, a text key (via.*); and the settings tab that changes it */ viaWhy?: string;
  viaFix?: string;
  secret: string;
  name: string;
  kind: 'friend' | 'group' | 'room';
  /** the group it belongs to, and which of its voice rooms this is */ group?: string;
  ch?: string;
  since: number;
  people: Person[];
  lines: Line[];
  chat: ChatMsg[];
  muted: boolean;
  ringing?: string;
  micError?: string;
  full?: boolean;
  /** what I show to others */
  show?: {
    title: string;
    kind: ScreenKind;
    audio: boolean;
    viewers: string[];
    /** I look at it myself */ peek: boolean;
  };
  /** what others show; `live`: changes with every new picture stream */
  shows: { id: string; kind: ScreenKind; audio: boolean; watching: boolean; live?: string; volume: number }[];
  cloudNeeded?: boolean;
  /** somebody here speaks another language and nobody can translate */ lost?: boolean;
  /** whose computer has been asked to help */ asked?: string;
  /** people who ask to translate my voice with a cloud service for themselves (low latency, experimental): I decide */ liveAsks?: string[];
  /** people I allowed to: shown while it lasts, with a way to stop it */ liveGiven?: string[];
  /** background of a temporary room; lives as long as the room */ lore?: Background;
  /** lines somebody did not understand: line key -> their names */ huh: Record<string, string[]>;
  /** I keep its transcript on this computer */ rec?: boolean;
  /** I record it for research (voices and everything shown); I asked not to be recorded by somebody who does */ research?: boolean;
  noRec?: boolean;
  /** line key -> a word worth remembering after a correction */ learn: Record<string, string>;
  /** this "room" is the voice channel of a group I am not in (I came by its old link): its name, as the others say it */ offerGroup?: string;
}
/** An announcement (server/news.ts). */
export interface News {
  id: string;
  at: number;
  edited: number;
  level: 'note' | 'feature' | 'alert';
  title: Record<string, string>;
  text: Record<string, string>;
  ver?: string;
  link?: string;
  until?: number;
  only?: 'desktop' | 'web';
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
    /** what I often say: names, terms */ words: string[];
    /** the country my way of speaking comes from (ISO 3166), so that its slang is read as such */ from?: string;
    bio: string;
    learning: Lang[];
    dnd: boolean;
    /** the public half of my recovery code, when I made one */ rk?: string;
  } & Look;
  view: View;
  /** groups whose key I replaced after removing somebody: members who were away still have to hear of it */
  moved: { secret: string; next: string; until: number; keep: string[] }[];
  /** group secret -> messages */
  gmsgs: Record<string, GroupMsg[]>;
  /** group secret -> person -> presence */
  live: Record<string, Record<string, Presence>>;
  /** picture hash -> data URL */
  pics: Record<string, string>;
  /** a call with somebody just ended: how was it? Chosen or skipped by the person, never asked twice (0.6.1) */
  rate?: CallScope & { place: string; r?: 1 | 2 | 3 };
  /** files on their way, by hash: how far (0 to 1), being put on the server, or failed (filebox.ts) */
  files: Record<string, FileProgress>;
  /** who is writing something, by place ('call', 'g:<secret>:<channel>', 'd:<pk>'): only that they are, never what */
  typing: Record<string, string[]>;
  /** people who supported JustChat on Ko-fi and show it: a small badge, nothing else (server/supporters.ts) */ badges: Record<
    string,
    1
  >;
  update: UpdateState;
  /** announcements from our server, newest first (server/news.ts, 0.6.14) */ news: News[];
  /** models being fetched in this round */
  fetching?: string[];
  /** simultaneous interpretation runs on this computer now (its voice is ready) */ simulReady?: boolean;
  /** a friend asks for model files */
  wantsModels?: string;
  /** a friend asks this computer to translate their call */
  wantsHelp?: { from: string; secret: string; name: string; at: number };
  /** this computer is translating a call of friends */
  cloud?: CloudState & { /** at work in this call */ busy?: boolean };
  lending?: { for: string; names: string[]; since: number };
  /** an identity card waiting for its password */
  cardIn?: Extract<CardInfo, { kind: 'identity' }> & {
    recovery?: boolean;
    /** came by a sign-in link: its password, nothing to type */ pw?: string;
    /** and a call to go on with once it is in use (0.6.6) */ go?: Go;
  };
  /** a sign-in link was opened: the account is on its way from the other device */ handoffIn?: boolean;
  /** the same identity is in use on another computer, which took over later */
  elsewhere?: boolean;
  /** other devices with this identity: id -> what it is and when it was last seen */
  devices: Record<string, { n: string; at: number }>;
  /** models unloaded while the app waits in the background */
  asleep?: boolean;
  set: Settings;
  friends: Friend[];
  groups: Group[];
  dms: Record<string, Dm[]>;
  /** what was done with messages, by conversation: 'd:<pk>' or 'g:<secret>' (0.6.5, net/acts.ts) */
  acts: Record<string, Act[]>;
  /** conversations where somebody mentioned me since I last looked, as unread keys */
  mentions: Record<string, 1>;
  /** my stickers, newest first: files kept here by hash; synced with my other devices */
  stickers: Sticker[];
  unread: Record<string, number>;
  engine?: EngineStatus;
  models: ModelState[];
  freeDisk: number;
  modelsDir: string;
  relays: RelayState[];
  call?: Call;
  incoming?: { from: string; secret: string; name: string; at: number };
  voice?: {
    id: string;
    /** sentences learned from */ n: number;
    /** only learned, never recorded */ only: boolean;
    synced?: boolean;
  };
  toast?: { text: string; kind: 'info' | 'bad'; n: number };
  /** transcripts kept on this computer, newest first; and the one of the call that just ended */ records: RecordHead[];
  kept?: { id: string; n: number };
  invite?: { secret: string; name: string; ch?: InviteChannel };
  /** a friend code that came with a link */ adding?: string;
  /** when the identity card was last saved; only kept in browsers, which may forget everything */ cardAt?: number;
  /** the account is kept on our server, sealed (net/keep.ts, 0.6.24): when it was last written, and whether a passkey holds its key */
  voiceSync?: Partial<Slot> & { busy?: boolean; error?: boolean };
  keeping?: { at?: number; passkey: boolean };
  info?: Awaited<ReturnType<typeof jt.info>>;
  busy?: string;
}

/** A profile from another of my devices, checked like any card from the network. */
function readProfile(p: any) {
  const c = readCard('', p);
  return Object.fromEntries(
    Object.entries({
      name: c.name || undefined,
      hue: c.hue,
      hears: c.hears.length ? c.hears : undefined,
      av: c.av,
      face: c.face,
      bio: c.bio,
      learning: c.learning,
      aka: akas(p.aka),
      words: ownWords(p.words),
      from: region(p.from),
    }).filter(([, v]) => v !== undefined),
  );
}
/** What makes a profile, as it travels between my own devices. */
const PROFILE_KEYS = ['name', 'hue', 'face', 'av', 'bio', 'learning', 'hears', 'aka', 'words', 'from'] as const;
const pick = (o: any, ks: readonly string[]) =>
  Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
/** what may come out of a mailbox, long after it was written */
const LATE = new Set(['dm', 'dmok', 'mine', 'sync', 'dmx', 'minex', 'stk']);
/** What this device is, for the list of devices that use the identity. */
function deviceName() {
  if (!jt.web) return 'desktop';
  const u = navigator.userAgent,
    os = /iPhone/.test(u)
      ? 'iPhone'
      : /iPad/.test(u)
        ? 'iPad'
        : /Android/.test(u)
          ? 'Android'
          : /Windows/.test(u)
            ? 'Windows'
            : /Mac OS X/.test(u)
              ? 'Mac'
              : /Linux/.test(u)
                ? 'Linux'
                : '',
    b = /Edg\//.test(u)
      ? 'Edge'
      : /Firefox\//.test(u)
        ? 'Firefox'
        : /Chrome\//.test(u)
          ? 'Chrome'
          : /Safari\//.test(u)
            ? 'Safari'
            : '';
  return ['web', os, b].filter(Boolean).join(':');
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
  pace: 'auto',
  voiceShare: 'all',
  callVoice: false,
  genVoice: 'auto',
  publicRelays: true,
  relays: [],
  turn: { url: '', user: '', pass: '' },
  relayOnly: false,
  ui: 'zh',
  theme: 'system',
  replay: true,
  keepCalls: false,
  research: false,
  diag: true,
  letDiag: true,
  diagTold: false,
  study: false,
  ptt: false,
  device: 'auto',
  notify: true,
  sounds: true,
  tray: true,
  autoUpdate: true,
  giveModels: 'ask',
  lend: 'ask',
  holdBack: false,
  appHint: true,
  push: false,
  cloud: false,
  cloudSelf: false,
  dub: 1,
  duck: true,
  showMode: 'motion',
  showSound: true,
  spoken: true,
  translationMode: 'sentence',
  live: false,
  simul: false,
  seeMine: false,
  tune: {},
  blocked: [],
  pins: [],
  learnVoice: true,
  voiceAsked: false,
  learnTold: false,
  picTold: false,
  meaningTold: false,
  newsSeen: [],
};
if (jt.web) Object.assign(DEF, { notify: false, tray: false, autoUpdate: false });
/** One conversation of a group, as a key for unread numbers. */
/** what a translator is told about a message besides the message */
interface Setting {
  about?: string;
  context?: { who: string; text: string }[];
}
export const spot = (secret: string, ch?: string) => (ch ? secret + ':' + ch : secret);
/** They would need a translation to understand each other. */
/** What a title from the knowledge is, for the explainer (src/shared/lexicon.ts Title.k). */
const TITLE_KIND: Record<string, string> = {
  g: 'a game',
  f: 'a film',
  t: 'a series',
  a: 'an anime',
  x: 'a technology',
};
const apart = (s: Member, l: Member) => !!s.hears[0] && !!l.hears[0] && !l.hears.includes(s.hears[0]);
const pic = (x: unknown) => (isPicture(x) ? x : undefined);
/** The newest acts that fit into one letter. */
function fitting(l: Act[], chars: number) {
  const out: Act[] = [];
  for (let i = l.length - 1, n = 0; i >= 0 && (n += 330 + l[i].v.length) < chars; i--) out.unshift(l[i]);
  return out;
}
/** Where a message is, for what is done with it: 'd:<pk>' or 'g:<secret>'. */
export const actsKey = (w: Where) => (w.k === 'd' ? 'd:' + w.pk : w.k === 'g' ? 'g:' + w.secret : '');
const GROUP_BEAT = 60e3;
/** Where somebody may be writing: a call, a channel of a group, a friend. */
export type Where = { k: 'call' } | { k: 'g'; secret: string; ch: string } | { k: 'd'; pk: string };
export const placeKey = (p: Where) => (p.k === 'call' ? 'call' : p.k === 'g' ? `g:${p.secret}:${p.ch}` : `d:${p.pk}`);
/** "is writing" goes out at most this often while the text changes, and is forgotten this long after the last one */
const TYPING_EVERY = 3000,
  TYPING_MS = 6500;
const MOVED = 25052;
/** signed with the recovery key: the identity `content` is now the one in tag `p` */
const RECOVERED = 25054;
/** Time zones of mainland China. Which side of its border a computer is on decides which helper it borrows from first (net/plan.ts); a time zone
 *  is what every computer knows without asking anybody, and it does not change during a call. */
const CN_TZ = new Set([
  'Asia/Shanghai',
  'Asia/Chongqing',
  'Asia/Chungking',
  'Asia/Harbin',
  'Asia/Urumqi',
  'Asia/Kashgar',
  'PRC',
]);
const ZONE: 'cn' | 'x' = (() => {
  try {
    return CN_TZ.has(Intl.DateTimeFormat().resolvedOptions().timeZone) ? 'cn' : 'x';
  } catch {
    return 'x';
  }
})();
const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478'];
const hueOf = (pk: string) => parseInt(pk.slice(0, 6), 16) % 360;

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

/** this device's time zone, a second witness for the region of somebody's language */
const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};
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
    // the country of their way of speaking, shown beside their picture (in profile cards since 0.6.29; in a call's `info` since 0.4.3)
    from: region(d.from),
    ver: typeof d.ver === 'string' && /^\d+\.\d+\.\d+/.test(d.ver) ? str(d.ver, 20) : undefined,
    min: typeof d.min === 'string' && /^\d+\.\d+\.\d+/.test(d.min) ? str(d.min, 20) : undefined,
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
  /** when I came into the current call: helpers who came earlier keep their work (net/plan.ts) */
  private since?: number;
  private setSince(at?: number) {
    this.since = at;
    const { since: _, ...c } = this.caps;
    this.caps = at ? { ...c, since: at } : c;
    this.syncSelf();
  }
  private clips?: ClipReceiver;
  /** bytes last reported waiting on the data channels to each person (diagnostics) */
  private backlogged = new Map<string, number>();
  private senders = new ClipSenders();
  /** where each sentence lies in the replay buffer; `o` turns the engine's time into the buffer's, `p` holds its pieces */
  private marks = new Map<string, { a: number; b?: number; o?: number; p?: Record<number, [number, number]> }>();
  private lastLang = new Map<string, Lang>();
  /** a language somebody never named, heard in the last pieces in a row: one short piece of it does not change what is shown (research 36) */
  private langRun = new Map<string, { lang: Lang; n: number }>();
  private listening = new Map<string, object>();
  private callVoiceOk = new Set<string>();
  private callVoiceBusy = new Set<string>();
  private pttDown = false;
  private ringTimer?: any;
  private pictures!: Pictures;
  private sleepTimer?: any;
  private lend?: Lend;
  constructor() {
    this.state = {
      booted: false,
      devices: {},
      onboarded: false,
      me: {
        pk: '',
        code: '',
        name: '',
        hue: 200,
        hears: ['zh'],
        aka: [],
        words: [],
        bio: '',
        learning: [],
        dnd: false,
      },
      view: { k: 'home' },
      gmsgs: {},
      moved: [],
      live: {},
      records: [],
      pics: {},
      files: {},
      badges: {},
      typing: {},
      update: { state: 'idle' },
      news: [],
      set: DEF,
      friends: [],
      groups: [],
      dms: {},
      acts: {},
      mentions: {},
      stickers: [],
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
    // a program driven by a test is not somebody using the service: it says so to our server, which then does not count it
    this.uncounted = !!info.e2e || (typeof navigator !== 'undefined' && navigator.webdriver === true);
    this.version = info.version;
    // what this program tells our relays when it connects (server/usage.ts): its version, and that a new identity came by a link
    this.hello = `v=${encodeURIComponent(info.version)}${!db.sk && info.link ? '&via=link' : ''}`;
    this.statQ = Array.isArray(db.statq) ? db.statq.filter((x: any) => x && typeof x.p === 'string').slice(-50) : [];
    this.sk = typeof db.sk === 'string' ? hexToBytes(db.sk) : generateSecretKey();
    if (!db.sk) await jt.save('sk', bytesToHex(this.sk));
    const pk = getPublicKey(this.sk);
    this.voiceLocal = db.voiceLocal?.pk === pk ? db.voiceLocal : undefined;
    this.voiceGone = Number.isFinite(db.voiceGone) ? db.voiceGone : 0;
    this.voice = db.voice?.v === 2 ? db.voice : undefined;
    this.liveKey = typeof db.liveKey === 'string' && db.liveKey ? db.liveKey : undefined;
    // a voice recorded with an earlier version is where learning starts
    this.learned = db.learned ?? (this.voice ? fromRecording(this.voice.spk) : undefined);
    this.here =
      typeof db.here?.id === 'string'
        ? { id: db.here.id, since: +db.here.since || 0 }
        : { id: token(10), since: Date.now() };
    if (!db.here) void jt.save('here', this.here);
    if (typeof db.formerly === 'string')
      this.former = {
        ...App.moved(hexToBytes(db.formerly), pk),
        ...(typeof db.recovered === 'string' ? { rv: db.recovered } : {}),
      };
    this.revoked = new Set((Array.isArray(db.revoked) ? db.revoked : []).filter(isPk));
    const set: Settings = {
      ...DEF,
      ui: preferredUi(info.langs, info.locale),
      ...db.settings,
      // Saving any setting also saved the interface language that was only a default then, and that kept a browser in English although
      // it asks for Chinese. In the browser, follow its languages unless the person picked one (0.7.2); the desktop keeps what it has.
      ...(jt.web && db.settings?.uiChosen !== true ? { ui: preferredUi(info.langs, info.locale) } : {}),
      // 0.7.0 persisted the default alongside unrelated preferences. Only opt in on a new choice.
      translationMode:
        db.settings?.translationModeChosen === true && db.settings.translationMode === 'stream' ? 'stream' : 'sentence',
      turn: { ...DEF.turn, ...db.settings?.turn },
    };
    this.mixer = new Mixer();
    // when the first sound of a translated clip was scheduled: the speaker-stop → first-voice gap has ~150 ms not yet explained
    this.mixer.onFirst = (who, clip, x) =>
      this.trail({ ev: 'play', who: who.slice(0, 8), clip: clip.replace(/^[^:]{16,}:/, ''), ...x });
    this.mixer.bed = set.bed;
    this.mixer.spatial = set.spatial;
    this.mixer.setMaster(set.volume);
    this.mixer.setDub(set.dub);
    void this.mixer.setOutput(set.spk);
    void this.loadRecords();
    // somebody new: the first language this device lists that we know (Dutch, Turkish...), else the interface's; and a name to go with it
    this.tags = [...(info.langs ?? []), String(info.locale)];
    const hears = langs(db.hears).length
        ? langs(db.hears)
        : [guessLang(this.tags, set.ui in LANG ? (set.ui as Lang) : 'en')],
      // and where they speak it, when the device says so reliably ("en-GB"; "en-US" only with an American time zone)
      from = region(db.from) ?? (db.onboarded ? undefined : guessRegion(hears[0], this.tags, zone()));
    const moved: State['moved'] = (db.moved ?? []).filter((m: any) => m?.until > Date.now());
    const stored: Group[] = db.groups ?? [];
    const initial = activeGroups(stored, moved);
    this.hiddenGroups = stored.filter(g => successor(g.secret, stored, moved) !== g.secret);
    this.up({
      booted: true,
      onboarded: !!db.onboarded,
      info,
      set,
      me: {
        pk,
        code: friendCode(pk),
        name: typeof db.name === 'string' ? db.name : defaultName(hears[0], pk),
        hue: db.hue ?? hueOf(pk),
        hears,
        aka: akas(db.aka),
        words: ownWords(db.words),
        ...(from ? { from } : {}),
        av: pic(db.av),
        face: db.face,
        bio: str(db.bio, 160),
        learning: langs(db.learning),
        dnd: !!db.dnd,
        ...(isPk(db.rk) ? { rk: db.rk } : {}),
      },
      gmsgs: db.gmsgs ?? {},
      moved,
      pics: Object.fromEntries(Object.entries(pics).map(([h, b]) => [h, 'data:image/webp;base64,' + b])),
      friends: (db.friends ?? []).filter((f: any) => isPk(f?.pk)),
      groups: initial,
      dms: db.dms ?? {},
      acts: db.acts ?? {},
      stickers: Array.isArray(db.stickers) ? db.stickers : [],
      voice: this.voiceInfo(),
      cardAt: db.cardAt,
      ...(readKept(db.keep) ? { keeping: { at: readKept(db.keep)!.at, passkey: !!readKept(db.keep)!.p } } : {}),
      ...this.follow(info.link),
    });
    if (info.link) jt.linkTaken();
    this.kept = readKept(db.keep);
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
      offers: (id, h) =>
        h === this.state.me.av ||
        this.state.groups.some(g => g.av === h) ||
        // my own picture in a group, to whoever was let in above: right after joining, its member list has not arrived yet
        this.state.groups.some(g => this.state.gmsgs[g.secret]?.some(m => m.p === h && m.who === this.state.me.pk)) ||
        // a picture somebody sent to a group: anybody there who has it hands it on, so it arrives while its author is away
        this.state.groups.some(
          g => g.members.some(m => m.pk === id) && this.state.gmsgs[g.secret]?.some(m => m.p === h),
        ),
    });
    this.bindShare();
    this.bindFiles();
    this.signal = new Signal(this.sk, this.relayUrls(), { uncounted: this.uncounted, about: this.hello });
    setTimeout(() => void this.syncVoice(), 5500);
    setTimeout(() => this.sendStats(), 20e3);
    // announcements: soon after starting, then every half hour while it is open
    setTimeout(() => void this.fetchNews(), 5000);
    setInterval(() => void this.fetchNews(), 30 * 60e3);
    // the account just came from another device, with a call that goes on here: once the relays are reached
    if (localStorage.resume && db.onboarded) setTimeout(() => this.resume(), 2500);
    this.signal.mailSince = num(db.mailSince, 0, Date.now() / 1000 + 900, 0);
    this.profileAt = num(db.profileAt, 0, Date.now() + 6e4, 0);
    if (db.gone && typeof db.gone === 'object') this.gone = { f: { ...db.gone.f }, g: { ...db.gone.g } };
    if (db.devs && typeof db.devs === 'object') this.up({ devices: db.devs });
    this.signal.onMailSince = t => this.saveSoon('mailSince', t);
    this.signal.setMailboxes(this.mailboxes());
    this.signal.onMessage = m => {
      try {
        this.onSignal(m);
      } catch (e) {
        console.warn(e);
      }
    };
    this.signal.onState = relays => this.up({ relays });
    this.up({ relays: this.signal.states() });
    for (const g of [...this.state.groups, ...this.state.moved]) this.signal.enter(g.secret);
    this.carryOver();
    // a kept account is written again a while after it changed, never more often than every few minutes (net/keep.ts)
    setInterval(() => void this.keepWrite(), KEEP_TICK + Math.random() * 30e3);
    void jt.keepPictures(this.picturesInUse());
    void this.box.load().then(() => this.sweepFiles());
    this.diag.on = set.diag;
    void this.diag.sweep();
    setInterval(() => {
      this.sweepFiles();
      void this.diag.sweep();
    }, 3600e3);
    jt.onUpdate(update => this.up({ update }));
    jt.onHidden(h => this.background(h));
    jt.onDnd(dnd => this.setProfile({ dnd }));
    window.addEventListener('focus', () => this.seen());
    jt.setBackground({ tray: set.tray, askClose: set.askClose ?? set.tray, ui: set.ui, dnd: this.state.me.dnd });
    jt.autoUpdate(set.autoUpdate);
    jt.onLink(l => {
      jt.linkTaken();
      this.up(this.follow(l));
    });
    if (jt.web) {
      // browsers keep everything silent until the page is touched, and tell nobody when a tab is closed
      addEventListener('pointerdown', () => void this.mixer.ctx.resume(), { capture: true });
      addEventListener('pagehide', () => this.hangup());
    }
    this.ai.on('status', s => {
      this.up({ engine: s });
      void this.refreshCaps();
      // switched on before the engine was running, or the engine restarted: start the simultaneous voice when it can
      if (this.state.set.simul && s.translate === 'ready' && s.speak === 'ready' && (!s.simul || s.simul === 'stopped'))
        this.simulSync();
    });
    this.ai.on('cloud', c => {
      const had = this.state.cloud;
      this.up({ cloud: { ...c, busy: had?.busy } });
      if (c.voice !== had?.voice) this.shareCloudVoice();
      if (c.translate && !had?.translate) void this.catchUp();
      this.lostSoon();
    });
    this.ai.on('model', m => this.up({ models: this.state.models.map(x => (x.id === m.id ? m : x)) }));
    this.ai.on('fault', f => console.warn('engine:', f));
    setTimeout(() => void this.prefetchKnown(), 20e3);
    this.ai.on('link', () => {
      // chosen before: the computer's own models are not started at all
      if (!jt.web && this.state.set.cloudSelf && !this.ai.onCloud) return void this.toCloud(true);
      this.knownKey = ''; // a new engine knows nothing yet
      this.lend?.close();
      this.useCloud();
      void this.engineLinked();
    });
    this.bindSpeech();
    setInterval(() => this.presence(false), 40e3);
    setTimeout(() => void this.lookBadges(), 8000);
    setInterval(() => void this.lookBadges(), 60e3);
    for (const ms of [900, 5000]) setTimeout(() => this.claim(), ms);
    if (jt.web && this.state.set.push && Notification.permission === 'granted')
      setTimeout(() => void this.setPush(true), 8000);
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
  /** What a link asks for: a room, or a friend; or this account, from another device or from its kept copy. */
  private follow(l: string | undefined): Pick<State, 'invite' | 'adding'> {
    const h = l ? parseLogin(l) : undefined;
    if (h) {
      setTimeout(() => this.takeHandoff(h));
      return { invite: undefined, adding: undefined };
    }
    const k = l ? parseKeep(l) : undefined;
    if (k) {
      setTimeout(() => void this.restoreKept(k.id, k.k));
      return { invite: undefined, adding: undefined };
    }
    const invite = l ? parseInvite(l) : undefined;
    return { invite, adding: !invite && l && parseFriendCode(l) ? friendCode(parseFriendCode(l)!) : undefined };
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
    void this.ai.call('pace', { pace: this.state.set.pace }).catch(() => {});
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
  async probe(manual = false) {
    this.up({ busy: 'probe' });
    try {
      if (manual && !jt.web && !this.state.call && this.state.engine?.gpus.length === 0) {
        const found = await this.ai.call<boolean>('rescan');
        if (this.state.call) return;
        if (found && this.state.set.device === 'auto') await this.ai.call('restart');
      }
      if (manual && this.state.call) return;
      await jt.save('probe', await this.ai.probe());
    } catch {
      /* engine restarting */
    } finally {
      this.up({ busy: undefined });
    }
    await this.refreshCaps();
  }
  private async refreshCaps() {
    const raw = await this.ai.caps().catch(() => NO),
      c: Caps = {
        ...raw,
        localFirst: true,
        ...(jt.web && raw.paid ? { fallback: true } : {}),
        spread: true,
        stay: true,
        zone: ZONE,
        ...(this.since ? { since: this.since } : {}),
        // only somebody's own choice; a computer that is slow for a moment keeps the work it has (see engine.ts, caps)
        ...(this.state.set.holdBack && raw.translate ? { busy: true } : {}),
      };
    if (JSON.stringify(c) === JSON.stringify(this.caps)) return;
    const had = this.caps.hear;
    this.caps = c;
    this.clearWork();
    this.syncSelf();
    this.mesh?.sendAll(this.card());
    this.lend?.refresh();
    this.syncWorld();
    this.announceSoon(); // friends may have something for me to translate
    for (const p of this.state.call?.people ?? []) this.refreshForeign(p.id);
    this.lostSoon();
    if (this.state.call && c.hear !== had) this.restartStreams();
    else void this.syncListening(); // holding back, falling behind or a stage coming back changes whom I listen to (as lend.ts does)
  }
  /** Relays of our own keep mail for people who are offline: the page's own, justchat.party while public servers are on, and the user's own. */
  private mailboxes() {
    const s = this.state.set;
    return [
      ...new Set([...(jt.web?.relays() ?? []), ...(s.publicRelays && !jt.web ? [DEFAULT_RELAYS[0]] : []), ...s.relays]),
    ];
  }
  private saveTimers = new Map<string, any>();
  /** values that change often are written a moment later, once */
  private saveSoon(k: string, v: unknown) {
    clearTimeout(this.saveTimers.get(k));
    this.saveTimers.set(
      k,
      setTimeout(() => void jt.save(k, v), 2000),
    );
  }
  private relayUrls() {
    const s = this.state.set;
    return [
      ...new Set([
        ...s.relays,
        ...(s.publicRelays ? (jt.web?.relays() ?? []) : []),
        ...(s.publicRelays || !s.relays.length ? DEFAULT_RELAYS : []),
      ]),
    ];
  }
  private voiceInfo() {
    return this.voice
      ? {
          id: this.voice.id,
          n: this.learned?.n ?? 0,
          synced: this.voiceLocal?.imported === this.voice.id,
          only: !!this.learned && !this.learned.rec,
        }
      : undefined;
  }
  setProfile(
    p: Partial<
      Pick<
        State['me'],
        'name' | 'hue' | 'hears' | 'aka' | 'words' | 'from' | 'av' | 'face' | 'bio' | 'learning' | 'dnd'
      >
    >,
  ) {
    const lang = p.hears && p.hears[0] !== this.state.me.hears[0];
    this.up({ me: { ...this.state.me, ...p } });
    for (const k of Object.keys(p) as (keyof typeof p)[]) void jt.save(k, p[k] ?? null);
    if (lang && this.state.set.simul) this.simulSync(); // another language may need the other voice model
    this.profileAt = Date.now();
    void jt.save('profileAt', this.profileAt);
    this.syncSoon();
    if (p.dnd !== undefined) jt.setBackground({ dnd: p.dnd });
    this.announceSoon();
    this.refreshProfile(!!p.hears);
  }
  private refreshProfile(languagesChanged: boolean) {
    this.syncSelf();
    this.mesh?.sendAll(this.card());
    this.loreSoon();
    if (languagesChanged && this.state.call) {
      this.clearWork();
      this.clips?.forget();
      for (const p of this.state.call.people) this.mixer.hush(p.id);
      this.lostSoon();
      this.ai.closeStream('self');
      this.openSelf();
    }
    for (const x of this.state.call?.people ?? []) this.refreshForeign(x.id);
  }
  /** Hearing another language instead of the first one, which was perhaps only guessed: it is not kept as understood. A name that was only given in
   *  the old language comes along in the new one (shared/newcomer.ts). */
  hearFirst(l: Lang) {
    const me = this.state.me,
      from = speaksThere(l, me.from) ? me.from : guessRegion(l, this.tags, zone());
    this.setProfile({
      hears: [l, ...me.hears.slice(1).filter(x => x !== l)],
      ...(from !== me.from ? { from } : {}),
      ...(isDefaultName(me.name) ? { name: defaultName(l, me.pk) } : {}),
    });
  }
  finishOnboarding() {
    this.up({ onboarded: true });
    void this.syncVoice();
    void jt.save('onboarded', true);
    // a guess from this device's language is stored now, so that an identity card or another device carries it; the given name too
    void jt.save('hears', this.state.me.hears);
    void jt.save('name', this.state.me.name.trim() || defaultName(this.state.me.hears[0], this.state.me.pk));
    if (this.state.me.from) void jt.save('from', this.state.me.from);
    this.setSetting({ learnTold: true }); // setting up has just explained it
    this.presence(true);
    this.beat(true);
  }
  setSetting(p: Partial<Settings>) {
    if (jt.web && p.cloud !== undefined && p.cloudCalls === undefined) p = { ...p, cloudCalls: p.cloud };
    const set = { ...this.state.set, ...p };
    if (p.translationMode !== undefined) set.translationModeChosen = true;
    if (p.ui !== undefined) set.uiChosen = true;
    this.up({ set });
    void jt.save('settings', set);
    if (p.tray !== undefined || p.askClose !== undefined || p.ui)
      jt.setBackground({ tray: set.tray, askClose: set.askClose ?? set.tray, ui: set.ui });
    if (p.autoUpdate !== undefined) jt.autoUpdate(p.autoUpdate);
    const m = this.mixer,
      live = !!this.state.call;
    if (p.bed !== undefined) m.setBed(p.bed);
    if (p.spatial !== undefined) m.setSpatial(p.spatial);
    if (p.volume !== undefined) m.setMaster(p.volume);
    if (p.dub !== undefined) m.setDub(p.dub);
    if (p.volume !== undefined || p.spk !== undefined) this.showVolumes(true);
    if (p.spk !== undefined) void m.setOutput(p.spk);
    if (this.talk) {
      this.talk.tone = set.tone;
      this.talk.speakAloud = set.aloud;
      this.talk.seeMine = set.seeMine;
      this.talk.streaming = set.translationMode === 'stream';
    }
    if ((p.seeMine !== undefined || p.translationMode !== undefined) && live) this.mesh?.sendAll(this.card());
    if (p.live !== undefined) this.liveSync(true);
    if (p.simul !== undefined) this.simulSync();
    if (p.aloud !== undefined)
      for (const x of this.state.call?.people ?? []) {
        if (!p.aloud) m.hush(x.id);
        this.refreshForeign(x.id);
      }
    if (p.relays || p.publicRelays !== undefined) {
      if (!this.mayAskHome) this.up({ voiceSync: undefined });
      else void this.syncVoice();
      this.signal.setRelays(this.relayUrls());
      this.signal.setMailboxes(this.mailboxes());
    }
    if (p.holdBack !== undefined) void this.refreshCaps();
    if (p.diag !== undefined) {
      this.diag.on = p.diag;
      if (!p.diag) void this.diag.clear(); // switched off: what was kept goes as well
    }
    if (p.diag !== undefined || p.letDiag !== undefined || p.study !== undefined) this.mesh?.sendAll(this.card());
    if (p.study !== undefined) this.trail({ ev: 'consent', who: this.state.me.pk, st: p.study });
    if (p.pace !== undefined) void this.ai.call('pace', { pace: p.pace }).catch(() => {});
    if (
      p.voiceShare !== undefined ||
      p.callVoice !== undefined ||
      p.voiceAsked !== undefined ||
      p.genVoice !== undefined
    ) {
      this.syncSelf();
      this.mesh?.sendAll(this.card());
      this.shareVoice();
      this.shareCloudVoice();
    }
    if (live && (p.mic !== undefined || p.echo !== undefined || p.noise !== undefined || p.micGain !== undefined))
      void this.mic();
    if (p.cloud !== undefined || p.cloudCalls !== undefined) {
      if (this.state.call && this.talk) this.lookAround();
      else this.useCloud();
      this.lostSoon();
    }
    if (p.cloudSelf !== undefined && !jt.web) void this.toCloud(p.cloudSelf);
    if (p.lend) {
      this.resting = 0;
      this.announceSoon();
    }
    if (p.ptt !== undefined && live) this.setMuted(p.ptt);
    if (p.device !== undefined) {
      jt.setDevice(p.device);
      this.up({ busy: 'engine' });
      void this.ai
        .call('device', {
          device: p.device === 'auto' || p.device === 'cpu' || p.device === 'lean' ? p.device : +p.device,
        })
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
  /** Fetches models; how it ended goes to our relays as a count (server/usage.ts fact), never which or how big. */
  async download(stages: Stage[], only?: (id: string) => boolean) {
    try {
      if (await this.fetchModels(stages, only)) this.signal?.tell({ dl: 'ok' });
    } catch (e) {
      this.signal?.tell({ dl: String((e as Error).message).startsWith('disk-full') ? 'disk' : 'fail' });
      throw e;
    }
  }
  /** how many files there were to fetch */
  private async fetchModels(stages: Stage[], only?: (id: string) => boolean): Promise<number> {
    const st = (id: string) => this.state.models.find(x => x.id === id);
    const todo = filesFor(stages, this.lite).filter(m => st(m.id)?.status !== 'ready' && (!only || only(m.id)));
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
    if (filesFor(stages, this.lite).every(m => (only && !only(m.id)) || st(m.id)?.status === 'ready'))
      await this.startEngine();
    return todo.length;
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
  // Sync permission belongs to the account. A local snapshot never grants permission to write.
  private pendingEnrol?: { id?: string; rev: string };
  private voiceBusy = false;
  private slot?: Slot;
  private voiceLocal?: {
    pk: string;
    rev?: string;
    id?: string;
    skip?: boolean;
    imported?: string;
    /** the person deleted their voice and the synced copy is still to be erased (0.7.2) */ erase?: boolean;
  };
  /** when the person last deleted their voice: no copy stored before it comes back (0.7.2) */
  private voiceGone = 0;
  private eraseNext = false;
  async syncVoice(op: VoiceOp = 'read') {
    if (!this.state.onboarded || !this.mayAskHome) return;
    if (this.voiceBusy) {
      if (op === 'replace' && this.slot?.on) this.pendingEnrol = { id: this.voice?.id, rev: this.slot.rev };
      if (op === 'erase') this.eraseNext = true;
      return;
    }
    const base = jt.web?.base ?? WEB_HOME,
      pk = getPublicKey(this.sk),
      current = this.voice;
    const prev = this.slot;
    if (op !== 'read' && !prev) return;
    if ((op === 'enable' || op === 'replace') && !this.voiceOpen(op)) return;
    if (op === 'replace' && !current) return;
    this.voiceBusy = true;
    try {
      if (!(await this.homeOffers()).voiceSync || !this.mayAskHome) return;
      if ((op === 'enable' || op === 'replace') && current !== this.voice) throw Error('changed');
      this.up({ voiceSync: { ...prev, busy: true } });
      const { state, profile, at } = await voiceRequest(base, this.sk, op, prev, current);
      if (pk !== getPublicKey(this.sk) || !this.mayAskHome) return;
      this.slot = state;
      const local = this.voiceLocal,
        // a copy from before the person deleted their voice stays deleted; one stored afterwards is a new voice
        afterGone = storedAfter(this.voiceGone, at);
      if (local?.erase) {
        if (op === 'erase' || !state.stored || afterGone) {
          this.voiceLocal = { ...local, erase: undefined };
          await jt.save('voiceLocal', this.voiceLocal);
        } else this.eraseNext = true;
      }
      // A restored profile never grants new permission to share it with peers.
      if (
        profile &&
        afterGone &&
        this.voice === current &&
        !this.state.call &&
        ((!current && !local?.skip) ||
          (local?.id === current?.id && local?.rev && local.rev !== state.rev && current?.id !== profile.id)) &&
        (op === 'read' || (op === 'enable' && prev?.stored))
      ) {
        clearTimeout(this.learnSave);
        this.voice = profile;
        this.voiceLocal = { pk, rev: state.rev, id: profile.id, imported: profile.id };
        this.learned = { ...fromRecording(profile.spk), rec: false };
        await jt.save('learned', this.learned);
        if (this.voice === profile) await jt.save('voice', profile);
        this.up({ voice: this.voiceInfo() });
        this.syncSelf();
      }
      if (
        profile &&
        this.voice?.spk === profile.spk &&
        this.voice.id === profile.id &&
        (local?.rev !== state.rev || local.id !== profile.id)
      ) {
        this.voiceLocal = { pk, rev: state.rev, id: profile.id, imported: this.voiceLocal?.imported };
        await jt.save('voiceLocal', this.voiceLocal);
      }
      this.up({ voiceSync: { ...state, error: state.on && !profile } });
      if (op === 'erase' && !local?.erase) this.toast('vs.erased'); // deleting the voice already said what happens
      if ((op === 'enable' || op === 'erase') && this.kept) void this.keepWrite(true);
    } catch {
      this.up({ voiceSync: { ...this.slot, error: true } });
    } finally {
      this.voiceBusy = false;
      const pending = this.pendingEnrol;
      this.pendingEnrol = undefined;
      if (this.eraseNext) {
        this.eraseNext = false;
        if (this.slot?.stored) void this.syncVoice('erase');
      } else if (
        pending &&
        pending.id === this.voice?.id &&
        pending.rev === this.slot?.rev &&
        this.slot.on &&
        !this.state.voiceSync?.error
      )
        void this.syncVoice('replace');
    }
  }
  async enrol(pcm: Float32Array) {
    const r = await this.ai.enrol(pcm, this.state.me.hears);
    this.voice = r.profile;
    this.learned = fromRecording(r.profile.spk);
    await Promise.all([jt.save('voice', r.profile), jt.save('learned', this.learned)]);
    this.up({ voice: this.voiceInfo() });
    this.syncSelf();
    this.shareVoice();
    void this.syncVoice('replace');
    return r;
  }
  private learned?: Learned;
  private learnSave?: any;
  /** May others have a description of my voice? Only after recording one on purpose or answering the question; learning it is no permission to pass it on. */
  private voiceOpen(forSync?: VoiceOp) {
    // Separate, explicit cross-device consent. Never grants in-call sharing.
    if (forSync) return forSync === 'enable' || (forSync === 'replace' && !!this.slot?.on);
    const s = this.state.set;
    return s.voiceShare === 'all' && (!!this.learned?.rec || s.voiceAsked);
  }
  /** One of my sentences in a call. Costs nothing: its description was made anyway. */
  private learnFrom(p: { spk?: string; sec: number; conf?: number; mood: number; nonverbal?: boolean }) {
    if (!this.state.set.learnVoice || !p.spk || p.nonverbal) return;
    // without a voice to compare with, sound from the loudspeakers could pass for me
    if (!this.learned?.w && Object.values(this.state.call?.people ?? []).some(x => this.mixer.backlog(x.id) > 0))
      return;
    const had = this.learned,
      next = learn(had, { spk: p.spk, sec: p.sec, conf: p.conf, mood: p.mood });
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
  /** Deletes my voice here and the synced copy, and stops learning it again without being asked (0.7.2). */
  async deleteVoice() {
    clearTimeout(this.learnSave);
    this.voice = this.learned = undefined;
    this.voiceGone = Date.now();
    // the synced copy goes as well: now, or as soon as the server can be asked
    const erase = !this.slot || this.slot.stored;
    this.voiceLocal = { pk: getPublicKey(this.sk), skip: true, ...(erase ? { erase: true } : {}) };
    await Promise.all([
      jt.save('voiceLocal', this.voiceLocal),
      jt.save('voiceGone', this.voiceGone),
      jt.save('voice', null),
      jt.save('learned', null),
    ]);
    this.up({ voice: undefined });
    // a new voice is a new question; learning starts again only when the person switches it on
    this.setSetting({ voiceAsked: false, learnVoice: false, learnTold: true });
    this.syncSelf();
    this.shareVoice();
    this.toast('voice.deleted');
    if (erase) void this.syncVoice(this.slot ? 'erase' : 'read');
  }
  /** Sends my voice profile, or an explicit withdrawal that makes receivers erase it. */
  private shareVoice(to?: string) {
    const p = this.voice && this.voiceOpen() ? this.voice : null;
    for (const id of to ? [to] : (this.mesh?.ids() ?? [])) this.mesh?.send(id, { t: 'voice', p });
  }

  // ---- friends ------------------------------------------------------------------------------------------------------------
  private saveFriends(friends: Friend[]) {
    const was = JSON.stringify(this.state.friends.map(({ seen: _s, room: _r, ...f }) => f));
    this.up({ friends });
    const keep = friends.map(({ seen: _s, room: _r, ...f }) => f);
    void jt.save('friends', keep);
    if (JSON.stringify(keep) !== was) this.syncSoon();
  }
  private meCard() {
    const m = this.state.me;
    return {
      ...(this.state.me.rk ? { rk: this.state.me.rk } : {}),
      name: m.name,
      hue: m.hue,
      hears: m.hears,
      av: m.av ?? '',
      face: m.face,
      bio: m.bio,
      learning: m.learning,
      dnd: m.dnd,
      ...(m.from ? { from: m.from } : {}),
      ver: this.state.info?.version,
      min: OLDEST,
      ai: this.lends,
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
  /** the languages this device lists, for guessing where somebody speaks theirs (shared/marks.ts) */
  private tags: string[] = [];
  /** Countries to offer for my own language when the device could not tell: none when it did, or when the language has one main country. */
  regionChoices(): string[] {
    const l = this.state.me.hears[0];
    return l && !markOf(l)?.country ? regionChoices(l, this.tags, zone()) : [];
  }
  /** Somebody's own language and where they speak it, for the mark beside their picture (ui/flag.tsx). */
  markOf(pk: string): { lang?: Lang; from?: string } {
    const me = this.state.me;
    if (pk === me.pk) return { lang: me.hears[0], from: me.from };
    const p = this.state.call?.people.find(x => x.id === pk && x.ready),
      f = this.friend(pk),
      m = this.member(pk);
    return p
      ? { lang: p.hears[0], from: p.from ?? f?.from ?? m?.from }
      : f
        ? { lang: f.hears[0], from: f.from }
        : { lang: m?.lang, from: m?.from };
  }
  look(pk: string): Look & { pk: string; name: string } {
    const x: Look | undefined =
      pk === this.state.me.pk
        ? this.state.me
        : (this.state.call?.people.find(p => p.id === pk && p.ready) ?? this.friend(pk) ?? this.member(pk));
    return { pk, name: this.nameOf(pk), hue: x?.hue ?? hueOf(pk), av: x?.av, face: x?.face };
  }

  // ---- files (net/files.ts, renderer/filebox.ts) -------------------------------------------------------------------------------
  private fileShare!: FileShare;
  private box!: FileBox;
  private homeConf?: Promise<{ drop?: boolean; feedback?: string }>;
  /** What our server offers besides relaying: files that wait for somebody, where feedback goes. The desktop asks once, when it needs it, and not
   *  at all when it uses no servers of ours (AGENTS.md, principle 1). */
  homeOffers(): Promise<{ drop?: boolean; feedback?: string; pic?: boolean; voiceSync?: boolean }> {
    if (jt.web) return Promise.resolve(jt.web.home());
    if (!this.mayAskHome) return Promise.resolve({});
    return (this.homeConf ??= fetch(WEB_HOME + 'config.json', { signal: AbortSignal.timeout(6000) })
      .then(r => r.json())
      .then(j => ({
        drop: !!j?.drop,
        ...(typeof j?.feedback === 'string' ? { feedback: j.feedback } : {}),
        ...(j?.voiceSync ? { voiceSync: true } : {}),
        ...(j?.pic ? { pic: true } : {}),
      }))
      .catch(() => {
        this.homeConf = undefined;
        return {};
      }));
  }
  private bindFiles() {
    this.fileShare = new FileShare({
      send: (to, m) => this.signal.send(to, m, 20e3),
      ice: () => this.iceServers(),
      offers: (from, h, proof) => this.offersFile(from, h, proof),
      read: (h, a, b) => this.box.read(h, a, b),
      calling: () => !!this.state.call,
      drop: h => this.box.upload(h),
    });
    this.box = new FileBox({
      share: this.fileShare,
      dropBase: async () => ((await this.homeOffers()).drop ? (jt.web ? jt.web.base : WEB_HOME) : undefined),
      changed: (h, p) => {
        const files = { ...this.state.files };
        if (p === undefined) delete files[h];
        else files[h] = p;
        this.up({ files });
      },
    });
  }
  /** Who may have a file of mine: the friend it was written to or by, and members of a group where it was sent. */
  private offersFile(from: string, h: string, proof?: unknown) {
    if (this.blocked(from) || !this.box.has(h)) return false;
    if (this.state.dms[from]?.some(d => d.f?.h === h)) return true;
    return this.state.groups.some(
      g =>
        (g.members.some(m => m.pk === from) || proof === groupProof(g.secret)) &&
        !!this.state.gmsgs[g.secret]?.some(m => m.f?.h === h),
    );
  }
  hasFile(h: string) {
    return !!this.box?.has(h);
  }
  private urls = new Map<string, Promise<string | undefined>>();
  private ready = new Map<string, string>();
  /** the address of a file already shown in the window */
  urlNow(h: string) {
    return this.ready.get(h);
  }
  /** A file that is here, to show or play in the window. */
  fileUrl(h: string, m?: string): Promise<string | undefined> {
    if (!this.hasFile(h)) return Promise.resolve(undefined);
    let u = this.urls.get(h);
    if (!u) {
      u = jt.blobs.read('files', h).then(b => {
        const x = b ? URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], m ? { type: m } : {})) : undefined;
        if (x) this.ready.set(h, x);
        return x;
      });
      this.urls.set(h, u);
    }
    return u;
  }
  /** The words of a voice message I recorded, when this computer can recognise them; '' otherwise. */
  async transcribe(b: Blob): Promise<string> {
    if (!this.caps.hear) return '';
    try {
      const ac = new AudioContext(),
        buf = await ac.decodeAudioData(await b.arrayBuffer()).finally(() => void ac.close()),
        off = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000),
        src = off.createBufferSource();
      src.buffer = buf;
      src.connect(off.destination);
      src.start();
      const pcm = (await off.startRendering()).getChannelData(0);
      const r = await Promise.race([
        this.ai.transcribe(new Float32Array(pcm), this.state.me.hears),
        new Promise<{ text: string }>(ok => setTimeout(() => ok({ text: '' }), 15000)),
      ]);
      return r.text.trim();
    } catch {
      return '';
    }
  }
  /** Where what is written in a call belongs: the group's channel, or the conversation with the friend. A room has no lasting place. */
  whereOfCall(c = this.state.call): Where | undefined {
    if (!c) return undefined;
    if (c.group && this.group(c.group)) return { k: 'g', secret: c.group, ch: chatOf(c.ch ?? '') };
    if (c.with && this.friend(c.with)?.state === 'friend') return { k: 'd', pk: c.with };
    return undefined;
  }
  /** How many messages were new when a conversation was opened: where "new" begins. */
  private opened = new Map<string, number>();
  unreadAt(id: string) {
    return this.opened.get(id) ?? 0;
  }
  private sweepFiles() {
    const used = new Set<string>();
    for (const l of Object.values(this.state.dms)) for (const d of l) if (d.f) used.add(d.f.h);
    for (const l of Object.values(this.state.gmsgs)) for (const m of l) if (m.f) used.add(m.f.h);
    for (const x of this.state.stickers) used.add(x.h);
    void this.box.sweep(used).catch(() => {});
  }
  /** A file in a message: here already, or fetched from its sender, then from others in the group, then from our server. */
  getFile(f: FileRef, who: string, secret?: string) {
    const g = secret ? this.group(secret) : undefined,
      me = this.state.me.pk,
      from = [...new Set([who, ...(g ? [...this.around(g.secret), ...g.members.map(m => m.pk)] : [])])].filter(
        p => p !== me,
      );
    return this.box.get(f, from, g && groupProof(g.secret));
  }
  async saveFile(f: FileRef, who: string, secret?: string) {
    if (!(await this.getFile(f, who, secret))) return void this.toast(this.t('file.gone'), 'bad');
    await this.box.save(f);
  }
  /** A file the person chose, into a direct message or a group's channel. When nobody there is online it also waits on our server. */
  /** `keep`: on the server as well even when they are online, so that it arrives whenever they open it (feedback) */
  async sendFile(where: Where, file: Blob & { name?: string }, text = '', fb?: FeedbackKind, keep = false, x?: Extra) {
    if (where.k === 'call') return;
    const c = this.state.call;
    if (c && ((where.k === 'g' && where.secret === c.group) || (where.k === 'd' && where.pk === c.with)))
      this.callCount('files');
    if (file.size > MAX_FILE) return void this.toast(this.t('file.big', { a: Math.round(MAX_FILE / 1048576) }), 'bad');
    let f: FileRef;
    try {
      f = await this.box.add(file, file.name ?? 'file');
    } catch {
      return void this.toast(this.t('file.bad'), 'bad');
    }
    const me = this.state.me.pk,
      away = where.k === 'd' ? !this.online(where.pk) : !this.around(where.secret).some(p => p !== me);
    if ((away || keep) && f.s <= MAX_DROP) {
      const u = await this.box.upload(f.h);
      if (u) f = { ...f, ...u };
    }
    if (where.k === 'd') this.sendDm(where.pk, text, f, fb, x);
    else this.sendGroup(where.secret, text, where.ch, undefined, f, x);
    // whoever cannot open it is named, so that nobody waits for an answer about a file the other never saw (PROTOCOL.md, rule 3)
    const old =
      where.k === 'd'
        ? [where.pk].filter(pk => this.friend(pk)?.ver && !knows(this.friend(pk)!.ver, 'files'))
        : Object.entries(this.state.live[where.secret] ?? {}).flatMap(([pk, p]) =>
            pk !== me && p.ver && !knows(p.ver, 'files') ? [pk] : [],
          );
    if (old.length && !fb) this.toast(this.t('file.old', { a: old.map(pk => this.nameOf(pk)).join(', ') }));
    this.up({});
  }

  // ---- pictures -----------------------------------------------------------------------------------------------------------
  private keepPicture(h: string, b: Uint8Array) {
    const s = toB64(b);
    this.up({ pics: { ...this.state.pics, [h]: 'data:image/webp;base64,' + s } });
    void jt.savePicture(h, s);
  }
  private picturesInUse() {
    const s = this.state;
    return [
      ...[s.me, ...s.friends, ...s.groups, ...s.groups.flatMap(g => g.members)].flatMap(x => (x.av ? [x.av] : [])),
      ...Object.values(s.gmsgs).flatMap(l => l.flatMap(m => (m.p ? [m.p] : []))),
    ];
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
    if (!f)
      this.saveFriends([
        ...this.state.friends,
        { pk, name: '', hue: hueOf(pk), hears: [], state: 'out', added: Date.now() },
      ]);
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
    this.patchFriend(pk, { state: 'friend', seen: Date.now(), added: Date.now() }, true);
    this.signal.send(pk, { t: 'fok', ...this.meCard() }, 30e3);
    // one more friendship, counted once: by the one who accepted (server/usage.ts)
    this.sendHome('api/stat', { k: 'friend' });
    this.presence(true);
  }
  pinned(key: string) {
    return this.state.set.pins.includes(key);
  }
  /** Keeps a conversation at the top of the list, or not any more. */
  pin(key: string, on: boolean) {
    const l = this.state.set.pins.filter(x => x !== key);
    this.setSetting({ pins: on ? [key, ...l] : l });
  }
  /** No notifications for their messages; counted quietly. */
  muteFriend(pk: string, mute: boolean) {
    this.patchFriend(pk, { mute: mute || undefined }, true);
    this.syncSoon();
  }
  setNote(pk: string, note: string) {
    this.patchFriend(pk, { note: note.trim().slice(0, 32) || undefined }, true);
    this.loreSoon();
  }
  removeFriend(pk: string) {
    if (this.state.view.k === 'dm' && this.state.view.pk === pk) this.go({ k: 'home' });
    this.signal.send(pk, { t: 'fdel' }, 30e3);
    this.forget('f', pk);
    this.saveFriends(this.state.friends.filter(f => f.pk !== pk));
    const { [pk]: _gone, ...dms } = this.state.dms;
    this.up({ dms });
    void jt.save('dms', dms);
  }
  private presence(ask: boolean) {
    if (!this.state.onboarded) return;
    for (const f of this.state.friends)
      if (f.state === 'friend')
        this.signal.send(
          f.pk,
          { t: 'pres', ask, busy: !!this.state.call, dv: this.here.id, ...this.meCard() },
          ask ? 10e3 : 0,
        );
      else if (f.state === 'out') this.signal.send(f.pk, { t: 'freq', ...this.meCard(), ...this.former }, 0);
    for (const [pk, l] of Object.entries(this.state.dms))
      if (this.online(pk))
        for (const d of l) if (d.mine && d.state === 'sending') this.signal.send(pk, this.dmWire(d), 0);
  }
  online(pk: string) {
    const f = this.friend(pk);
    return !!f?.seen && Date.now() - f.seen < 100e3;
  }
  private expire() {
    if (this.state.incoming && Date.now() - this.state.incoming.at > 45e3) this.up({ incoming: undefined });
    else if (!this.state.call) this.up({});
  }
  /** A message as it travels. With a file and no words, versions before 0.6.1 show the file's name (fileLine). */
  private dmWire(d: Dm) {
    const me = this.state.me;
    return {
      t: 'dm',
      id: d.id,
      text: d.text,
      at: d.at,
      ...(d.f ? { f: d.f } : {}),
      ...(d.x ? { x: d.x } : {}),
      // feedback may reach somebody who does not know me yet: who I am comes along
      ...(d.fb ? { fb: d.fb, name: me.name, hue: me.hue, hears: me.hears, ver: this.state.info?.version } : {}),
    };
  }
  sendDm(pk: string, text: string, f?: FileRef, fb?: FeedbackKind, x?: Extra) {
    const t = text.trim().slice(0, 4000) || (f ? fileLine(f) : '');
    if (!t) return;
    const d: Dm = {
      id: token(12),
      mine: true,
      text: t,
      at: Date.now(),
      state: 'sending',
      ...(f ? { f } : {}),
      ...(fb ? { fb } : {}),
      ...(x ? { x } : {}),
    };
    this.putDm(pk, d);
    if (this.several) this.signal.mail(this.state.me.pk, { ...this.dmWire(d), t: 'mine', to: pk });
    // live if they are there, and in the mailbox for when they are not
    this.signal.mail(
      pk,
      this.dmWire(d),
      () => {
        if (this.state.dms[pk]?.find(x => x.id === d.id)?.state === 'sending')
          this.patchDm(pk, d.id, { state: 'stored' });
      },
      { push: 'msg' },
    );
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
  /** what the window asks for: a dialog by its name; set by the interface so that menus anywhere can open settings */
  ask?: (d: string) => void;
  markRead(id: string) {
    if (this.state.unread[id]) this.up({ unread: { ...this.state.unread, [id]: 0 } });
  }
  /** Opening a conversation marks it read. */
  go(view: View) {
    // a group's voice is one of its channels and is seen there
    const c = this.state.call;
    if (view.k === 'call' && c?.group && this.group(c.group))
      view = { k: 'group', secret: c.group, ch: chatOf(c.ch ?? '') };
    const id = view.k === 'dm' ? view.pk : view.k === 'group' ? spot(view.secret, view.ch) : '';
    if (id && this.state.unread[id]) this.opened.set(id, this.state.unread[id]);
    else if (id && !(this.state.view.k === view.k && JSON.stringify(this.state.view) === JSON.stringify(view)))
      this.opened.delete(id);
    this.up({ view, ...(id && this.state.unread[id] ? { unread: { ...this.state.unread, [id]: 0 } } : {}) });
    if (id && this.state.mentions[id]) {
      const { [id]: _seen, ...mentions } = this.state.mentions;
      this.up({ mentions });
    }
  }
  private reading(id: string) {
    const v = this.state.view;
    return document.hasFocus() && ((v.k === 'dm' && v.pk === id) || (v.k === 'group' && spot(v.secret, v.ch) === id));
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
    try {
      const n = new Notification(title, { body: body.slice(0, 160), icon: av && s.pics[av], silent: true });
      n.onclick = () => {
        jt.focus();
        this.go(view);
      };
    } catch {
      // browsers on phones have no such window
    }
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
  private get canText() {
    return jt.web ? this.state.set.cloud && jt.web.canText() : this.caps.translate;
  }
  /** Messages that came in while nothing could translate them. */
  private async catchUp() {
    if (!this.canText) return;
    const recent = Date.now() - 7 * 864e5;
    for (const [pk, l] of Object.entries(this.state.dms)) {
      const todo = l.slice(-30).filter(m => !m.mine && !m.out && m.at > recent && this.foreign(m.text));
      if (todo.length) await this.pushLore({ kind: 'friend', id: pk });
      for (const m of todo) {
        if (this.tryComputer(pk, m.id, m.text)) continue;
        const out = await this.translateText(m.text, this.aroundDm(pk, m.id));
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
  private async translateText(text: string, o: Setting = {}): Promise<string | undefined> {
    if (!this.foreign(text) || !this.canText) return undefined;
    return this.ai.translate(text, this.state.me.hears[0], o).catch(() => undefined);
  }
  /** What helps to understand a message: what this place is about, and the two messages before it (docs/research/11-context.md). Long messages explain
   *  themselves. A paid service only gets descriptions everybody here can read, and no other messages. */
  private setting(b: string, l: { id: string; who: string; text: string }[], id: string): Setting {
    const i = l.findIndex(m => m.id === id),
      m = l[i],
      about = b.slice(0, 500);
    if (!m || jt.web || this.caps.paid || speechUnits(m.text) >= 32) return { about };
    const who = [...new Set(l.slice(Math.max(0, i - 2), i + 1).map(x => x.who))],
      context = l
        .slice(Math.max(0, i - 2), i)
        .filter(x => !x.text.startsWith('/') && x.text !== m.text)
        .map(x => ({ who: String.fromCharCode(65 + who.indexOf(x.who)), text: x.text.slice(0, 200) }));
    return { about, ...(context.length ? { context } : {}) };
  }
  private aroundDm(pk: string, id: string) {
    const l = (this.state.dms[pk] ?? []).map(m => ({ id: m.id, who: m.mine ? 'me' : pk, text: m.text }));
    return this.setting(this.aboutOf({ kind: 'friend', id: pk }), l, id);
  }
  private aroundGroup(g: Group, m: GroupMsg) {
    return this.setting(this.aboutOf({ kind: 'group', id: g.secret }, m.c), this.messagesOf(g.secret, m.c), m.id);
  }
  /** What a conversation is about, in one sentence or two. The nearest description alone works better than several: a channel's own, then the group's,
   *  with the channel's name. Between friends: my notes about us, then what they say about themselves. */
  aboutOf(s: { kind: 'group' | 'friend' | 'room'; id: string } | undefined, ch?: string): string {
    const own = this.loreFor(s).about.trim();
    if (s?.kind === 'group') {
      const g = this.group(s.id),
        c = g && this.channel(g, ch),
        // the two every group has say nothing about the group unless somebody named them
        named = c && (c.id === '' || c.id === VOICE ? !!this.place(g!).channels.find(x => x.id === c.id)?.name : true);
      if (c?.about.trim()) return `这个频道：${c.about.trim()}`;
      const b = own || (g ? this.place(g).about.trim() : '');
      return [named ? `这个频道：${c!.name}。` : '', b && (named ? '所在的群：' : '这个群：') + b].join('');
    }
    if (s?.kind === 'friend') {
      const f = this.friend(s.id);
      // notes are between the two of us, and an introduction was written for friends: neither goes to a paid service
      if (jt.web || this.caps.paid) return '';
      return [own, f?.got?.about].filter(Boolean).join(' ') || (f?.bio ? `对方的自我介绍：${f.bio.slice(0, 200)}` : '');
    }
    return own;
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
    if (c.group) return { kind: 'group', id: c.group };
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
      if (this.state.call?.secret === s.id || this.state.call?.group === s.id) this.mesh?.sendAll({ t: 'lore', ...b });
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
      w = c?.learn[key];
    if (!c || !w) return;
    const { [key]: _x, ...learn } = c.learn;
    this.patchCall({ learn });
    // only my own words can be corrected, and I say them in other conversations as well
    this.setProfile({ words: ownWords([...this.state.me.words, w]) });
    this.toast('toast.learned');
  }
  private loreInput(at?: { kind: 'group' | 'friend'; id: string }): LoreInput {
    const c = this.state.call,
      s = at ?? this.scope(),
      b = this.loreFor(s),
      f = s?.kind === 'friend' ? this.friend(s.id) : undefined,
      g = s?.kind === 'group' ? this.state.groups.find(x => x.secret === s.id) : undefined,
      me = this.state.me;
    const paid = !!jt.web || this.caps.paid,
      people = new Map<string, LoreInput['people'][number]>(),
      add = (id: string, name: string, lang: Lang | undefined, aka: string[] = [], away = false) => {
        if (name && name !== '…' && !people.has(id))
          people.set(id, { name, lang: lang ?? scriptLang(name) ?? 'en', aka, ...(away ? { away } : {}) });
      };
    add(me.pk, me.name, me.hears[0], me.aka);
    for (const p of c?.people ?? []) add(p.id, p.name, p.hears[0], p.aka);
    // members and mutual friends get mentioned too; a paid service has no business with the names of people who aren't here
    // (as names to translate only: told to the recogniser, an absent friend's name came out of a short Korean "아…", docs/research/19-web-friend.md)
    if (!paid) for (const m of g?.members ?? []) add(m.pk, m.name, m.lang, m.aka, true);
    if (!paid)
      for (const x of this.state.friends)
        if (x.state === 'friend') add(x.pk, x.name, x.hears[0], x.note ? [x.note] : [], true);
    return {
      people: [...people.values()],
      words: [
        ...(paid ? [] : [...me.words, ...(c?.people ?? []).flatMap(p => p.words ?? [])].map(w => ({ w, aka: [] }))),
        ...(f && paid ? [] : [...b.words, ...(f?.got?.words ?? [])]),
      ],
      about: this.aboutOf(s, at ? undefined : chatOf(c?.ch ?? '')),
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
    void this.pushKnown();
  }

  // ---- public language knowledge (src/shared/lexicon.ts, server/lexicon) ---------------------------------------------------------
  /** Titles and slang come from our server, chosen by what the conversation is about; nobody chooses or sees them. */
  private knowledge = new Knowledge(jt.web && typeof location !== 'undefined' ? location.origin : WEB_HOME);
  private knownKey = '';
  private knownTimer?: any;
  /** What a place says about itself: always counts, also for names that are everyday words. */
  private focus(): string[] {
    const c = this.state.call;
    if (!c) return [];
    const g = c.group ? this.group(c.group) : undefined;
    return [c.name, g?.name ?? '', this.aboutOf(this.scope(), chatOf(c.ch ?? ''))].filter(Boolean);
  }
  // ---- what calls are like, for the operator (server/usage.ts): counts only, no identity, no names, no words ------------------------
  private uncounted = false;
  private version = '';
  private hello = '';
  /** What each program saw of a call, for the operator's counts (server/activity.ts): minutes, how it was translated, what went wrong, which
   *  features were used. Counts only: no identity, no names, no words. Reports of all who were in it become one call on the server, by a one-way
   *  tag of the room and the time; programs that use no server of ours send nothing (`mayAskHome`). */
  private callStat?: {
    tag: string;
    from: number;
    to: number;
    most: number;
    own: boolean;
    told: boolean;
    langs: Set<string>;
    n: Record<string, number>;
    lines: Map<string, { pair: string; state: string }>;
  };
  private statTimer?: any;
  private beginCallStat(secret: string) {
    this.callStat = {
      tag: tagHash('stat-call:' + secret).slice(0, 24),
      from: 0,
      to: 0,
      most: 0,
      own: isDeveloper(this.state.me.pk),
      told: false,
      langs: new Set(),
      n: {},
      lines: new Map(),
    };
  }
  /** something happened in the call once more: huh, fixes, text, pics, files, scrOk, scrFail */
  private callCount(k: string) {
    const s = this.callStat;
    if (s) s.n[k] = (s.n[k] ?? 0) + 1;
  }
  private tickCall() {
    const c = this.state.call,
      s = this.callStat;
    if (!c || !s || c.people.length === 0) return;
    const add = (k: string, n = 1) => (s.n[k] = (s.n[k] ?? 0) + n),
      now = Date.now();
    if (!s.from) s.from = now - 60e3;
    s.to = now;
    add('min');
    // who translated for me this minute: another person's computer, the community cloud, this computer, or nobody
    if (c.via?.length) {
      add('helped');
      if (c.viaWhy === 'via.cpu') add('weak');
      if (c.viaWhy === 'via.get' || c.viaWhy === 'via.broken' || c.viaWhy === 'via.starting') add('nomodel');
    } else if (this.ai.onCloud) add('cloud');
    else if (c.lost) add('none');
    else {
      add('local');
      if (this.state.engine?.onGpu) add('gpu');
    }
    add('served', c.serving ?? 0);
    s.most = Math.max(s.most, c.people.length + 1);
    s.own ||= c.people.some(p => isDeveloper(p.id));
    for (const l of [this.state.me.hears[0], ...c.people.map(p => p.hears[0])]) if (l) s.langs.add(l);
    // in a call with somebody today, listening only included (server/usage.ts fact)
    if (!s.told) {
      s.told = true;
      this.signal.tell({ call: 1 });
    }
  }
  /** a line from somebody else that needed translating for me: its languages and how it ended */
  private statLine(l: Line) {
    const s = this.callStat;
    if (!s || l.who === this.state.me.pk || !l.lang || !l.outLang || l.lang === l.outLang || l.nonverbal) return;
    if (s.lines.size < 20000) s.lines.set(l.key, { pair: `${l.lang}>${l.outLang}`, state: l.state ?? '' });
  }
  private reportCall() {
    clearInterval(this.statTimer);
    const s = this.callStat,
      c = this.state.call;
    this.callStat = undefined;
    if (!s || !s.n.min) return;
    if (c?.people.length) s.to = Date.now();
    const pairs: Record<string, number> = {},
      lat = [0, 0, 0, 0, 0, 0];
    let failed = 0,
      skipped = 0;
    for (const x of s.lines.values()) {
      pairs[x.pair] = (pairs[x.pair] ?? 0) + 1;
      if (x.state === 'failed') failed++;
      if (x.state === 'skipped') skipped++;
    }
    // first sound of each voice this computer made, after its words were there (interpreter.ts metric)
    for (const m of this.metrics)
      if (m.at >= s.from - 60e3) {
        const i = [500, 1000, 1500, 2500, 4000].findIndex(b => m.firstAudioMs < b);
        lat[i < 0 ? 5 : i]++;
      }
    this.sendHome('api/stat', {
      call: s.tag,
      from: s.from,
      to: s.to,
      people: s.most,
      own: s.own,
      langs: [...s.langs].slice(0, 8),
      pairs,
      lat,
      ...s.n,
      lines: s.lines.size,
      failed,
      skipped,
      lost: this.mesh?.lost ?? 0,
      never: this.mesh?.never ?? 0,
      // what 0.6.3 and earlier sent: minutes with others, translated by another computer, translated for others, people, languages
      min: s.n.min,
      helped: s.n.helped ?? 0,
      served: s.n.served ?? 0,
    });
  }
  /** Reports for the operator: not now when our server cannot be reached, later then, for 30 days at most (server/main.ts). */
  private statQ: { p: string; b: unknown; at: number }[] = [];
  private sendHome(p: string, body: Record<string, unknown>) {
    if (!this.mayAskHome) return;
    const b = { ...body, v: this.version, web: !!jt.web, ...(this.uncounted ? { uncounted: true } : {}) };
    void fetch((jt.web && typeof location !== 'undefined' ? location.origin + '/' : WEB_HOME) + p, {
      method: 'POST',
      body: JSON.stringify(b),
      keepalive: true,
      headers: { 'content-type': 'application/json' },
    })
      .then(r => {
        if (r.status >= 500) throw new Error('later');
        if (this.statQ.length) this.sendStats();
      })
      .catch(() => {
        this.statQ = [...this.statQ, { p, b, at: Date.now() }].slice(-50);
        void jt.save('statq', this.statQ);
      });
  }
  /** what could not be sent before */
  private sendStats() {
    const q = this.statQ.filter(x => Date.now() - x.at < 30 * 864e5);
    if (!q.length && !this.statQ.length) return;
    this.statQ = [];
    void jt.save('statq', []);
    if (this.mayAskHome) for (const x of q) this.sendHome(x.p, x.b as Record<string, unknown>);
  }
  /** A group I did something in today, once a day: a one-way tag, how many are in it and how many languages they speak, whether the developer is
   *  one of them, whether I just made it. Never who (server/activity.ts). */
  private groupsTold = new Set<string>();
  private groupStat(secret: string, made = false) {
    const g = this.group(secret);
    if (!g) return;
    const tag = tagHash('stat-group:' + secret).slice(0, 24),
      day = new Date().toISOString().slice(0, 10),
      me = this.state.me;
    if (!made && this.groupsTold.has(tag + day)) return;
    this.groupsTold.add(tag + day);
    const others = g.members.filter(m => m.pk !== me.pk);
    this.sendHome('api/stat', {
      k: 'group',
      g: tag,
      n: others.length + 1,
      ln: new Set([me.hears[0], ...others.map(m => m.lang)].filter(Boolean)).size,
      own: isDeveloper(me.pk) || others.some(m => isDeveloper(m.pk)),
      ...(made ? { made: true } : {}),
    });
  }
  /** Somebody who uses no public servers of ours asks nothing of ours either (AGENTS.md, principle 1). */
  private get mayAskHome() {
    return jt.web || (!this.state.set.turn.url && this.state.set.publicRelays);
  }
  private async pushKnown() {
    const c = this.state.call,
      t = this.talk;
    if (!c || !t || !this.mayAskHome) return;
    clearTimeout(this.knownTimer);
    // the topic may move: look again in a minute
    this.knownTimer = setTimeout(() => void this.pushKnown(), 60e3);
    const members = [...t.members.values()],
      focus = this.focus();
    await this.provideKnown({
      texts: [...focus, ...c.lines.slice(-40).map(l => l.text)],
      speakers: members.flatMap(m => (m.hears[0] ? [{ lang: m.hears[0], from: m.from }] : [])),
      langs: [...new Set(members.flatMap(m => m.hears))],
      focus,
    });
  }
  /** Chooses, fetches and hands to my engine what a conversation needs: my own call, or one my computer translates for (lend.ts). */
  private async provideKnown(o: {
    texts: string[];
    speakers: { lang: Lang; from?: string }[];
    langs: Lang[];
    focus: string[];
  }) {
    if (!this.mayAskHome) return;
    const shards = narrow(await this.knowledge.get(wanted(o)), o.langs),
      key = `${shards.map(s => s.id + s.made).join()}|${o.langs.join()}|${o.focus.join('|')}`;
    if (key === this.knownKey) return;
    this.knownKey = key;
    await this.ai.call('lexicon', { shards, focus: o.focus }).catch(() => {});
  }
  /** Before any call: what the groups I am in are about is downloaded now, so a call never waits for it. */
  private async prefetchKnown() {
    if (!this.mayAskHome || !this.state.onboarded) return;
    const me = this.state.me,
      ids = new Set<string>();
    for (const g of this.state.groups) {
      const p = this.place(g);
      for (const id of wanted({
        texts: [g.name, p.about, ...p.channels.flatMap(ch => [ch.name, ch.about])],
        speakers: [{ lang: me.hears[0], from: me.from }],
      }))
        ids.add(id);
    }
    await this.knowledge.get([...ids]);
  }

  // ---- one identity, several computers ---------------------------------------------------------------------------------------
  // Two computers that answer with the same key would throw each other out of calls and take turns in showing different profiles. So only one is in use:
  // whichever was taken into use last. They find out by themselves, over the same encrypted messages as everything else; no server keeps a list.
  private here = { id: '', since: 0 };
  private there = 0;
  /** Tells my other devices that this one is here, and whether it is in a call. Devices before 0.4.1 stop when they hear of a newer one. */
  private claim() {
    if (!this.state.onboarded || this.state.elsewhere) return;
    const c = this.state.call;
    this.signal.send(
      this.state.me.pk,
      { t: 'dev', v: 2, id: this.here.id, since: this.here.since, nm: deviceName(), ...(c ? { call: c.since } : {}) },
      0,
    );
  }
  private onSelf(d: any) {
    if (d?.t === 'dev') this.otherDevice(d);
    else if (d?.t === 'mine') this.mineElsewhere(d);
    else if (d?.t === 'sync') this.syncIn(d);
    else if (d?.t === 'minex' && isPk(d.to) && this.friend(d.to)) {
      const a = readAct({ ...d.a, who: this.state.me.pk });
      if (a) this.putActs('d:' + d.to, [a]);
    } else if (d?.t === 'stk') this.stickersIn(d);
  }

  // ---- one identity, several devices --------------------------------------------------------------------------------------
  /** devices heard from in the last minutes: in a call since */
  private live = new Map<string, { at: number; call?: number }>();
  private profileAt = 0;
  /** removed here or on another of my devices: key -> when; kept 60 days, so that a device that was away removes them too */
  private gone: { f: Record<string, number>; g: Record<string, number> } = { f: {}, g: {} };
  /** Several devices use this identity (one was heard from in the last 30 days). One alone sends nothing to itself. */
  private get several() {
    const cut = Date.now() - 30 * 864e5;
    return Object.values(this.state.devices).some(x => x.at > cut);
  }
  private otherDevice(d: any) {
    if (typeof d.id !== 'string' || d.id === this.here.id || d.id.length > 20) return;
    const known = this.state.devices[d.id],
      now = Date.now(),
      call = num(d.call, 0, now + 6e4, 0) || undefined;
    this.live.set(d.id, { at: now, call });
    if (!known || now - known.at > 60e3) {
      const devices = { ...this.state.devices, [d.id]: { n: str(d.nm, 60), at: now } };
      this.up({ devices });
      void jt.save('devs', devices);
    }
    if (!known) {
      this.claim(); // so that it learns of me as quickly
      this.syncSoon();
      // a device that appeared after this one was set up: if it is not the owner's, the card has leaked
      if (now - this.here.since > 120e3) {
        this.toast('dev.new');
        this.notify(this.t('dev.new'), this.deviceLabel(str(d.nm, 60)), { k: 'home' });
      }
    }
    // a call that began there after mine: the call has moved
    if (call && this.state.call && call > this.state.call.since) {
      this.hangup();
      this.toast('dev.moved');
    }
    if (call && this.state.incoming) this.up({ incoming: undefined });
  }
  /** Is another of my devices in a call right now? */
  private callElsewhere() {
    const now = Date.now();
    return [...this.live.values()].some(x => x.call && now - x.at < 100e3);
  }
  /** "Windows desktop", "Web · iPhone Safari": what a device of mine is, in the reader's language */
  deviceLabel(n: string) {
    if (n === 'desktop') return this.t('dev.desktop');
    const [, os = '', b = ''] = n.split(':');
    return [this.t('dev.web'), [os, b].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  }
  thisDevice() {
    return this.deviceLabel(deviceName());
  }
  /** A message I wrote on another device. */
  private mineElsewhere(d: any) {
    if (!isPk(d.to) || typeof d.id !== 'string' || typeof d.text !== 'string' || !this.friend(d.to)) return;
    const f = readFileRef(d.f);
    this.putDm(d.to, {
      id: str(d.id, 20),
      mine: true,
      text: str(d.text, 4000),
      at: num(d.at, 0, Date.now() + 6e4, Date.now()),
      ...(f ? { f } : {}),
      ...(isFeedback(d.fb) ? { fb: d.fb } : {}),
      ...(readExtra(d.x) ? { x: readExtra(d.x) } : {}),
    });
  }
  private forget(k: 'f' | 'g', id: string) {
    this.gone[k][id] = Date.now();
    void jt.save('gone', this.gone);
  }
  private syncTimer?: any;
  private syncing = false;
  private syncedAt = 0;
  private syncSoon() {
    if (this.syncing || !this.several || !this.state.onboarded) return;
    clearTimeout(this.syncTimer);
    // changes come in bursts (a presence updates many friends): at most one copy in 20 seconds
    this.syncTimer = setTimeout(() => this.syncOut(), Math.max(3000, this.syncedAt + 20e3 - Date.now()));
  }
  /** Friends, groups, profile and removals, to my other devices; in parts that fit one letter each. */
  private syncOut() {
    this.syncedAt = Date.now();
    const me = this.state.me,
      cut = Date.now() - 60 * 864e5;
    for (const k of ['f', 'g'] as const)
      for (const [id, at] of Object.entries(this.gone[k])) if (at < cut) delete this.gone[k][id];
    const head = {
        t: 'sync',
        dv: this.here.id,
        p: { ...pick(me, PROFILE_KEYS), profileAt: this.profileAt },
        gone: this.gone,
        fk: this.state.friends.map(f => f.pk),
        gk: this.state.groups.map(g => g.secret),
      },
      parts: { f: any[]; g: any[] }[] = [{ f: [], g: [] }];
    const add = (k: 'f' | 'g', x: any) => {
      const size = JSON.stringify(x).length;
      if (size > 30000) return; // one group with an enormous history of records: it follows through the group itself
      let p = parts.at(-1)!;
      if (JSON.stringify(p).length + size > 30000) parts.push((p = { f: [], g: [] }));
      p[k].push(x);
    };
    for (const { seen: _s, room: _r, ...f } of this.state.friends) add('f', f);
    for (const g of this.state.groups) add('g', g);
    parts.forEach((p, i) => this.signal.mail(me.pk, { ...(i ? { t: 'sync', dv: this.here.id } : head), ...p }));
  }
  /** What another of my devices has: joined with what is here; removals that are newer than an addition win. */
  private syncIn(d: any) {
    if (typeof d.dv !== 'string' || d.dv === this.here.id) return;
    this.syncing = true;
    let tellBack = false;
    try {
      for (const k of ['f', 'g'] as const)
        for (const [id, at] of Object.entries(d.gone?.[k] ?? {}))
          if (typeof id === 'string' && num(at, 0, Date.now() + 6e4, 0) > (this.gone[k][id] ?? 0))
            this.gone[k][id] = num(at, 0, Date.now() + 6e4, 0);
      void jt.save('gone', this.gone);
      const p = d.p;
      if (p && typeof p === 'object' && num(p.profileAt, 0, Date.now() + 6e4, 0) > this.profileAt) {
        const fresh = readProfile(p),
          previous = this.state.me.hears.join();
        this.profileAt = num(p.profileAt, 0, Date.now() + 6e4, 0);
        this.up({ me: { ...this.state.me, ...fresh } });
        for (const k of Object.keys(fresh)) void jt.save(k, (fresh as any)[k] ?? null);
        void jt.save('profileAt', this.profileAt);
        this.announceSoon();
        this.refreshProfile(previous !== this.state.me.hears.join());
      } else if (p && num(p.profileAt, 0, Date.now() + 6e4, 0) < this.profileAt) tellBack = true;
      const removedF = (f: Friend) => (this.gone.f[f.pk] ?? 0) > (f.added ?? 0),
        removedG = (g: Group) => (this.gone.g[g.secret] ?? 0) > (g.at ?? 0);
      const theirF = (Array.isArray(d.f) ? d.f : []).filter(
          (f: any) => f && isPk(f.pk) && ['friend', 'in', 'out'].includes(f.state) && f.pk !== this.state.me.pk,
        ),
        joinedF = mergeCard({ sk: 1, friends: this.state.friends }, { friends: theirF }, true).friends as Friend[],
        friends = joinedF.filter(f => !removedF(f));
      const before = new Set(this.state.friends.map(f => f.pk));
      if (JSON.stringify(friends) !== JSON.stringify(this.state.friends)) {
        const left = this.state.friends.filter(f => removedF(f)).map(f => f.pk);
        this.saveFriends(friends);
        if (left.length) {
          const dms = { ...this.state.dms };
          for (const pk of left) delete dms[pk];
          this.up({ dms });
          void jt.save('dms', dms);
        }
        if (friends.some(f => !before.has(f.pk))) this.presence(true);
      }
      const theirG = (Array.isArray(d.g) ? d.g : []).filter(
          (g: any) => g && typeof g.secret === 'string' && parseInvite(g.secret) && typeof g.name === 'string',
        ),
        joinedG = mergeCard({ sk: 1, groups: this.state.groups }, { groups: theirG }, true).groups as Group[],
        groups = activeGroups(
          joinedG.filter(g => !removedG(g)),
          this.state.moved,
        ),
        had = new Set(this.state.groups.map(g => g.secret));
      if (JSON.stringify(groups) !== JSON.stringify(this.state.groups)) {
        for (const g of this.state.groups) if (removedG(g)) this.signal.exit(g.secret);
        for (const g of groups) if (!had.has(g.secret)) this.signal.enter(g.secret);
        this.saveGroups(groups);
        if (groups.some(g => !had.has(g.secret))) this.beat(true);
      }
      // the other device lacks something of mine: it gets a copy back once
      if (Array.isArray(d.fk) && this.state.friends.some(f => !d.fk.includes(f.pk))) tellBack = true;
      if (Array.isArray(d.gk) && this.state.groups.some(g => !d.gk.includes(g.secret))) tellBack = true;
      if (['f', 'g'].some(k => Object.entries(this.gone[k as 'f']).some(([id, at]) => (d.gone?.[k]?.[id] ?? 0) < at)))
        tellBack = true;
    } finally {
      this.syncing = false;
    }
    if (tellBack) this.syncSoon();
  }
  /** Friends see the best of my devices: what any of them can do, and in a call if any of them is. */
  private seenDevs = new Map<string, Map<string, { ai: number; busy: boolean; at: number }>>();
  private devsOf(from: string, d: any) {
    let m = this.seenDevs.get(from);
    if (!m) this.seenDevs.set(from, (m = new Map()));
    const now = Date.now(),
      prev = typeof d.dv === 'string' ? m.get(d.dv) : undefined;
    if (typeof d.dv === 'string')
      m.set(d.dv.slice(0, 20), {
        ai: d.ai !== undefined ? num(d.ai, 0, 3, 0) : (prev?.ai ?? 0),
        busy: d.t === 'pres' ? !!d.busy : (prev?.busy ?? false),
        at: now,
      });
    for (const [k, v] of m) if (now - v.at > 100e3) m.delete(k);
    return m;
  }
  private ableFrom(from: string, d: any) {
    if (typeof d.dv !== 'string') return this.ableNow(from, num(d.ai, 0, 3, 0));
    this.ableNow(from, Math.max(0, ...[...this.devsOf(from, d).values()].map(x => x.ai)));
  }
  private busyOf(from: string, d: any) {
    if (typeof d.dv !== 'string') return !!d.busy;
    return [...this.devsOf(from, d).values()].some(x => x.busy);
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
  // ---- thanks for supporting JustChat on Ko-fi ----------------------------------------------------------------------------------
  private get ourServer() {
    return jt.web && typeof location !== 'undefined' ? location.origin + '/' : WEB_HOME;
  }
  /** My own badge: the thank-you code to write on Ko-fi, whether a gift has arrived, whether the badge shows. Signed by my identity. */
  async support(a: { a: 'state' } | { a: 'claim'; tx: string } | { a: 'show'; show: boolean }) {
    const e = finalizeEvent(
      { kind: 25057, created_at: Math.floor(Date.now() / 1000), tags: [], content: JSON.stringify(a) },
      this.sk,
    );
    const r = await fetch(this.ourServer + 'api/supporter', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(e),
    });
    const j: { ok: boolean; why?: string; code?: string; supporter?: boolean; show?: boolean } = await r.json();
    if (!j.ok) throw new Error(j.why ?? 'failed');
    if (j.supporter !== undefined) this.badgeAt.delete(this.state.me.pk);
    void this.lookBadges();
    return j;
  }
  /** The community's month as our server tells everybody: whether the community cloud works, and how much is left (0..1). */
  async poolStatus(): Promise<{ on: boolean; left?: number } | undefined> {
    return fetch(this.ourServer + 'api/pool')
      .then(r => (r.ok ? r.json() : undefined))
      .catch(() => undefined);
  }
  private badgeAt = new Map<string, number>();
  /** Who of the people I see shows a supporter badge. Asked of our server for at most 100 people at a time, each again after six hours. */
  private async lookBadges() {
    const now = Date.now(),
      pks = [
        this.state.me.pk,
        ...this.state.friends.map(f => f.pk),
        ...(this.state.call?.people.map(p => p.id) ?? []),
      ].filter(
        (pk, i, l) =>
          /^[0-9a-f]{64}$/.test(pk) && l.indexOf(pk) === i && now - (this.badgeAt.get(pk) ?? 0) > 6 * 3600e3,
      );
    if (!pks.length) return;
    for (const pk of pks.slice(0, 100)) this.badgeAt.set(pk, now);
    const got: string[] = await fetch(this.ourServer + 'api/badges?pk=' + pks.slice(0, 100).join(','))
      .then(r => (r.ok ? r.json() : []))
      .catch(() => []);
    const b = { ...this.state.badges };
    for (const pk of pks.slice(0, 100)) delete b[pk];
    for (const pk of Array.isArray(got) ? got : []) if (typeof pk === 'string') b[pk] = 1;
    if (JSON.stringify(b) !== JSON.stringify(this.state.badges)) this.up({ badges: b });
  }
  /** Pushes to this browser while the page is closed, or no longer. */
  async setPush(on: boolean) {
    const sign = (endpoint: string) =>
        finalizeEvent({ kind: 25056, created_at: Math.floor(Date.now() / 1000), tags: [], content: endpoint }, this.sk),
      r = (await jt.web?.push(on, sign)) ?? 'failed';
    if (r === 'ok') this.setSetting({ push: on });
    else {
      this.setSetting({ push: false });
      if (on) this.toast(r === 'denied' ? 'push.denied' : 'push.failed', 'bad');
    }
  }
  /** A recovery code is made here and shown once; only its public half is kept and told to friends, once it is saved. */
  newRecovery() {
    return newRecovery();
  }
  keepRecovery(pk: string) {
    if (!isPk(pk)) return;
    this.up({ me: { ...this.state.me, rk: pk } });
    void jt.save('rk', pk);
    this.presence(false);
    this.syncSoon();
  }
  /** The identity card leaked: a new key, which friends who know my recovery code accept without asking, and which retires the old one. */
  async recover(code: string): Promise<boolean> {
    const rsk = recoverySk(code);
    if (!rsk || !this.state.me.rk || getPublicKey(rsk) !== this.state.me.rk) return false;
    const sk = generateSecretKey(),
      proof = finalizeEvent(
        {
          kind: RECOVERED,
          created_at: Math.floor(Date.now() / 1000),
          tags: [['p', getPublicKey(sk)]],
          content: this.state.me.pk,
        },
        rsk,
      );
    this.hangup();
    await jt.save('recovered', JSON.stringify(proof));
    await jt.save('rk', null); // used: the new identity makes its own
    await jt.cardRenew(bytesToHex(sk));
    return true;
  }
  /** Keys that their owners retired with a recovery code: nothing from them counts any more. */
  private revoked = new Set<string>();
  /** Says in every request to old friends who I was. */
  private former?: { was: string; proof: string; rv?: string };
  private static moved(sk: Uint8Array, to: string) {
    const e = finalizeEvent(
      { kind: MOVED, created_at: Math.floor(Date.now() / 1000), tags: [['p', to]], content: 'moved' },
      sk,
    );
    return { was: e.pubkey, proof: JSON.stringify(e) };
  }
  /** A move to a new key signed with the recovery code this friend showed me before: it is them, without asking. */
  private recovered(from: string, was: string, d: any) {
    const rk = this.friend(was)?.rk;
    if (!rk) return false;
    try {
      const e = JSON.parse(str(d.rv, 2000));
      return e.kind === RECOVERED && e.pubkey === rk && e.content === was && e.tags[0]?.[1] === from && verifyEvent(e);
    } catch {
      return false;
    }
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
  private onSignal({ from, data: d, room, late }: Envelope) {
    if (!d || typeof d !== 'object') return;
    // out of a mailbox: only what is meant to wait counts, never a call, a presence or a request that has passed
    if (late && !LATE.has(d.t)) return;
    if (this.revoked.has(from)) return;
    if (from === this.state.me.pk) return this.onSelf(d);
    if (room) this.onGroup(from, d, room);
    if (this.mesh?.handle(from, d, room) || this.lend?.handle(from, d, room)) return;
    if (room) return;
    if (this.pictures.handle(from, d)) return;
    if (this.fileShare.handle(from, d)) return;
    if (this.share.handle(from, d, this.friend(from)?.state === 'friend')) return;
    const f = this.friend(from),
      card = readCard(from, d),
      isFriend = f?.state === 'friend';
    if (isFriend || f?.state === 'out') this.pictures.want(from, card.av);
    // their recovery code: the first one I see is the one that counts
    if (f && !f.rk && isPk(d.rk) && (isFriend || f.state === 'out')) this.patchFriend(from, { rk: d.rk }, true);
    if (d.ai !== undefined) this.ableFrom(from, d);
    switch (d.t) {
      case 'typ':
        if (isFriend) this.heardTyping(placeKey({ k: 'd', pk: from }), from, !!d.on);
        break;
      case 'freq':
        if (isFriend) {
          this.signal.send(from, { t: 'fok', ...this.meCard() });
          this.patchFriend(from, { ...card, seen: Date.now() }, true);
        } else if (f?.state === 'out') {
          this.patchFriend(from, { ...card, state: 'friend', seen: Date.now() }, true);
          this.signal.send(from, { t: 'fok', ...this.meCard() });
        } else if (!f && !this.blocked(from) && this.state.friends.filter(x => x.state === 'in').length < 30) {
          const was = this.cameFrom(from, d);
          if (was && this.friend(was)?.state === 'friend' && this.recovered(from, was, d)) {
            this.saveFriends([...this.state.friends, { pk: from, ...card, state: 'in', added: Date.now(), was }]);
            this.revoked.add(was);
            void jt.save('revoked', [...this.revoked]);
            this.accept(from);
            this.toast('f.recovered');
            break;
          }
          this.saveFriends([
            ...this.state.friends,
            {
              pk: from,
              ...card,
              state: 'in',
              added: Date.now(),
              ...(was && this.friend(was)?.state === 'friend' ? { was } : {}),
            },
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
          this.patchFriend(from, { ...card, seen: Date.now(), room: this.busyOf(from, d) }, changed);
          if (d.ask)
            this.signal.send(from, { t: 'pres', busy: !!this.state.call, dv: this.here.id, ...this.meCard() }, 0);
          if (wasOff) setTimeout(() => this.presence(false), 300);
        }
        break;
      case 'dm':
        if (this.blocked(from)) break;
        if (!isFriend && isFeedback(d.fb) && this.takesFeedback && typeof d.id === 'string')
          this.feedbackFrom(from, card);
        if (
          (isFriend || this.friend(from)?.state === 'friend') &&
          typeof d.text === 'string' &&
          typeof d.id === 'string'
        ) {
          // the writer may be gone by now: the receipt waits for them as well
          this.signal.mail(from, { t: 'dmok', id: d.id });
          const file = readFileRef(d.f);
          const m: Dm = {
            id: str(d.id, 20),
            mine: false,
            text: str(d.text, 4000),
            at: num(d.at, 0, Date.now() + 6e4, Date.now()),
            ...(file ? { f: file } : {}),
            ...(isFeedback(d.fb) ? { fb: d.fb } : {}),
            ...(readExtra(d.x) ? { x: readExtra(d.x) } : {}),
          };
          if (this.putDm(from, m)) {
            if (file && (file.s <= AUTO_BYTES || file.u)) void this.getFile(file, from);
            this.heardTyping(placeKey({ k: 'd', pk: from }), from, false);
            this.count(from);
            // a pile of old mail after a long time away is counted, not announced one by one
            if ((!late || Date.now() - m.at < 3600e3) && !f?.mute)
              this.notify(this.nameOf(from), m.text, { k: 'dm', pk: from }, this.friend(from)?.av);
            if (m.x?.v && file && !m.text) void this.hearVoice({ k: 'd', pk: from }, m.id, file, from);
            if (file && m.text === fileLine(file)) break;
            if (this.tryComputer(from, m.id, m.text)) break;
            void (this.state.call ? Promise.resolve() : this.pushLore({ kind: 'friend', id: from }))
              .then(() => this.translateText(m.text, this.aroundDm(from, m.id)))
              .then(out => {
                if (out) this.patchDm(from, m.id, { out });
                else this.askOut(from, m.id, m.text);
              });
          }
        }
        break;
      case 'dmx':
        if (isFriend) {
          const a = readAct({ ...d.a, who: from });
          if (a) this.putActs('d:' + from, [a]);
        }
        break;
      case 'trq':
        void this.translateFor(from, d);
        break;
      case 'tra':
        this.gotOut(from, d);
        break;
      case 'lend?':
        if (isFriend && typeof d.secret === 'string' && parseInvite(d.secret))
          this.lendAsked(from, d.secret, str(d.name, 40));
        break;
      case 'lend':
        if (this.state.call?.asked === from && this.state.call.secret === d.secret && !d.ok) {
          this.able.set(from, 1);
          this.patchCall({ asked: undefined });
          this.toast('help.no');
          this.lostSoon();
        }
        break;
      case 'dmok':
        if (this.state.dms[from]?.find(x => x.id === str(d.id, 20))?.mine)
          this.patchDm(from, str(d.id, 20), { state: 'sent' });
        break;
      case 'ring':
        if (!isFriend || this.blocked(from) || typeof d.secret !== 'string' || !parseInvite(d.secret)) break;
        if (this.state.me.dnd) this.signal.send(from, { t: 'nope', secret: d.secret, busy: 1 });
        else if (!this.state.call && this.callElsewhere())
          break; // that device says it is busy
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
        if (Array.isArray(d.m)) this.addGroup(g.secret, d.m.slice(0, 80), false, from);
        if (Array.isArray(d.ga))
          this.putActs(
            'g:' + g.secret,
            d.ga.slice(0, 400).flatMap((a: unknown) => readAct(a, groupProof(g.secret)) ?? []),
          );
        this.takeRecs(g.secret, d.p, d.f, from);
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
      case 'group': {
        const old = typeof d.was === 'string' ? this.state.groups.find(g => groupProof(g.secret) === d.was) : undefined,
          f = provenFounder(str(d.secret, 20), d.f);
        // the founder moved the group; in a group that had none, any member may have founded it anew
        const fromMember = old && !old.founder && old.members.some(m => m.pk === from);
        if (old && f && (old.founder?.pk === from || fromMember) && f.pk === from) {
          if (this.currentGroup(d.secret) === d.secret && old.secret !== d.secret) {
            const existing = this.group(d.secret);
            this.succeed(old, existing ?? { ...old, secret: d.secret, founder: f, recs: [] });
          }
          break;
        }
        if (
          isFriend &&
          typeof d.secret === 'string' &&
          parseInvite(d.secret) &&
          this.currentGroup(d.secret) === d.secret &&
          !this.state.groups.some(g => g.secret === d.secret)
        ) {
          const label = str(d.label, 40) || 'Group';
          this.addToGroups({
            secret: d.secret,
            name: label,
            members: [{ pk: from, name: this.friend(from)!.name, hue: card.hue, av: card.av, face: card.face }],
            at: Date.now(),
            founder: f,
          });
          this.notify(label, this.t('toast.group'), { k: 'group', secret: d.secret });
          this.toast('toast.group');
        }
        break;
      }
    }
  }
  // Boot hides pre-existing duplicates, not a migration. Preserve those records on ordinary saves,
  // but never reactivate a retired membership when its successor is explicitly left.
  private hiddenGroups: Group[] = [];
  private saveGroups(groups: Group[]) {
    this.hiddenGroups = this.hiddenGroups.filter(g => successor(g.secret, groups, this.state.moved) !== g.secret);
    this.up({ groups });
    void jt.save('groups', [...groups, ...this.hiddenGroups]);
    this.syncSoon();
  }
  createGroup(name: string, pks: string[]) {
    const { secret, founder } = found(this.state.me.pk),
      g: Group = {
        secret,
        founder,
        name: name.trim().slice(0, 40),
        at: Date.now(),
        members: pks.map(p => ({ pk: p, name: this.friend(p)?.name ?? '', hue: this.friend(p)?.hue ?? 0 })),
      };
    this.addToGroups(g);
    this.inviteToGroup(g, pks);
    this.groupStat(g.secret, true);
    return g;
  }
  private currentGroup(secret: string) {
    return successor(secret, this.state.groups, this.state.moved);
  }
  private addToGroups(g: Group) {
    if (this.currentGroup(g.secret) !== g.secret || this.group(g.secret)) return;
    this.saveGroups([g, ...this.state.groups]);
    this.signal.enter(g.secret);
    setTimeout(() => this.beat(true, g.secret), 400);
  }
  /** An invitation to a place that stays: keep it, and go there. */
  keepGroup(secret: string, name: string) {
    secret = this.currentGroup(secret);
    if (!this.state.groups.some(g => g.secret === secret))
      this.addToGroups({ secret, name: name || 'Group', members: [], at: Date.now() });
    this.up({ invite: undefined });
    this.go({ k: 'group', secret });
  }

  // ---- the group's own channel ----------------------------------------------------------------------------------------------
  // Everybody in a group listens to one encrypted channel: who is around, who is in the voice room, messages, name and picture.
  private beat(ask: boolean, only?: string) {
    if (!this.state.onboarded || this.leaving) return;
    for (const g of this.state.groups)
      if (!only || g.secret === only)
        this.signal.broadcast(g.secret, {
          t: 'ghi',
          ...this.meCard(),
          aka: this.state.me.aka,
          meta: g.metaAt ?? 0,
          lore: g.lore?.at ?? 0,
          p: digest(g.recs ?? []),
          f: g.founder,
          ad: actsDigest(this.state.acts['g:' + g.secret] ?? []),
          ...(ask ? { have: inventory(this.state.gmsgs[g.secret] ?? []) } : {}),
        });
  }
  private onGroup(from: string, d: any, secret: string) {
    const moved = this.state.moved.find(m => m.secret === secret);
    if (moved && d.t === 'ghi' && moved.keep.includes(from)) this.tellMoved(from, moved);
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g) return;
    const now = Date.now(),
      was = this.state.live[secret]?.[from];
    if (d.ai !== undefined) this.ableFrom(from, d);
    if (d.t === 'hello' || d.t === 'bye')
      this.setLive(secret, from, {
        seen: now,
        voice: d.t === 'hello' ? now + 30e3 : 0,
        ver: was?.ver,
        show: d.t === 'hello' && !was?.ch && was?.show,
      });
    else if (d.t === 'gin')
      this.setLive(secret, from, {
        seen: now,
        voice: typeof d.c === 'string' ? now + 50e3 : 0,
        ch: typeof d.c === 'string' ? str(d.c, 8) : undefined,
        show: !!d.s,
        muted: !!d.m,
        active: !!d.a,
        ver: was?.ver,
      });
    else if (d.t === 'gkick') this.kicked(g, d.r);
    else if (d.t === 'gbye') {
      // somebody left this group (0.6.24): not a member any more. Only ever about the sender itself.
      if (g.members.some(m => m.pk === from))
        this.saveGroups(
          this.state.groups.map(x => (x === g ? { ...g, members: g.members.filter(m => m.pk !== from) } : x)),
        );
      const { [from]: _left, ...stay } = this.state.live[secret] ?? {};
      this.up({ live: { ...this.state.live, [secret]: stay } });
    } else if (d.t === 'gp') this.takeRecs(secret, d.r, d.f, from);
    else if (d.t === 'ghi') {
      const c = readCard(from, d);
      this.setLive(secret, from, { ...was, seen: now, voice: was?.voice ?? 0, ver: c.ver ?? '0.2.0' });
      if (!g.founder && d.f) this.takeRecs(secret, [], d.f);
      const { name, hue, av, face } = c;
      this.roster(secret, from, { name, hue, av, face, lang: c.hears[0], from: c.from, aka: akas(d.aka) });
      this.pictures.want(from, av, groupProof(secret));
      // also makes up for a picture of the group that did not arrive the first time
      if (d.meta === g.metaAt) this.pictures.want(from, g.av, groupProof(secret));
      this.hand(from, g, d);
      // somebody new here: say who I am, and ask for what I may have missed
      if (!was || now - was.seen > 2 * GROUP_BEAT)
        setTimeout(() => this.beat(Array.isArray(d.have), secret), 500 + Math.random() * 1500);
    } else if (d.t === 'gm') this.addGroup(secret, [d.m], true, from);
    else if (d.t === 'ga') {
      const a = readAct(d.a, groupProof(secret));
      if (a && a.who === from) this.putActs('g:' + secret, [a]);
    } else if (d.t === 'gtyp') this.heardTyping(placeKey({ k: 'g', secret, ch: str(d.c, 8) }), from, !!d.on);
    else if (d.t === 'gmeta') this.takeMeta(from, g, d);
    else if (d.t === 'glore') {
      const b = background(d);
      if (b && b.at > (g.lore?.at ?? 0)) this.storeLore({ kind: 'group', id: secret }, b);
    }
  }
  /** Whoever is out of date gets what they miss; in a large group a few answers are enough. */
  private hand(to: string, g: Group, d: any) {
    const old = typeof d.p !== 'string',
      m = Array.isArray(d.have) ? missing(this.state.gmsgs[g.secret] ?? [], d.have, old) : [],
      recs = !old && !!g.recs?.length && d.p !== digest(g.recs),
      meta = (g.metaAt ?? 0) > num(d.meta, 0, 1e15, 0),
      lore = (g.lore?.at ?? 0) > num(d.lore, 0, 1e15, 0),
      mine = this.state.acts['g:' + g.secret] ?? [],
      // they know acts (0.6.5) and have other ones: the newest of mine that fit, they keep what they have
      ga = typeof d.ad === 'string' && d.ad !== actsDigest(mine) ? fitting(mine, 20_000) : [];
    if (
      !(m.length || meta || lore || recs || ga.length) ||
      Math.random() > 3 / Math.max(3, this.around(g.secret).length)
    )
      return;
    const msg = {
      t: 'gsync',
      g: groupProof(g.secret),
      m,
      ...(meta ? { meta: this.metaOf(g) } : {}),
      ...(lore ? { lore: g.lore } : {}),
      ...(recs ? { p: g.recs, f: g.founder } : {}),
      ...(ga.length ? { ga } : {}),
    };
    setTimeout(() => this.signal.send(to, msg, 15e3), 200 + Math.random() * 900);
  }
  private setLive(secret: string, pk: string, p: Presence) {
    this.up({ live: { ...this.state.live, [secret]: { ...this.state.live[secret], [pk]: p } } });
  }
  /** Who is in the group's voice room right now, without me. */
  inVoice(secret: string, ch?: string): string[] {
    const c = this.state.call,
      mine = c?.group === secret ? (c.ch ?? '') : undefined,
      now = Date.now(),
      there = Object.entries(this.state.live[secret] ?? {}).flatMap(([pk, p]) =>
        p.voice > now && (ch === undefined || (p.ch ?? '') === ch) && (p.ch ?? '') !== mine ? [pk] : [],
      );
    // in my own room the connections are the better source
    if (mine !== undefined && (ch === undefined || ch === mine))
      there.push(...c!.people.filter(p => !p.helper && !there.includes(p.id)).map(p => p.id));
    return there;
  }
  /** Is somebody showing a screen in this room? */
  showing(secret: string, ch: string): boolean {
    const l = this.state.live[secret] ?? {};
    return this.inVoice(secret, ch).some(pk => l[pk]?.show);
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
    if (g.founder && !this.mayManage(g, from)) return; // signed records say it better; this is for versions before 0.3.0
    const name = str(m.name, 40).trim() || g.name,
      av = pic(m.av);
    this.saveGroups(this.state.groups.map(x => (x.secret === g.secret ? { ...x, name, av, metaAt: at } : x)));
    if (this.state.call?.group === g.secret) this.patchCall({ name: this.callName(g.secret, this.state.call.ch) });
    this.pictures.want(from, av, groupProof(g.secret));
  }
  /** Name and picture belong to everybody in the group; the latest change wins. Muting is mine alone. */
  setGroup(secret: string, p: { name?: string; picture?: Uint8Array | null; mute?: boolean; about?: string }) {
    const g = this.state.groups.find(x => x.secret === secret);
    if (!g) return;
    const next: Group = { ...g };
    if (p.mute !== undefined) next.mute = p.mute;
    if (p.name !== undefined) next.name = p.name.trim().slice(0, 40) || g.name;
    if (p.picture !== undefined) {
      next.av = p.picture ? pictureHash(p.picture) : undefined;
      if (p.picture) this.keepPicture(next.av!, p.picture);
    }
    const was = this.place(g).about,
      about = p.about === undefined ? was : p.about.slice(0, 500),
      shared = next.name !== g.name || next.av !== g.av || about !== was;
    if (shared && !this.mayManage(g)) return;
    this.saveGroups(this.state.groups.map(x => (x.secret === secret ? next : x)));
    if (!shared) return;
    this.write(secret, ['meta', { name: next.name, av: next.av ?? '', about }]);
    const now = this.group(secret)!;
    this.signal.broadcast(secret, { t: 'gmeta', ...this.metaOf(now) }); // for versions before 0.3.0
  }
  sendGroup(secret: string, text: string, ch?: string, picture?: Uint8Array, f?: FileRef, x?: Extra) {
    const t = text.trim();
    if (!t && !picture && !f) return;
    this.groupStat(secret);
    const p = picture && pictureHash(picture);
    if (picture && p) this.keepPicture(p, picture);
    const m = signMessage(secret, this.sk, t, Date.now(), ch || undefined, p, f, x);
    this.learnWord(t, { kind: 'group', id: secret });
    this.addGroup(secret, [m]);
    this.signal.broadcast(secret, { t: 'gm', m: wire(m) });
    return m;
  }
  /** `from`: who handed the messages over; a picture in one is asked of them, or of its author. */
  private addGroup(secret: string, raw: unknown[], live = false, from?: string) {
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
      if (m.who !== me) this.heardTyping(placeKey({ k: 'g', secret, ch: m.c ?? '' }), m.who, false);
      if (m.p) this.pictures.want(from ?? m.who, m.p, groupProof(secret), true);
      // small files come by themselves, and stickers, which are no use when they have to be asked for
      if (m.f && m.who !== me && (m.f.s <= AUTO_BYTES / 8 || m.f.u || (m.x?.s && m.f.s <= STICKER_BYTES)))
        void this.getFile(m.f, m.who, secret);
      if (this.state.call?.group === secret && (this.state.call.ch ?? '') === (m.c ?? ''))
        this.putChat({ id: m.id.slice(0, 16), who: m.who, text: clean(m.text), at: m.at, mine: m.who === me });
      if (m.who === me) continue;
      if (m.x?.v && m.f && !m.text) void this.hearVoice({ k: 'g', secret, ch: m.c ?? '' }, m.id, m.f, m.who);
      this.count(spot(secret, m.c));
      if (this.mentionsMe(m.x)) {
        if (!this.reading(spot(secret, m.c))) this.up({ mentions: { ...this.state.mentions, [spot(secret, m.c)]: 1 } });
        if (live && g.mute)
          this.notify(g.name, `${this.nameOf(m.who)}: ${clean(m.text)}`, { k: 'group', secret, ch: m.c }, g.av);
      }
      void this.translateGroup(secret, m);
    }
    const last = fresh.filter(m => m.who !== me).at(-1);
    if (last && live && !g.mute)
      this.notify(
        [g.name, this.channel(g, last.c)?.name].filter(Boolean).join(' · '),
        `${this.nameOf(last.who)}: ${clean(last.text) || (last.f ? fileLine(last.f) : '🖼')}`,
        { k: 'group', secret, ch: last.c },
        g.av,
      );
  }
  private picTry = 0;
  /** A picture in a group message that has not arrived: its author first, then, every time it is still missing, somebody else from there. */
  fetchPicture(secret: string | undefined, m: { who: string; p?: string }) {
    const g = secret ? this.group(secret) : undefined;
    if (!m.p || this.state.pics[m.p]) return;
    // a guest in a group's call: only the author, who is here
    if (!g)
      return void (
        this.state.call?.people.some(p => p.id === m.who) && this.pictures.want(m.who, m.p, undefined, true)
      );
    const me = this.state.me.pk,
      from = [
        ...new Set([m.who, ...(this.state.call?.people.map(p => p.id) ?? []), ...g.members.map(x => x.pk)]),
      ].filter(pk => pk !== me);
    if (from.length) this.pictures.want(from[this.picTry++ % from.length], m.p, groupProof(g.secret), true);
  }
  private async translateGroup(secret: string, m: GroupMsg) {
    if (!m.text || !this.foreign(m.text) || this.tryComputer(m.who, m.id, m.text, secret)) return;
    if (!this.state.call) await this.pushLore({ kind: 'group', id: secret });
    const g = this.group(secret),
      out = await this.translateText(m.text, g && this.aroundGroup(g, m));
    if (out) this.putOut(secret, m.id, out);
    else this.askOut(m.who, m.id, m.text, secret);
  }
  private putOut(secret: string, id: string, out: string) {
    const l = (this.state.gmsgs[secret] ?? []).map(x => (x.id === id ? { ...x, out } : x));
    this.up({ gmsgs: { ...this.state.gmsgs, [secret]: l } });
    void jt.save('gmsgs', this.state.gmsgs);
    this.patchChat(id.slice(0, 16), out);
  }

  // ---- what is done with messages after they were written (0.6.5, net/acts.ts) -----------------------------------------------
  private mentionsMe(x?: Extra) {
    return !!x?.at && (x.at.includes(this.state.me.pk) || x.at.includes('all'));
  }
  /** React, correct, withdraw, pin or vote. */
  act(w: Where, to: string, k: ActKind, v = '') {
    const at = Date.now();
    if (w.k === 'd') {
      const a: Act = { id: token(12), who: this.state.me.pk, at, to, k, v };
      this.putActs('d:' + w.pk, [a]);
      const { who: _me, ...out } = a;
      this.signal.mail(w.pk, { t: 'dmx', a: out });
      if (this.several) this.signal.mail(this.state.me.pk, { t: 'minex', to: w.pk, a: out });
    } else if (w.k === 'g') {
      const a = signAct(groupProof(w.secret), this.sk, { at, to, k, v, ...(w.ch ? { c: w.ch } : {}) });
      this.putActs('g:' + w.secret, [a]);
      this.signal.broadcast(w.secret, { t: 'ga', a });
    }
  }
  private putActs(key: string, more: Act[]) {
    const have = this.state.acts[key] ?? [],
      all = mergeActs(have, more);
    if (all === have) return;
    this.up({ acts: { ...this.state.acts, [key]: all } });
    void jt.save('acts', this.state.acts);
    // corrected words of somebody else: translated again
    const me = this.state.me.pk;
    for (const a of more) if (a.k === 'e' && a.who !== me && all.includes(a)) void this.translateEdit(key, a);
  }
  private async translateEdit(key: string, a: Act) {
    const out = await this.translateText(a.v);
    if (!out) return;
    if (key.startsWith('d:')) {
      const pk = key.slice(2);
      if (this.state.dms[pk]?.some(m => m.id === a.to)) this.patchDm(pk, a.to, { out, outOf: a.v });
    } else {
      const secret = key.slice(2),
        l = (this.state.gmsgs[secret] ?? []).map(x => (x.id === a.to ? { ...x, out, outOf: a.v } : x));
      this.up({ gmsgs: { ...this.state.gmsgs, [secret]: l } });
      void jt.save('gmsgs', this.state.gmsgs);
    }
  }
  private folded = new Map<string, { acts: Act[]; msgs: unknown; out: Map<string, Outcome> }>();
  /** What the acts left of each message in a conversation. */
  outcomes(w: Where): Map<string, Outcome> {
    const key = actsKey(w),
      acts = this.state.acts[key] ?? [],
      msgs = w.k === 'd' ? this.state.dms[w.pk] : w.k === 'g' ? this.state.gmsgs[w.secret] : undefined,
      was = this.folded.get(key);
    if (!acts.length || !msgs) return new Map();
    if (was && was.acts === acts && was.msgs === msgs) return was.out;
    const me = this.state.me.pk,
      g = w.k === 'g' ? this.group(w.secret) : undefined,
      authors =
        w.k === 'd'
          ? new Map(this.state.dms[w.pk].map(m => [m.id, m.mine ? me : w.pk]))
          : new Map((msgs as GroupMsg[]).map(m => [m.id, m.who])),
      out = fold(acts, {
        author: id => authors.get(id),
        // between two friends either may pin; in a group, those who may change it
        moderates: pk => (g ? this.mayManage(g, pk) : w.k === 'd'),
      });
    this.folded.set(key, { acts, msgs, out });
    return out;
  }
  /** A voice message whose writer's computer could not write its words: this one does, when it can, and translates them. */
  private async hearVoice(w: Where, id: string, f: FileRef, who: string) {
    if (!this.caps.hear || !(await this.getFile(f, who, w.k === 'g' ? w.secret : undefined))) return;
    const b = await jt.blobs.read('files', f.h);
    if (!b) return;
    const heard = await this.transcribe(new Blob([b as Uint8Array<ArrayBuffer>], { type: f.m }));
    if (!heard) return;
    const out = await this.translateText(heard);
    const p = { heard, ...(out ? { out, outOf: heard } : {}) };
    if (w.k === 'd') this.patchDm(w.pk, id, p);
    else if (w.k === 'g') {
      const l = (this.state.gmsgs[w.secret] ?? []).map(x => (x.id === id ? { ...x, ...p } : x));
      this.up({ gmsgs: { ...this.state.gmsgs, [w.secret]: l } });
      void jt.save('gmsgs', this.state.gmsgs);
    }
  }
  // ---- announcements (server/news.ts, 0.6.14) --------------------------------------------------------------------------------------------
  /** The operator's announcements: the same list for everybody, nothing sent about who reads them. Programs that use no server of ours fetch none. */
  private async fetchNews() {
    if (!jt.web && !this.mayAskHome) return;
    try {
      const r = await fetch((jt.web ? jt.web.base : WEB_HOME) + 'api/news', { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) return;
      const items = ((await r.json()).items ?? []) as News[];
      const mine = jt.web ? 'web' : 'desktop';
      this.up({ news: items.filter(n => n && typeof n.id === 'string' && (!n.only || n.only === mine)).slice(0, 20) });
    } catch {
      /* offline: the last list stays */
    }
  }
  newsKey = (n: News) => `${n.id}:${n.edited}`;
  /** Not read or closed yet (a changed one counts as new). */
  newsUnread(n: News) {
    return !this.state.set.newsSeen.includes(this.newsKey(n));
  }
  newsSeen(n: News) {
    this.setSetting({
      newsSeen: [this.newsKey(n), ...this.state.set.newsSeen.filter(k => !k.startsWith(n.id + ':'))].slice(0, 60),
    });
  }
  private newsTr = new Map<string, { title: string; text: string }>();
  /** An announcement in my language: as written, else translated here from the language it was written in (and remembered). */
  newsIn(n: News): { title: string; text: string; translated?: boolean } {
    const ui = this.state.set.ui,
      hear = this.state.me.hears[0];
    for (const l of [ui, hear]) if (l && n.title[l]) return { title: n.title[l], text: n.text[l] ?? '' };
    const key = this.newsKey(n) + hear,
      done = this.newsTr.get(key);
    if (done) return { ...done, translated: true };
    const from = n.title.en ? 'en' : n.title.zh ? 'zh' : Object.keys(n.title)[0];
    if (!this.newsTr.has(key)) {
      this.newsTr.set(key, undefined as any);
      void Promise.all([
        this.translateText(n.title[from] ?? ''),
        n.text[from] ? this.translateText(n.text[from]) : '',
      ]).then(([title, text]) => {
        if (title) this.newsTr.set(key, { title, text: text || n.text[from] || '' });
        this.up({});
      });
    }
    return { title: n.title[from] ?? '', text: n.text[from] ?? '' };
  }
  // ---- "什么意思？" (pictures since 0.6.7, messages since 0.6.13; server/cloud/picture.ts) -----------------------------------------------
  /** our server explains messages and pictures, and this program may ask our server at all */
  get picOffered() {
    // A transient bootstrap failure must not hide the command for the entire session.
    // Self-hosted sites advertise their own capabilities; offline desktops never call home.
    return jt.web ? jt.web.base === WEB_HOME || !!jt.web.home().pic : !!this.mayAskHome;
  }
  /** the community's Google Lens searches left this month, as last asked (null: no visual search) */
  lensLeft?: { left: number; of: number } | null;
  async lensNow() {
    try {
      const r = await fetch((jt.web ? jt.web.base : WEB_HOME) + 'api/lens', { signal: AbortSignal.timeout(8000) });
      this.lensLeft = (await r.json()).lens ?? null;
    } catch {
      /* unknown: the popover says nothing about it */
    }
    this.up({});
  }
  private picBusy = new Set<string>();
  explaining(id: string) {
    return this.picBusy.has(id);
  }
  /** What a message, a voice message's words or a picture means: the language and culture behind it, the tone, what was lost in translation,
   *  for a picture what it is (named only from visual evidence) and its background; from the last messages, what its sender may mean. Asked when
   *  the person wants it, never by itself. Names go as letters. The server keeps the explanation of a public picture under its fingerprint, never a
   *  message or the conversation. `redo`: the last explanation was wrong. */
  /** `web`: the person says this picture is public and agrees that it is looked for on the web, although it looked private (0.6.27) */
  async explain(w: Where, id: string, redo = false, web = false) {
    if (w.k === 'call' || this.picBusy.has(id)) return;
    const l: {
        id: string;
        who: string;
        text: string;
        p?: string;
        f?: FileRef;
        heard?: string;
        out?: string;
        o?: any;
      }[] =
        w.k === 'd'
          ? (this.state.dms[w.pk] ?? []).map(m => ({ ...m, who: m.mine ? this.state.me.pk : w.pk }))
          : this.messagesOf(w.secret, w.ch),
      i = l.findIndex(m => m.id === id),
      m = l[i];
    if (!m) return;
    const picture = !!(m.p || (m.f && /^image\//.test(m.f.m ?? ''))),
      words = picture
        ? ''
        : (m.o?.edit?.text ?? (m.f && m.text === fileLine(m.f) ? '' : m.text || m.heard || '')).slice(0, 1500);
    if (!picture && !words) return;
    const letters = new Map<string, string>(),
      letter = (pk: string) => {
        if (!letters.has(pk)) letters.set(pk, String.fromCharCode(65 + letters.size));
        return letters.get(pk)!;
      },
      p = letter(m.who),
      ctx = l
        .slice(Math.max(0, i - 6), i)
        .filter(x => x.text && !(x.f && x.text === fileLine(x.f)))
        .map(x => ({ w: letter(x.who), t: x.text.slice(0, 300) })),
      lang = this.state.me.hears[0];
    this.picBusy.add(id);
    if (redo || web) this.patchMsg(w, id, { ex: undefined });
    this.up({});
    try {
      let r: any;
      if (picture) {
        const h = m.p ?? m.f!.h;
        r = await this.askPicture(h, lang, ctx, p, undefined, redo, web);
        if (!r.ok && r.e === 'need-image') {
          const img = await this.pictureBytes(m, w);
          if (!img) return void this.toast('pic.x.fail', 'bad');
          r = await this.askPicture(h, lang, ctx, p, img, redo, web);
        }
      } else {
        const tr = m.out && m.out !== words && !m.o?.edit ? m.out : '';
        const sl = m.who === this.state.me.pk ? lang : (this.friend(m.who)?.hears[0] ?? this.member(m.who)?.lang ?? '');
        r = await this.askText(words, tr, sl, lang, ctx, p, await this.knownFor(words, m.who), redo);
      }
      if (!r.ok) return void this.toast(/limit|day/.test(r.e) ? 'pic.x.limit' : 'pic.x.fail', 'bad');
      let ex: Explained = { ...r.seen, ...(r.here ? { here: r.here } : {}), ...(r.lens ? { lens: r.lens } : {}) };
      // kept in another language: this computer translates it, rather than paying for it again
      if (r.lang !== lang) ex = await this.translateExplained(ex);
      this.patchMsg(w, id, { ex });
    } catch {
      this.toast('pic.x.fail', 'bad');
    } finally {
      this.picBusy.delete(id);
      this.up({});
    }
  }
  /** Public knowledge this computer has about words in a message (titles, slang: src/shared/lexicon.ts), for the explanation to stand on. */
  private async knownFor(text: string, pk: string): Promise<{ w: string; g: string }[]> {
    if (!this.mayAskHome) return [];
    try {
      const theirs = this.friend(pk)?.hears[0] ?? this.member(pk)?.lang,
        langs = [...new Set([theirs, this.state.me.hears[0]].filter((x): x is Lang => !!x))],
        shards = narrow(
          await this.knowledge.get(wanted({ texts: [text], speakers: langs.map(lang => ({ lang })) })),
          langs,
        );
      return new Lexicon(shards, langs).find(text, 4).flatMap((h: Hit) => {
        const g = h.slang
          ? h.slang.g
          : h.title
            ? `${TITLE_KIND[h.title.k]}${h.title.y ? ` (${h.title.y})` : ''}: ${[...new Set(Object.values(h.title.n).flat())].slice(0, 4).join(' / ')}`
            : '';
        return g ? [{ w: h.said, g: g.slice(0, 300) }] : [];
      });
    } catch {
      return [];
    }
  }
  private async translateExplained(e: Explained): Promise<Explained> {
    const tr = async (s: string) => (s ? ((await this.translateText(s)) ?? s) : s);
    return {
      ...e,
      ...(e.title ? { title: await tr(e.title) } : {}),
      text: await Promise.all(e.text.map(async x => ({ o: x.o, t: await tr(x.t) }))),
      what: await tr(e.what),
      joke: await tr(e.joke),
      origin: await tr(e.origin),
      use: await tr(e.use),
      ...(e.points ? { points: await Promise.all(e.points.map(async x => ({ t: x.t, n: await tr(x.n) }))) } : {}),
      ...(e.notes
        ? { notes: await Promise.all(e.notes.map(async x => ({ h: await tr(x.h), t: await tr(x.t) }))) }
        : {}),
      ...(e.tone ? { tone: await tr(e.tone) } : {}),
      ...(e.missed ? { missed: await tr(e.missed) } : {}),
    };
  }
  private async askPicture(
    h: string,
    lang: string,
    ctx: { w: string; t: string }[],
    p: string,
    img?: string,
    redo = false,
    /** the person said the picture is public and agreed that it is looked for on the web (0.6.27): signed with it */
    web = false,
  ): Promise<any> {
    const base = jt.web ? jt.web.base : WEB_HOME,
      x = bytesToHex(sha(utf8((img ?? '') + JSON.stringify(ctx) + p + (web ? '\nweb' : '')))),
      ev = finalizeEvent(
        {
          kind: 25058,
          created_at: Math.floor(Date.now() / 1000),
          tags: [
            ['h', h],
            ['l', lang],
            ['x', x],
            ['n', token(12)],
          ],
          content: '',
        },
        this.sk,
      );
    // our proxy takes 64 KB a request: a bigger picture goes in pieces under the same signature, the last one is answered
    const parts = img && img.length > PIC_PIECE ? Math.ceil(img.length / PIC_PIECE) : 1;
    let r: any;
    for (let i = 0; i < parts; i++) {
      const piece =
        parts > 1 ? { img: img!.slice(i * PIC_PIECE, (i + 1) * PIC_PIECE), i, n: parts } : img ? { img } : {};
      r = await fetch(base + 'api/picture' + (this.uncounted ? '?uncounted' : ''), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ev,
          ctx,
          p,
          v: 4,
          ...(redo ? { redo: true } : {}),
          ...(web ? { web: true } : {}),
          ...piece,
        }),
        signal: AbortSignal.timeout(90_000),
      }).then(x => x.json());
      if (!r.ok || !r.more) return r;
    }
    return r;
  }
  /** An explanation as the reader keeps it: folded away or open again (only on this computer). */
  setExplained(w: Where, id: string, ex: Explained) {
    this.patchMsg(w, id, { ex });
  }
  /** A message's words, the translation I saw, and the conversation, signed together. */
  private async askText(
    text: string,
    tr: string,
    sl: string,
    lang: string,
    ctx: { w: string; t: string }[],
    p: string,
    known: { w: string; g: string }[],
    redo: boolean,
  ): Promise<any> {
    const base = jt.web ? jt.web.base : WEB_HOME,
      ev = finalizeEvent(
        {
          kind: 25058,
          created_at: Math.floor(Date.now() / 1000),
          tags: [
            ['h', bytesToHex(sha(utf8(text)))],
            ['l', lang],
            ['x', bytesToHex(sha(utf8(text + '\n' + tr + '\n' + JSON.stringify(ctx) + p)))],
            ['n', token(12)],
          ],
          content: '',
        },
        this.sk,
      );
    return fetch(base + 'api/picture' + (this.uncounted ? '?uncounted' : ''), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ev, text, tr, sl, ctx, p, known, v: 4, ...(redo ? { redo: true } : {}) }),
      signal: AbortSignal.timeout(90_000),
    }).then(x => x.json());
  }
  /** The picture for the vision model: a group's picture as it is; a file drawn again at most 1280 pixels wide (the first frame of a moving one). */
  private async pictureBytes(m: { who: string; p?: string; f?: FileRef }, w: Where): Promise<string | undefined> {
    if (m.p) {
      const u = this.state.pics[m.p];
      return u ? u.slice(u.indexOf(',') + 1) : undefined;
    }
    if (!m.f || !(await this.getFile(m.f, m.who, w.k === 'g' ? w.secret : undefined))) return undefined;
    const b = await jt.blobs.read('files', m.f.h);
    if (!b) return undefined;
    const img = await createImageBitmap(new Blob([b as Uint8Array<ArrayBuffer>])),
      k = Math.min(1, 1280 / Math.max(img.width, img.height)),
      c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.85));
    return out ? toB64(new Uint8Array(await out.arrayBuffer())) : undefined;
  }
  /** Something only this computer adds to a message: its translation, an explanation. */
  private patchMsg(w: Where, id: string, p: Partial<Dm & GroupMsg>) {
    if (w.k === 'd') this.patchDm(w.pk, id, p as Partial<Dm>);
    else if (w.k === 'g') {
      const l = (this.state.gmsgs[w.secret] ?? []).map(x => (x.id === id ? { ...x, ...p } : x));
      this.up({ gmsgs: { ...this.state.gmsgs, [w.secret]: l } });
      void jt.save('gmsgs', this.state.gmsgs);
    }
  }
  /** Translate one message again, without the messages around it, which may have misled the first one. */
  async retranslate(w: Where, id: string, text: string) {
    if (!this.canText) return void this.toast('msg.cant');
    const out = await this.ai.translate(text, this.state.me.hears[0], {}).catch(() => undefined);
    if (!out) return void this.toast('msg.cant');
    if (w.k === 'd') this.patchDm(w.pk, id, { out, outOf: text });
    else if (w.k === 'g') {
      const l = (this.state.gmsgs[w.secret] ?? []).map(x => (x.id === id ? { ...x, out, outOf: text } : x));
      this.up({ gmsgs: { ...this.state.gmsgs, [w.secret]: l } });
      void jt.save('gmsgs', this.state.gmsgs);
    }
  }
  /** A message with words, a file and extras, wherever it goes. */
  sendTo(w: Where, text: string, o: { f?: FileRef; x?: Extra } = {}) {
    if (w.k === 'd') this.sendDm(w.pk, text, o.f, undefined, o.x);
    else if (w.k === 'g') this.sendGroup(w.secret, text, w.ch, undefined, o.f, o.x);
  }
  /** Passes messages on to another conversation: their words, pictures and files, marked as passed on. */
  async forward(to: Where, l: { text: string; p?: string; f?: FileRef; who: string; g?: string }[]) {
    for (const m of l) {
      if (m.f && !(await this.getFile(m.f, m.who, m.g))) continue;
      let f = m.f;
      // a picture of a group goes on as a file where pictures cannot go
      if (!f && m.p && this.state.pics[m.p]) {
        const b = fromB64(this.state.pics[m.p].split(',')[1]);
        if (to.k === 'g') {
          this.sendGroup(to.secret, m.text, to.ch, b, undefined, { fw: 1 });
          continue;
        }
        f = await this.box.addBytes(b, 'picture.webp', 'image/webp');
      }
      if (f || m.text) this.sendTo(to, f && m.f && m.text === fileLine(m.f) ? '' : m.text, { f, x: { fw: 1 } });
    }
  }

  // ---- stickers -----------------------------------------------------------------------------------------------------------
  /** Adds a picture or a file of a message to my stickers. */
  async addSticker(f: { h: string; m: string; s: number }) {
    const l = this.state.stickers.filter(x => x.h !== f.h);
    this.saveStickers([{ ...f, at: Date.now() }, ...l].slice(0, 300));
  }
  /** Pictures the person chose: kept as they are, animations too, when small enough; others drawn again. */
  async importStickers(files: File[]) {
    let n = 0;
    for (const file of files.slice(0, 60)) {
      const head = new Uint8Array(await file.slice(0, 512 << 10).arrayBuffer()),
        type = pictureType(head, file.type);
      if (!type.startsWith('image/')) continue;
      const moving = animated(head),
        raw = file.size <= (moving ? STICKER_BYTES : STILL_BYTES) ? file : undefined,
        b = raw ?? (moving ? undefined : await this.stickerPicture(file));
      if (!b) continue;
      const f = await this.box.add(b, 'sticker').catch(() => undefined);
      if (!f) continue;
      await this.addSticker({ h: f.h, m: raw ? type : 'image/webp', s: f.s });
      n++;
    }
    if (!n) this.toast('pic.bad', 'bad');
    return n;
  }
  private async stickerPicture(f: Blob): Promise<Blob | undefined> {
    try {
      const img = await createImageBitmap(f),
        k = Math.min(1, 512 / Math.max(img.width, img.height)),
        c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * k));
      c.height = Math.max(1, Math.round(img.height * k));
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', 0.85));
      return b && b.size <= STICKER_BYTES ? b : undefined;
    } catch {
      return undefined;
    }
  }
  removeSticker(h: string) {
    this.saveStickers(this.state.stickers.filter(x => x.h !== h));
  }
  private saveStickers(l: Sticker[], tell = true) {
    this.up({ stickers: l });
    void jt.save('stickers', l);
    if (tell) this.stickersOut();
  }
  sendSticker(w: Where, st: Sticker) {
    this.sendTo(w, '', { f: { h: st.h, n: 'sticker' + extOf(st.m), s: st.s, m: st.m }, x: { s: 1 } });
    this.saveStickers([{ ...st, at: Date.now() }, ...this.state.stickers.filter(x => x.h !== st.h)], false);
  }
  /** The list goes to my other devices; a picture they may lack waits sealed on our server for 14 days, its key only in this letter to myself. */
  private stickersOut() {
    if (!this.several) return;
    clearTimeout(this.stickerTimer);
    this.stickerTimer = setTimeout(async () => {
      const l = this.state.stickers.slice(0, 300),
        fresh = Date.now() - 10 * 864e5;
      for (const x of l)
        if ((!x.u || (x.ut ?? 0) < fresh) && this.hasFile(x.h)) {
          const u = await this.box.upload(x.h);
          if (u) Object.assign(x, u, { ut: Date.now() });
        }
      void jt.save('stickers', this.state.stickers);
      this.signal.mail(this.state.me.pk, {
        t: 'stk',
        dv: this.here.id,
        l: l.map(({ h, m, s, u, k }) => ({ h, m, s, ...(u ? { u, k } : {}) })),
        at: Date.now(),
      });
    }, 5000);
  }
  private stickerTimer?: any;
  private stickersAt = 0;
  private stickersIn(d: any) {
    if (typeof d.dv !== 'string' || d.dv === this.here.id || !Array.isArray(d.l)) return;
    const at = num(d.at, 0, Date.now() + 6e4, 0);
    if (at <= this.stickersAt) return;
    this.stickersAt = at;
    const l: Sticker[] = d.l.slice(0, 300).flatMap((x: any) => {
      const f = readFileRef({ ...x, n: 'sticker' });
      return f && f.m && /^image\//.test(f.m) && f.s <= STICKER_BYTES
        ? [{ h: f.h, m: f.m, s: f.s, at: 0, ...(f.u ? { u: f.u, k: f.k } : {}) }]
        : [];
    });
    const known = new Map(this.state.stickers.map(x => [x.h, x]));
    this.saveStickers(
      l.map((x, i) => ({ ...x, ...known.get(x.h), at: known.get(x.h)?.at ?? at - i })),
      false,
    );
    for (const x of l)
      if (!this.hasFile(x.h) && x.u) void this.box.get({ h: x.h, n: 'sticker', s: x.s, m: x.m, u: x.u, k: x.k }, []);
  }

  // ---- friends whose computer can translate, for those who cannot --------------------------------------------------------------
  /** What this computer does for friends without a translation engine: 1 = messages, 2 = whole calls after asking its owner, 3 = whole calls. */
  private get lends(): number {
    const s = this.state;
    if (!this.caps.translate || this.caps.paid) return 0;
    if (!this.caps.hear || this.caps.power < 2 || this.caps.busy || s.call || s.me.dnd || s.set.lend === 'no') return 1;
    if (Date.now() < this.resting) return 1;
    return s.set.lend === 'yes' ? 3 : 2;
  }
  /** what others can do for me: person -> the number above */
  private able = new Map<string, number>();
  /** message -> who was asked to translate it */
  private asked = new Map<string, string>();
  /** Reuse the existing message-id-only request. Never forward a private message to a third person. */
  private tryComputer(author: string, id: string, text: string, group?: string) {
    if (!jt.web || !this.canText || !this.foreign(text)) return false;
    if (this.asked.has(id)) return true;
    return !!this.askOut(author, id, text, group, true);
  }
  /** The author of a message knows what it says, so asking them gives nothing away. In a group, a friend who has the same message will do as well. */
  private askOut(author: string, id: string, text: string, group?: string, first = false) {
    if (!this.foreign(text) || (!first && this.canText) || this.asked.has(id)) return;
    const can = (pk: string) => {
        if (pk === this.state.me.pk) return false;
        const member = this.talk?.members.get(pk);
        return (member?.connected && member.caps.translate && !member.caps.paid) || (this.able.get(pk) ?? 0) > 0;
      },
      to = can(author)
        ? author
        : group && this.around(group).find(pk => can(pk) && this.friend(pk)?.state === 'friend');
    if (!to) return;
    this.asked.set(id, to);
    const m = { t: 'trq', id, to: this.state.me.hears[0], ...(group ? { g: groupProof(group) } : {}) };
    this.signal.send(to, m, 15e3);
    setTimeout(
      async () => {
        if (this.asked.get(id) !== to) return;
        this.asked.delete(id);
        if (!first || !jt.web || !this.canText || this.state.me.hears[0] !== m.to) return;
        const find = () =>
          group
            ? this.state.gmsgs[group]?.find(x => x.id === id && x.who === author)
            : (this.state.dms[author]?.find(x => x.id === id && !x.mine) ??
              this.state.call?.chat.find(x => x.id === id && x.who === author));
        const msg = find();
        if (!msg || msg.out || msg.text !== text) return;
        const out = await this.translateText(text);
        if (!out || find()?.text !== text || this.state.me.hears[0] !== m.to) return;
        if (group) this.putOut(group, id, out);
        else {
          this.patchDm(author, id, { out });
          this.patchChat(id, out);
        }
      },
      first ? 5000 : 30000,
    );
    return true;
  }
  /** Somebody's computer can do more or less than before: what has been waiting for it? */
  private ableNow(pk: string, n: number) {
    const had = this.able.get(pk) ?? 0;
    this.able.set(pk, n);
    if (n === had) return;
    this.lostSoon();
    if (had || this.canText) return;
    const recent = Date.now() - 7 * 864e5;
    for (const m of (this.state.dms[pk] ?? []).slice(-30))
      if (!m.mine && !m.out && m.at > recent) this.askOut(pk, m.id, m.text);
    for (const [g, l] of Object.entries(this.state.gmsgs))
      for (const m of l.slice(-30)) if (m.who === pk && !m.out && m.at > recent) this.askOut(pk, m.id, m.text, g);
  }
  private favours = { n: 0, at: 0 };
  /** Only messages the other side has anyway: what I wrote to them, or what everybody in our group can read. */
  private async translateFor(from: string, d: any) {
    const id = str(d.id, 80),
      now = Date.now();
    if (!this.caps.translate || this.caps.paid || !isLang(d.to)) return;
    if (now - this.favours.at > 60e3) this.favours = { n: 0, at: now };
    if (++this.favours.n > 60) return;
    const g = typeof d.g === 'string' ? this.state.groups.find(x => groupProof(x.secret) === d.g) : undefined,
      text = g
        ? this.state.gmsgs[g.secret]?.find(m => m.id === id)?.text
        : (this.state.dms[from]?.find(m => m.mine && m.id === id)?.text ??
          this.state.call?.chat.find(m => m.mine && m.id === id)?.text);
    if (!text) return;
    if (!this.state.call && !this.lend)
      await this.pushLore(g ? { kind: 'group', id: g.secret } : { kind: 'friend', id: from });
    const gm = g && this.state.gmsgs[g.secret]?.find(m => m.id === id),
      out = await this.ai
        .translate(text, d.to, g && gm ? this.aroundGroup(g, gm) : this.aroundDm(from, id))
        .catch(() => undefined);
    if (out) this.signal.send(from, { t: 'tra', id, out, ...(g ? { g: d.g } : {}) }, 15e3);
  }
  private gotOut(from: string, d: any) {
    const id = str(d.id, 80),
      out = clean(typeof d.out === 'string' ? d.out : '').slice(0, 8000);
    if (this.asked.get(id) !== from || !out) return;
    this.asked.delete(id);
    const g = this.state.groups.find(x => groupProof(x.secret) === d.g);
    if (g) return this.putOut(g.secret, id, out);
    this.patchDm(from, id, { out });
    this.patchChat(id, out);
  }
  private lostTimer?: any;
  private lostSoon() {
    if (!this.state.call) return;
    if (jt.web && this.state.cloud?.busy && this.talk)
      this.useCloud(cloudDemand([...this.talk.members.values()], this.state.me.pk, !!jt.web.cloud()?.auto));
    // Bound the initial wait even if peers keep announcing status changes.
    this.lostTimer ??= setTimeout(() => {
      this.lostTimer = undefined;
      this.lookAround();
    }, 1500);
  }
  /** Can everybody here be understood, and can I understand them? If not, see whether a friend's computer is free to help. */
  private lookAround() {
    const c = this.state.call,
      t = this.talk;
    if (!c || !t) return;
    const all = [...t.members.values()],
      me = t.members.get(this.state.me.pk);
    if (!me) return;
    const lost = all.some(
      p => p !== me && ((apart(p, me) && !assignee(p, me, all)) || (apart(me, p) && !assignee(me, p, all))),
    );
    const demand = cloudDemand(all, me.id, !!jt.web?.cloud()?.auto);
    if (jt.web && !!c.cloudNeeded !== demand.full) this.patchCall({ cloudNeeded: demand.full });
    this.useCloud(demand);
    this.showWork();
    this.logPlan(all, me);
    if (lost !== !!c.lost || (!lost && c.asked)) this.patchCall({ lost, ...(lost ? {} : { asked: undefined }) });
    if (!lost || this.state.call?.asked || c.people.some(p => p.helper)) return;
    // The first of those who are stuck asks, so that one friend is not asked by everybody. The first may know nobody who can help,
    // though (helpers are friends of one person, not of all), so the next ones ask too, each a little later, if still nobody helps.
    const stuck = all.filter(m => !m.caps.hear && m.hears.length).sort((a, b) => (a.id < b.id ? -1 : 1)),
      rank = stuck.indexOf(me),
      free = this.helpers().find(f => this.able.get(f.pk) === 3);
    if (rank < 0 || !free) return;
    if (rank === 0) return this.askHelp(free.pk);
    clearTimeout(this.askLater);
    this.askLater = setTimeout(() => {
      const now = this.state.call;
      if (now?.secret !== c.secret || !now.lost || now.asked || now.people.some(p => p.helper)) return;
      const f = this.helpers().find(x => this.able.get(x.pk) === 3);
      if (f) this.askHelp(f.pk);
    }, rank * 6000);
  }
  private askLater?: any;
  /** Why another computer translates for me. In a real call (2026-12-18) two people on the desktop program saw only "translated by Hankawa's
   *  computer" and could not tell what to change (docs/research/17-shared-real.md). */
  // A capability is a plan, not a completed job. Count only recent text accepted by
  // the receiving interpreter or handed to an open data channel. No acknowledgement implied.
  private workSeen = { in: new Map<string, number>(), out: new Map<string, number>() };
  private workTimer?: ReturnType<typeof setTimeout>;
  private clearWork(id?: string) {
    for (const side of Object.values(this.workSeen))
      if (id) side.delete(id);
      else side.clear();
    this.showWork();
  }
  private showWork() {
    clearTimeout(this.workTimer);
    const c = this.state.call,
      t = this.talk;
    if (!c || !t) return;
    const now = Date.now();
    let next = Infinity;
    for (const side of Object.values(this.workSeen))
      for (const [id, end] of side) {
        if (end <= now || !t.members.get(id)?.connected) side.delete(id);
        else next = Math.min(next, end);
      }
    const via = [...this.workSeen.in.keys()],
      serving = this.workSeen.out.size,
      why = via.length ? this.viaWhy() : undefined;
    if (via.join() !== (c.via ?? []).join() || serving !== (c.serving ?? 0) || why?.k !== c.viaWhy)
      this.patchCall({ via, serving, viaWhy: why?.k, viaFix: why?.fix });
    if (Number.isFinite(next)) this.workTimer = setTimeout(() => this.showWork(), next - now + 1);
  }
  private viaWhy(): { k: string; fix?: string } {
    if (jt.web) return { k: 'via.web' };
    const e = this.state.engine,
      c = this.caps,
      stage = (s: 'hear' | 'translate' | 'speak') => e?.[s];
    if (!c.hear || !c.translate) {
      if ((['hear', 'translate'] as const).some(s => stage(s) === 'failed')) return { k: 'via.broken', fix: 'ai' };
      if ((['hear', 'translate'] as const).some(s => stage(s) === 'starting')) return { k: 'via.starting' };
      return { k: 'via.get', fix: 'ai' };
    }
    if (c.says && !c.says.includes(this.state.me.hears[0])) return { k: 'via.world', fix: 'ai' };
    if (!c.speak) {
      if (stage('speak') === 'starting') return { k: 'via.starting' };
      if (stage('speak') !== 'ready') return { k: 'via.get', fix: 'ai' };
      if (!e?.onGpu) return { k: 'via.cpu', fix: 'ai' };
    }
    return { k: 'via.other' };
  }
  private planLog = '';
  /** Who does what for whom, written down on this computer whenever it changes, so that a real call can be explained afterwards. */
  private logPlan(all: Member[], me: Member) {
    if (!jt.log) return;
    const who = (id?: string) => (id ? (this.nameOf(id) || id.slice(0, 6)).slice(0, 24) : '-'),
      can = (m: Member) =>
        `${m.caps.hear ? 'H' : '-'}${m.caps.translate ? 'T' : '-'}${m.caps.speak ? 'S' : '-'}${m.caps.busy ? 'b' : ''}${m.caps.paid ? '$' : ''} p${m.caps.power}`,
      people = all.map(m => `${who(m.id)}[${m.hears.join('/')} ${can(m)}${m.connected ? '' : ' off'}]`).join(' '),
      plan = all
        .flatMap(s =>
          all
            .filter(l => l !== s && apart(s, l))
            .map(l => {
              const a = assignee(s, l, all);
              return `${who(s.id)}>${who(l.id)}:${a ? who(a.id) + (a.audio ? '' : '(text)') : 'nobody'}`;
            }),
        )
        .join(' '),
      e = this.state.engine,
      line = `plan me=${who(me.id)} gpu=${e?.onGpu ? 1 : 0} slow=${e?.slow ? 1 : 0} | ${people} | ${plan}`;
    if (line === this.planLog) return;
    this.planLog = line;
    this.trail({ ev: 'plan', line });
    void jt.log(line).catch(() => {});
  }
  // ---- the paid service, for browsers when nobody else can do it ------------------------------------------------------------------
  /** The community cloud of our server, as the browser version and the desktop program know it. */
  private desktopCloud?: { by: string; voices: boolean; ours?: boolean };
  cloudInfo() {
    return jt.web ? jt.web.cloud() : this.desktopCloud;
  }
  /** Desktop: asks our server what its community cloud offers, for the settings. Only our own server, and only when it is looked at. */
  async lookCloud() {
    if (jt.web || this.desktopCloud) return;
    const c = await fetch(WEB_HOME + 'config.json')
      .then(r => r.json())
      .then(j => j?.cloud)
      .catch(() => undefined);
    if (c && typeof c.by === 'string') {
      this.desktopCloud = { by: c.by, voices: !!c.voices, ...(c.ours ? { ours: true } : {}) };
      this.up({});
    }
  }
  private stand?: import('../web/engine.ts').WebEngine;
  /** Desktop: the community cloud stands in for this computer's engine, or the engine comes back. Never switched by itself (AGENTS.md 6). */
  private async toCloud(on: boolean) {
    if (on === this.ai.onCloud) return;
    if (on) {
      const { WebEngine } = await import('../web/engine.ts');
      this.stand ??= new WebEngine(WEB_HOME, () => this.sk);
      const ch = new MessageChannel();
      this.stand.serve(ch.port1);
      await this.ai.useCloud(ch.port2);
    } else await this.ai.useCloud();
    void this.lookCloud();
  }
  private useCloud(demand = { full: false, mic: false }) {
    if (!jt.web) {
      // chosen on this computer: it works whenever there is a call, like the computer's own engine would
      if (this.ai.onCloud) {
        const f = !!this.state.call;
        if (!!this.state.cloud?.busy !== f && this.state.cloud) this.up({ cloud: { ...this.state.cloud, busy: f } });
        void this.ai.call('cloud', { on: true, full: f }).catch(() => {});
      }
      return;
    }
    const service = jt.web.cloud();
    const on =
      !!service &&
      (this.state.set.cloud || !!(service.auto && this.state.set.cloudCalls && demand.full && this.state.call));
    const full = on && demand.full && !!this.state.call;
    const busy = full && !!this.state.cloud?.up && !this.state.cloud.no;
    if (this.state.cloud && !!this.state.cloud.busy !== busy) this.up({ cloud: { ...this.state.cloud, busy } });
    void this.ai.call('cloud', { on, full, mic: full && demand.mic }).catch(() => {});
  }
  async redeem(code: string) {
    this.setSetting(jt.web ? { cloud: true } : { cloudSelf: true });
    for (let i = 0; i < 50 && !this.state.cloud?.up; i++) await new Promise(r => setTimeout(r, 100));
    return this.ai.call<boolean>('redeem', { code });
  }
  /** A recording made for this purpose goes to the company named on the screen, and nowhere else. */
  async makeCloudVoice(pcm: Float32Array) {
    await this.ai.call('voiceMake', { pcm, lang: this.state.me.hears[0] });
  }
  async dropCloudVoice() {
    await this.ai.call('voiceDrop');
  }
  private shareCloudVoice(to?: string) {
    const k = this.state.set.voiceShare === 'all' ? (this.state.cloud?.voice ?? null) : null;
    for (const id of to ? [to] : (this.mesh?.ids() ?? [])) this.mesh?.send(id, { t: 'cvoice', k });
  }

  /** Somebody can no longer work with this version: an update is needed, not only useful. */
  get mustUpdate() {
    const mine = this.state.info?.version,
      u = this.state.update;
    if ((u.state === 'available' || u.state === 'ready') && u.must) return true;
    return !!mine && this.state.friends.some(f => f.state === 'friend' && fit(mine, f.ver, f.min) === 'i-must');
  }
  /** Friends who are online, not in this call, and whose computer could translate it. */
  helpers() {
    const c = this.state.call;
    return this.state.friends.filter(
      f =>
        f.state === 'friend' &&
        this.online(f.pk) &&
        (this.able.get(f.pk) ?? 0) >= 2 &&
        !c?.people.some(p => p.id === f.pk),
    );
  }
  abilityOf(pk: string) {
    return this.able.get(pk) ?? 0;
  }
  askHelp(pk: string) {
    const c = this.state.call;
    if (!c) return;
    this.patchCall({ asked: pk });
    this.signal.send(pk, { t: 'lend?', secret: c.secret, name: c.name }, 10e3);
    setTimeout(() => {
      const now = this.state.call;
      if (now?.secret !== c.secret || now.asked !== pk || !now.lost) return;
      this.able.set(pk, 1); // no answer: somebody else is next
      this.patchCall({ asked: undefined });
      this.lookAround();
    }, 40e3);
  }
  private lendAsked(from: string, secret: string, name: string) {
    if (this.lend?.secret === secret || this.state.wantsHelp?.secret === secret) return;
    if (this.lends < 2 || this.lend || this.state.incoming || this.state.wantsHelp)
      return this.signal.send(from, { t: 'lend', secret, ok: 0 }, 5e3);
    if (this.lends === 3) return void this.startLend(from, secret);
    this.up({ wantsHelp: { from, secret, name, at: Date.now() } });
    this.notify(this.nameOf(from), this.t('help.asks'), this.state.view);
    setTimeout(() => {
      if (this.state.wantsHelp?.secret === secret) this.up({ wantsHelp: undefined });
    }, 35e3);
  }
  answerHelp(how: 'once' | 'always' | 'no') {
    const w = this.state.wantsHelp;
    this.up({ wantsHelp: undefined });
    if (!w) return;
    if (how === 'always') this.setSetting({ lend: 'yes' });
    if (how === 'no') this.signal.send(w.from, { t: 'lend', secret: w.secret, ok: 0 }, 5e3);
    else void this.startLend(w.from, w.secret);
  }
  private async startLend(from: string, secret: string) {
    await this.wake();
    if (this.state.call || this.lend) return;
    const show = () => {
      const l = this.lend;
      this.up({ lending: l && { for: l.for, since: l.since, names: [...l.people.values()] } });
    };
    this.lend = new Lend(secret, from, this.ai, this.mixer, this.signal, this.iceServers(), {
      me: this.state.me.pk,
      card: () => this.meCard(),
      caps: () => this.caps,
      changed: show,
      known: o => void this.provideKnown(o),
      done: () => {
        this.lend = undefined;
        show();
        this.loreSoon();
      },
    });
    show();
  }
  /** Whoever says stop needs the computer: friends may ask again in half an hour. */
  private resting = 0;
  stopLend() {
    this.resting = Date.now() + 30 * 60e3;
    this.lend?.close();
    this.announceSoon();
  }

  // ---- channels, and who may change them, see net/place.ts --------------------------------------------------------------------
  private places = new WeakMap<Group, Place>();
  place(g: Group): Place {
    let p = this.places.get(g);
    if (!p) this.places.set(g, (p = readPlace(g.recs ?? [], g.founder)));
    return p;
  }
  group(secret: string | undefined) {
    return this.state.groups.find(g => g.secret === secret);
  }
  mayManage(g: Group, pk = this.state.me.pk) {
    return manages(pk, g.recs ?? [], g.founder);
  }
  /** All channels of a group, the two every group has first, each with a name in my language if nobody gave it one. */
  channels(g: Group): Channel[] {
    return this.place(g).channels.map(c =>
      c.name ? c : { ...c, name: this.t(c.kind === 'text' ? 'ch.main' : 'ch.voice') },
    );
  }
  /** `id`: '' is the group's own conversation, VOICE its voice room */
  channel(g: Group, id: string | undefined): Channel | undefined {
    return this.channels(g).find(c => c.id === (id ?? ''));
  }
  /** What happens in one conversation of a group, without what blocked or held back people wrote. */
  messagesOf(secret: string, ch = ''): GroupMsg[] {
    const g = this.group(secret),
      p = g && this.place(g),
      bl = this.state.set.blocked;
    // A retired room's separately signed messages are local history, never inventory for the new room.
    const history = this.state.moved
      .filter(m => m.secret !== secret && this.currentGroup(m.secret) === secret)
      .flatMap(m => this.state.gmsgs[m.secret] ?? []);
    return withHistory(this.state.gmsgs[secret] ?? [], history).filter(
      m => (m.c ?? '') === ch && !bl.includes(m.who) && !(p?.hush.includes(m.who) && m.at > p.hushAt),
    );
  }
  /** Am I in the voice of this channel? */
  inRoom(secret: string, id: string) {
    const c = this.state.call;
    return c?.group === secret && (c.ch ?? '') === roomOf(id);
  }
  /** What a click on a channel does, wherever it is: a written one opens, a voice one is joined and opened. */
  openChannel(secret: string, id: string) {
    const g = this.group(secret),
      c = g && this.channel(g, id);
    if (!c) return;
    if (c.kind === 'voice' && !this.inRoom(secret, id)) void this.joinVoice(secret, id);
    this.go({ k: 'group', secret, ch: id || undefined });
  }
  private patchGroup(secret: string, p: Partial<Group>) {
    this.saveGroups(this.state.groups.map(g => (g.secret === secret ? { ...g, ...p } : g)));
  }
  /** Records from anybody; only those count whose author may write them. */
  /** `from`: who handed them over, and can be asked for the picture */
  private takeRecs(secret: string, raw: unknown, founder?: unknown, from?: string) {
    const g = this.group(secret);
    if (!g) return;
    const f = g.founder ?? provenFounder(secret, founder),
      more = Array.isArray(raw) ? raw.slice(0, 160).flatMap(r => checkRec(secret, r) ?? []) : [],
      have = g.recs ?? [],
      recs = mergeRecs(have, more, f);
    if (recs === have && f === g.founder) return;
    const p = readPlace(recs, f),
      newer = p.metaAt > (g.metaAt ?? 0);
    this.patchGroup(secret, {
      recs,
      founder: f,
      ...(newer ? { name: p.name ?? g.name, av: p.av, metaAt: p.metaAt } : {}),
    });
    if (newer && from && p.av) this.pictures.want(from, p.av, groupProof(secret));
    if (this.state.call?.group === secret) {
      if (p.hush.includes(this.state.me.pk)) this.setMuted(true);
      for (const x of this.state.call.people) this.applyTune(x.id);
    }
    if (newer && this.state.call?.group === secret) this.patchCall({ name: this.callName(secret, this.state.call.ch) });
    // somebody deleted the channel I am looking at
    const v = this.state.view;
    if (v.k === 'group' && v.secret === secret && v.ch && !p.channels.some(c => c.id === v.ch))
      this.go({ k: 'group', secret });
    if (this.state.call?.group === secret) this.loreSoon();
  }
  private write(secret: string, ...items: [string, unknown][]) {
    const g = this.group(secret);
    if (!g || !items.length) return;
    // never older than what it replaces, also when this computer's clock is behind
    const recs = items.map(([k, v]) =>
      writeRec(secret, this.sk, k, v, Math.max(Date.now(), (g.recs?.find(r => r.k === k)?.at ?? 0) + 1)),
    );
    this.takeRecs(secret, recs);
    this.signal.broadcast(secret, { t: 'gp', r: recs, f: g.founder });
  }
  setChannel(secret: string, id: string | undefined, c: { kind: ChannelKind; name: string; about: string }) {
    const g = this.group(secret);
    if (!g) return;
    // the two every group has keep their names in the description of the group
    if (id === '' || id === VOICE) {
      const p = this.place(g),
        m = g.recs?.find(r => r.k === 'meta')?.v ?? {};
      this.write(secret, [
        'meta',
        {
          ...m,
          name: g.name,
          av: g.av ?? '',
          about: p.about,
          [id ? 'voice' : 'text']: { name: c.name, about: c.about },
        },
      ]);
      if (this.state.call?.group === secret) this.patchCall({ name: this.callName(secret, this.state.call.ch) });
      return id;
    }
    const all = this.place(g).channels,
      old = all.find(x => x.id === id);
    if (!old && all.length >= MAX_CHANNELS) return;
    const k = old ? 'ch:' + old.id : newChannel();
    this.write(secret, [k, { ...c, kind: old?.kind ?? c.kind, pos: old?.pos ?? (all.at(-1)?.pos ?? 0) + 1 }]);
    return k.slice(3);
  }
  moveChannel(secret: string, id: string, by: -1 | 1) {
    const g = this.group(secret);
    if (!g) return;
    const all = this.place(g).channels,
      me = all.find(c => c.id === id),
      same = all.filter(c => c.kind === me?.kind),
      other = same[same.indexOf(me!) + by];
    // the two every group has stay first
    if (!me || !other || !id || id === VOICE || !other.id || other.id === VOICE) return;
    const put = (c: Channel, pos: number): [string, unknown] => [
      'ch:' + c.id,
      { kind: c.kind, name: c.name, about: c.about, pos },
    ];
    // equal positions would stay where they are
    this.write(secret, put(me, other.pos), put(other, me.pos === other.pos ? me.pos - by : me.pos));
  }
  deleteChannel(secret: string, id: string) {
    if (!id || id === VOICE) return;
    const c = this.state.call;
    if (c?.group === secret && c.ch === id) this.hangup();
    this.write(secret, ['ch:' + id, null]);
  }
  setCrew(secret: string, p: { admins?: string[]; open?: boolean }) {
    const g = this.group(secret);
    if (!g || g.founder?.pk !== this.state.me.pk) return;
    const now = this.place(g),
      crew = { admins: now.admins, open: now.open, ...p },
      still = (pk: string) => crew.open || pk === g.founder!.pk || crew.admins.includes(pk);
    // what people wrote while they were allowed to stays: it is signed again by me
    const orphans = (g.recs ?? []).filter(r => r.k !== 'crew' && !still(r.by));
    this.write(secret, ...orphans.map(r => [r.k, r.v] as [string, unknown]), ['crew', crew]);
  }
  /** Nobody can take a key back. So the group gets a new one, and everybody but this person receives it. */
  removeMember(secret: string, pk: string) {
    const g = this.group(secret),
      me = this.state.me.pk;
    // in a group without a founder, whoever removes somebody founds it anew
    if (!g || pk === me || (g.founder ? !this.mayManage(g) || pk === g.founder.pk : !this.mayManage(g))) return;
    if (g.founder && g.founder.pk !== me && this.place(g).admins.includes(pk)) return;
    this.moveGroup(g, pk);
  }
  private moveGroup(g: Group, without?: string) {
    const me = this.state.me.pk,
      secret = g.secret,
      pk = without ?? '';
    const { secret: next, founder } = found(me),
      keep = g.members.filter(m => m.pk !== pk && m.pk !== me),
      p = this.place(g),
      recs = [
        ...(g.recs ?? [])
          .filter(r => r.k !== 'crew')
          .map(r => writeRec(next, this.sk, r.k, r.k === 'hush' ? { pks: p.hush.filter(a => a !== pk) } : r.v)),
        // the founder of a group that had none makes sure nobody loses what they could do before
        writeRec(next, this.sk, 'crew', {
          admins: g.founder ? p.admins.filter(a => a !== pk) : [],
          open: g.founder ? p.open : true,
        }),
      ];
    const moved = { secret, until: Date.now() + 60 * 864e5, keep: keep.map(m => m.pk), next };
    this.up({ moved: [...this.state.moved.filter(m => m.until > Date.now()), moved] });
    void jt.save('moved', this.state.moved);
    this.succeed(g, { ...g, secret: next, founder, recs, members: keep });
    this.signal.enter(secret); // for those who are away now
    for (const m of keep) this.tellMoved(m.pk, moved);
  }
  private tellMoved(to: string, m: { secret: string; next: string }) {
    const g = this.group(m.next);
    // versions up to 0.2.x take this for an ordinary invitation, which is what it is for them
    if (g)
      this.signal.send(
        to,
        { t: 'group', secret: g.secret, label: g.name, f: g.founder, was: groupProof(m.secret) },
        60e3,
      );
  }
  /** The same group with a new key takes the place of the old one, with everything I have of it. */
  private succeed(old: Group, next: Group) {
    const s = this.state,
      { [old.secret]: msgs = [], ...gmsgs } = s.gmsgs,
      c = s.call?.group === old.secret ? s.call : undefined,
      v = s.view;
    if (old.secret === next.secret) return;
    if (c) this.hangup();
    this.forget('g', old.secret);
    if (!s.moved.some(m => m.secret === old.secret)) {
      // This device received a verified move. It cannot forward the founder's invitation.
      this.up({
        moved: [...s.moved, { secret: old.secret, next: next.secret, until: Date.now() + 60 * 864e5, keep: [] }],
      });
      void jt.save('moved', this.state.moved);
    }
    this.signal.exit(old.secret);
    this.signal.enter(next.secret);
    this.up({
      gmsgs: { ...gmsgs, [next.secret]: withHistory(gmsgs[next.secret] ?? [], msgs) },
      ...(v.k === 'group' && v.secret === old.secret ? { view: { ...v, secret: next.secret } } : {}),
    });
    void jt.save('gmsgs', this.state.gmsgs);
    this.saveGroups(
      activeGroups(
        this.state.groups.map(g => (g.secret === old.secret ? next : g)),
        this.state.moved,
      ),
    );
    setTimeout(() => this.beat(true, next.secret), 400);
    if (c) void this.joinVoice(next.secret, c.ch);
  }

  // ---- voice rooms that are always there ----------------------------------------------------------------------------------------
  /** `room`: '' is the voice room every group has */
  private callName(secret: string, room = '') {
    const g = this.group(secret),
      c = g && this.channel(g, chatOf(room));
    return c ? c.name : (g?.name ?? '');
  }
  /** The group a room belongs to, for somebody who was called into it. */
  private whose(secret: string): { group?: string; ch?: string } {
    for (const g of this.state.groups) {
      if (g.secret === secret) return { group: secret, ch: '' };
      const c = this.place(g).channels.find(
        c => c.kind === 'voice' && c.id !== VOICE && voiceRoom(g.secret, c.id) === secret,
      );
      if (c) return { group: g.secret, ch: c.id };
    }
    return {};
  }
  /** `id`: the channel, or the room itself; both lead to the same voice */
  joinVoice(secret: string, id = '') {
    secret = this.currentGroup(secret);
    const g = this.group(secret),
      ch = roomOf(id);
    if (!g) return;
    if (this.inRoom(secret, id)) return;
    this.groupStat(secret);
    return this.join(voiceRoom(secret, ch), this.callName(secret, ch), 'group', undefined, { group: secret, ch });
  }
  // ---- keeping order: only for those who manage the group, and only as far as everybody's own program agrees -----------------------
  /** Somebody may neither speak nor write in this group for now. Everybody's program holds to it; versions before 0.3.1 don't know it. */
  hush(secret: string, pk: string, on: boolean) {
    const g = this.group(secret);
    if (!g || !this.mayManage(g)) return;
    const now = this.place(g).hush.filter(x => x !== pk);
    this.write(secret, ['hush', { pks: on ? [...now, pk] : now }]);
    if (this.state.call?.group === secret) this.applyTune(pk);
  }
  /** Asks somebody to leave a voice room. They may come back; it is not a ban. */
  kickVoice(secret: string, pk: string) {
    const g = this.group(secret),
      room = this.state.live[secret]?.[pk]?.ch ?? (this.state.call?.group === secret ? this.state.call.ch : '') ?? '';
    if (!g || !this.mayManage(g) || pk === this.state.me.pk) return;
    const r = writeRec(secret, this.sk, 'kick', { pk, room: voiceRoom(secret, room) });
    this.signal.broadcast(secret, { t: 'gkick', r });
    this.kicked(g, r);
  }
  /** people asked to leave the room I am in: no connection to them for a while */
  private sentOff = new Map<string, number>();
  private kicked(g: Group, raw: unknown) {
    const k = kickOf(g.secret, raw, g.recs ?? [], g.founder),
      c = this.state.call;
    if (!k || !c || c.group !== g.secret || this.mesh?.room !== k.room) return;
    if (k.pk === this.state.me.pk) {
      this.hangup();
      this.toast('toast.kicked');
      return;
    }
    this.sentOff.set(k.pk, Date.now() + 120e3);
    this.mesh?.cut(k.pk);
  }
  /** A group from before 0.3.0 has nobody who can prove to be in charge. Whoever founds it anew is, and everybody else moves along. */
  foundAnew(secret: string) {
    const g = this.group(secret);
    if (!g || g.founder || !this.mayManage(g)) return;
    this.moveGroup(g);
  }
  private saidShow = false;
  /** when I last said something in a call, for "people are talking in there" */
  private spoke = 0;
  /** Tells the group in which of its rooms I am, whether I can be heard, show something, or have talked lately: what others see beside the room. */
  private sayWhere(here: boolean) {
    const c = this.state.call;
    if (!c?.group) return;
    this.saidShow = here && !!c.show;
    this.signal.broadcast(c.group, {
      t: 'gin',
      c: here ? (c.ch ?? '') : null,
      s: this.saidShow ? 1 : 0,
      m: c.muted ? 1 : 0,
      a: Date.now() - this.spoke < 60e3 ? 1 : 0,
    });
  }
  inviteToGroup(g: Group, pks: string[]) {
    for (const p of pks) this.signal.send(p, { t: 'group', secret: g.secret, label: g.name, f: g.founder }, 60e3);
  }
  leaveGroup(secret: string) {
    if (this.state.call?.group === secret) this.hangup();
    // the others take me off their list of members (0.6.24); earlier versions keep me there as somebody who is away
    this.signal.broadcast(secret, { t: 'gbye' });
    this.signal.exit(secret);
    this.forget('g', secret);
    this.saveGroups(this.state.groups.filter(g => g.secret !== secret));
    const { [secret]: _gone, ...gmsgs } = this.state.gmsgs;
    this.up({ gmsgs });
    void jt.save('gmsgs', gmsgs);
    this.go({ k: 'home' });
  }
  inviteLink(secret: string, name: string) {
    return roomInvite(secret, name, jt.web?.base);
  }
  /** A link straight into one channel of a group: for people who have nothing yet, the shortest way into a conversation. */
  channelLink(g: Group, id: string) {
    const c = this.channel(g, id);
    return roomInvite(g.secret, g.name, jt.web?.base, { kind: c?.kind === 'voice' ? 'voice' : 'text', id });
  }
  /** Following an invitation: a room is joined as before; a channel makes me a member of its group and takes me there, into the voice if it is one. */
  acceptInvite(i = this.state.invite) {
    if (!i) return;
    i = { ...i, secret: this.currentGroup(i.secret) };
    if (!i.ch) return void this.join(i.secret, i.name || this.t('room'), 'room');
    if (!this.state.groups.some(g => g.secret === i.secret))
      this.addToGroups({ secret: i.secret, name: i.name || 'Group', members: [], at: Date.now() });
    this.up({ invite: undefined });
    if (i.ch.kind === 'voice') void this.joinVoice(i.secret, i.ch.id);
    this.go({ k: 'group', secret: i.secret, ch: i.ch.id || undefined });
  }
  linkDone() {
    if (this.state.adding) this.up({ adding: undefined });
  }
  cardSaved() {
    this.up({ cardAt: Date.now() });
  }
  // ---- signing in on another device with one click (net/handoff.ts) ------------------------------------------------------------------
  /** Leaves this account, as an identity card with a password made for this once, in the mailboxes; the links lead another device to it. */
  async giveHandoff(
    png: Uint8Array,
    talks: boolean,
    h = newHandoff(),
    o: { go?: Go; min?: number } = {},
  ): Promise<{ web: string; app: string } | { error: string }> {
    // languages that were only guessed from this device are not stored yet: the other device would guess again, maybe otherwise
    await jt.save('hears', this.state.me.hears);
    const card = await jt.cardMake({ png, password: h.pw, talks });
    if (!(card instanceof Uint8Array)) return { error: 'ho.failed' };
    const to = handoffPk(h);
    let all;
    try {
      all = pieces(card, o.go);
    } catch {
      return { error: 'ho.big' };
    }
    for (const p of all) this.signal.mail(to, p, undefined, { days: (o.min ?? HANDOFF_MIN) / 1440 });
    return { web: webLogin(h, jt.web?.base ?? WEB_HOME), app: appLogin(h) };
  }
  /** From the browser to the desktop program (0.6.6): the account and the call I am in wait in the mailboxes under a short code, and the installer
   *  is downloaded under a name that carries it. The newly installed program finds the code there (main.ts), asks, and goes on with the call. */
  async moveToApp(png: Uint8Array): Promise<{ code: string } | { error: string }> {
    const code = token(16),
      c = this.state.call,
      go: Go | undefined = c && {
        secret: c.secret,
        name: c.name,
        k: c.kind,
        ...(c.with ? { w: c.with } : {}),
        ...(c.group ? { group: c.group } : {}),
        ...(c.ch ? { ch: c.ch } : {}),
      },
      r = await this.giveHandoff(png, true, fromCode(code), { go, min: MOVE_MIN });
    return 'error' in r ? r : { code };
  }
  /** The call that came with the account from another device, once this one has it: joined as soon as the account is here. */
  private resume() {
    let r: (Go & { at: number }) | undefined;
    try {
      r = JSON.parse(localStorage.resume ?? 'null');
    } catch {
      r = undefined;
    }
    delete localStorage.resume;
    const go = r && readGo(r);
    if (!go || Date.now() - r!.at > 20 * 60e3 || this.state.call) return;
    void this.join(go.secret, go.name, go.k, go.w, { group: go.group, ch: go.ch });
    this.go({ k: 'call' });
  }
  private handoffWait?: { stop: () => void };
  /** A sign-in link was opened here: fetch the card, then ask, exactly as with a card file. */
  private takeHandoff(h: Handoff) {
    this.handoffWait?.stop();
    this.up({ handoffIn: true });
    this.handoffWait = receive(h, this.relayUrls(), this.mailboxes(), {
      done: async (card, go) => {
        this.handoffWait = undefined;
        const info = await jt.cardLoad(card);
        this.up({ handoffIn: undefined });
        if ('error' in info || info.kind !== 'identity') return this.toast('ho.bad', 'bad');
        this.up({ cardIn: { ...info, pw: h.pw, ...(go ? { go } : {}) } });
      },
      fail: () => {
        this.handoffWait = undefined;
        this.up({ handoffIn: undefined });
        this.toast('ho.none', 'bad');
      },
    });
  }
  stopHandoff() {
    this.handoffWait?.stop();
    this.handoffWait = undefined;
    this.up({ handoffIn: undefined });
  }
  dismissInvite() {
    this.up({ invite: undefined });
  }

  // ---- keeping the account, sealed, on our server (net/keep.ts, server/keep.ts; docs/research/35-first-join.md) --------------------------------
  private kept?: Kept;
  private keepBusy = false;
  /** Only in a browser whose server offers it: the desktop program keeps its data on its own disk, and has identity cards. */
  keepOffered() {
    return !!jt.web?.home().keep;
  }
  private showKept() {
    const k = this.kept;
    this.up({ keeping: k ? { at: k.at, passkey: !!k.p } : undefined });
  }
  /** what a kept copy holds, in short: a new copy only when this changed */
  private keepDigest() {
    const s = this.state,
      m = s.me;
    return bytesToHex(
      sha(
        utf8(
          JSON.stringify([
            [m.name, m.hue, m.av, m.face, m.bio, m.hears, m.learning, m.aka, m.words, m.rk, m.dnd],
            'account-only-v1',
            s.friends.map(f => [f.pk, f.state, f.note, f.name]),
            s.groups.map(g => [g.secret, g.name, g.founder?.pk, g.metaAt, (g.recs ?? []).length]),
            [...this.revoked],
            this.former?.was,
          ]),
        ),
      ),
    ).slice(0, 24);
  }
  /** Turned on by the person: a place on the server, and the first copy at once. */
  async keepOn(): Promise<boolean> {
    if (this.kept) return true;
    const base = jt.web?.base;
    if (!base || !this.keepOffered()) return false;
    const r = await upload(base, undefined, new Uint8Array(0), this.uncounted).catch(() => 'failed' as const);
    if (typeof r !== 'object') return false;
    this.kept = { id: r.id, w: r.w, k: newKey() };
    await jt.save('keep', this.kept);
    const ok = await this.keepWrite(true);
    if (!ok) {
      await remove(base, this.kept, this.uncounted);
      this.kept = undefined;
      await jt.save('keep', null);
    }
    this.showKept();
    return ok;
  }
  /** A new copy, when something it holds changed and the last one is a few minutes old; once a month anyway, so that it does not expire. */
  private async keepWrite(now = false): Promise<boolean> {
    const k = this.kept,
      base = jt.web?.base;
    if (!k || !base || this.keepBusy || !this.state.onboarded) return false;
    const d = this.keepDigest(),
      age = Date.now() - (k.at ?? 0);
    if (!now && (age < KEEP_GAP || (d === k.d && age < 30 * 864e5))) return false;
    this.keepBusy = true;
    try {
      const next: Kept = { ...k, at: Date.now(), d };
      // the copy carries `keep` itself, so that a device restored from it goes on writing here
      await jt.save('keep', next);
      const card = await jt.cardMake({ png: TINY_PNG, password: k.k, talks: false, recovery: true });
      if (!(card instanceof Uint8Array)) return false;
      const r = await upload(base, k, boxOf(card, { p: k.p }), this.uncounted);
      if (r === 'gone') {
        this.keepLost();
        return false;
      }
      if (r === 'failed' || this.kept?.id !== k.id) {
        if (this.kept?.id === k.id) await jt.save('keep', this.kept);
        return false;
      }
      this.kept = { ...this.kept, at: next.at, d };
      await jt.save('keep', this.kept);
      this.showKept();
      return true;
    } finally {
      this.keepBusy = false;
    }
  }
  /** the box is not there any more: turned off on another device of mine, or expired */
  private keepLost() {
    const c = this.kept?.c;
    this.kept = undefined;
    void jt.save('keep', null);
    if (c) void jt.web?.passkey.forget(c);
    this.showKept();
  }
  /** Turned off by the person: the copy on the server goes at once. */
  async keepOff(): Promise<boolean> {
    const k = this.kept,
      base = jt.web?.base;
    if (!k || !base) return true;
    if (!(await remove(base, k, this.uncounted))) return false;
    this.keepLost();
    return true;
  }
  /** A passkey holds the key from now on; turns keeping on first. 'no': this browser or passkey cannot (no PRF), or the person cancelled. */
  async keepPasskey(): Promise<'ok' | 'no' | 'failed'> {
    if (!jt.web || !(await jt.web.passkey.can())) return 'no';
    if (!(await this.keepOn())) return 'failed';
    const k = this.kept!;
    const r = await jt.web.passkey.make(k.id, this.state.me.name.trim() || 'JustChat').catch(() => undefined);
    if (!r) return 'no';
    if (k.c && k.c !== r.c) void jt.web.passkey.forget(k.c);
    this.kept = { ...k, p: await wrapKey(r.prf, k.k), c: r.c };
    await jt.save('keep', this.kept);
    this.showKept();
    return (await this.keepWrite(true)) ? 'ok' : 'failed';
  }
  /** The link for one's own mailbox: whoever has it can sign in as me. */
  keepLink() {
    return this.kept && jt.web ? keepLink(jt.web.base, this.kept) : undefined;
  }
  /** A new device, or a browser that forgot: the kept copy, opened, and asked about exactly as a card file would be. */
  async restoreKept(id: string, key?: string, prf?: Uint8Array) {
    const b = await download(jt.web?.base ?? WEB_HOME, id, this.uncounted),
      box = b instanceof Uint8Array ? openBox(b) : undefined;
    if (!box) return this.toast(b === 'gone' ? 'keep.gone' : 'keep.failed', 'bad');
    const k = key ?? (prf && box.p ? await unwrapKey(prf, box.p) : undefined);
    if (!k) return this.toast('keep.failed', 'bad');
    const info = await jt.cardLoad(box.card);
    if ('error' in info || info.kind !== 'identity') return this.toast('keep.failed', 'bad');
    this.up({ cardIn: { ...info, pw: k, recovery: true } });
  }
  async restorePasskey() {
    const r = await jt.web?.passkey.use().catch(() => undefined);
    if (!r) return;
    if (!/^[0-9A-Za-z_-]{24}$/.test(r.id)) return this.toast('keep.failed', 'bad');
    await this.restoreKept(r.id, undefined, r.prf);
  }
  /** Before another identity takes over this device. Somebody who came by an invitation and then signs in with their own account brings the groups
   *  they joined meanwhile: the identity made for them leaves those groups as itself (`gbye`), and the restored one joins them after the reload. */
  /** this identity is leaving its groups before another one takes over: it says nothing more there */
  private leaving = false;
  async beforeRestore(who: { same: boolean }) {
    const s = this.state;
    if (who.same || !s.groups.length || s.friends.some(f => f.state === 'friend')) return;
    if (s.call) this.hangup();
    this.leaving = true;
    localStorage.carry = JSON.stringify({ at: Date.now(), from: s.me.pk, groups: s.groups });
    for (const g of s.groups) {
      this.signal.enter(g.secret); // still listening there after the call, whatever the call did
      this.signal.broadcast(g.secret, { t: 'gbye' });
    }
    await new Promise(r => setTimeout(r, 1500)); // the relays have it before the page reloads
  }
  private carryOver() {
    let c: any;
    try {
      c = JSON.parse(localStorage.carry ?? 'null');
    } catch {
      c = undefined;
    }
    delete localStorage.carry;
    if (!c || Date.now() - c.at > 3600e3 || c.from === this.state.me.pk || !Array.isArray(c.groups)) return;
    for (const g of c.groups as Group[])
      if (typeof g?.secret === 'string' && !this.group(g.secret))
        this.addToGroups({ ...g, members: (g.members ?? []).filter(m => m.pk !== c.from) });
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
    // a browser of theirs that is closed hears of it by push; out of a mailbox a ring never counts (LATE)
    this.signal.mail(pk, { t: 'ring', secret, room: this.state.me.name }, undefined, {
      push: 'call',
      days: 60 / 86400,
    });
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
  async join(
    secret: string,
    name: string,
    kind: Call['kind'],
    withPk?: string,
    at: { group?: string; ch?: string } = this.whose(secret),
  ) {
    if (this.state.call) {
      if (this.state.call.secret === secret) return;
      this.hangup();
    }
    setTimeout(() => this.claim(), 50); // my other devices leave their call and stop ringing
    const s = this.state.set,
      me = this.state.me.pk;
    this.up({
      invite: undefined,
      incoming: undefined,
      rate: undefined,
      call: {
        secret,
        name,
        kind,
        ...at,
        since: Date.now(),
        people: [],
        lines: [],
        chat: [],
        shows: [],
        muted: s.ptt,
        with: withPk,
        huh: {},
        learn: {},
      },
    });
    this.go({ k: 'call' });
    this.share.pause();
    this.lend?.close(); // my own calls come first
    void this.wake();
    this.loreSoon();
    jt.inCall(true);
    this.lastLang.clear();
    this.langRun.clear();
    this.marks.clear();
    this.listening.clear();
    this.callVoiceOk.clear();
    this.beginCallStat(secret);
    this.met = false;
    clearInterval(this.statTimer);
    this.statTimer = setInterval(() => this.tickCall(), 60e3);
    this.talk = new Interpreter(me, this.ai, {
      lines: l => this.putLine(l),
      play: (w, c, p, line, rate) => this.mixer.play(w, c, p, line, rate !== undefined, rate),
      backlog: w => this.mixer.backlog(w),
      original: (w, sec) => this.playLaugh(w, sec),
      send: (to, m) => this.mesh?.send(to, m) ?? false,
      delivered: (id, direction) => {
        this.workSeen[direction].set(id, Date.now() + 12000);
        this.showWork();
      },
      sendAudio: (to, h, p) => this.relayClip(to, h, p),
      metric: m => {
        this.metrics.push({ ...m, at: Date.now() });
        if (this.metrics.length > 500) this.metrics.shift();
      },
      trace: (e, pcm) => this.researchTrace(e, pcm),
    });
    this.talk.tone = s.tone;
    this.talk.speakAloud = s.aloud;
    this.talk.seeMine = s.seeMine;
    this.talk.streaming = s.translationMode === 'stream';
    this.talk.simulOn = !!this.state.simulReady;
    this.syncSelf();
    this.clips = new ClipReceiver((h, p) => {
      this.rxVoice(h.s, h.u, h.q);
      if (this.lives.has(h.s)) return; // the cloud service gives me their voice already
      if (this.state.set.aloud && this.state.call?.people.some(x => x.id === h.s && !x.plain))
        this.mixer.play(h.s, `r${h.u}:${h.q}`, p, `${h.s}:${h.u}:${h.q}`);
    });
    const clips = this.clips;
    this.mixer.setMuted(s.ptt);
    this.mixer.setTalking(false);
    let track: MediaStreamTrack | null = null;
    try {
      track = await this.openMic();
    } catch (e) {
      this.patchCall({ micError: (e as Error).name });
    }
    if (this.state.call?.secret !== secret) return;
    this.diag.on = s.diag;
    this.diag.begin({
      place: [...new Set([this.group(at.group)?.name, name])].filter(Boolean).join(' · '),
      who: this.state.me.pk,
      study: s.study,
      app: this.state.info?.version,
      web: !!jt.web,
      kind,
      me: { hears: this.state.me.hears, from: this.state.me.from },
      device: this.state.engine?.device,
      caps: this.caps,
      pace: s.pace,
      aloud: s.aloud,
    });
    this.diagTracks();
    this.mesh?.sendAll(this.card());
    void jt
      .log?.(`call began: ${kind}, version ${this.state.info?.version}${jt.web ? ', browser' : ''}`)
      .catch(() => {});
    this.setSince(this.state.call?.since);
    const ice = [...this.iceServers(), ...(await this.homeIce())];
    this.screens = new Screens({
      send: (to, m) => void this.mesh?.send(to, m),
      ice: () => ice,
      relayOnly: () => s.relayOnly && !!s.turn.url,
      changed: () => this.showsChanged(),
      stream: () => this.showsChanged(),
      log: l => void jt.log?.(l).catch(() => {}),
      name: id => this.nameOf(id),
      // what really goes over each picture line, every ten seconds: for diagnostics only, numbers and kinds, never pictures or titles
      diag: e => this.trail(e),
    });
    if (this.state.call?.secret !== secret) return;
    this.mesh = new Mesh(
      this.signal,
      secret,
      track,
      ice,
      {
        join: id => this.peerIn(id),
        leave: id => this.peerOut(id),
        track: (id, st) => {
          this.remote.set(id, st);
          this.research?.stop(id.slice(0, 8)); // a new stream of the same person: a new file
          void this.mixer.addRemote(id, st).then(() => {
            this.refreshForeign(id);
            this.researchTracks();
          });
        },
        open: id => {
          this.mesh?.send(id, this.card());
          this.screens?.tell(id);
          this.shareVoice(id);
          this.shareCloudVoice(id);
          {
            const s = this.scope(),
              b = this.loreFor(s);
            // `place`: for a helper, who isn't in the group and cannot look its descriptions up
            if (s && s.kind !== 'friend')
              this.mesh?.send(id, { t: 'lore', ...b, place: this.aboutOf(s, chatOf(this.state.call?.ch ?? '')) });
          }
          if (this.state.call?.muted) this.mesh?.send(id, { t: 'mute', on: true });
        },
        message: (id, m) => this.onPeer(id, m),
        bulk: (id, b) => {
          if (this.clips === clips && this.talk?.members.has(id)) clips.push(id, b);
        },
        // when a connection came up and whether it needed a relay (net/ice.ts): the first thing to look at when somebody cannot be heard
        link: (id, x) => this.trail({ ev: 'link', who: id.slice(0, 8), ...x }),
        stats: (id, st) => {
          this.patchPerson(id, { stats: st });
          this.logLink(id, st);
          // a backed-up data channel to somebody: what made captions and voices arrive tens of seconds late in a real call (0.7.2)
          const queued = Math.max(st.ctlQueued ?? 0, st.bulkQueued ?? 0),
            was = this.backlogged.get(id) ?? 0;
          if (queued >= 64e3 !== was >= 64e3 || (queued >= 64e3 && queued > was * 2)) {
            this.backlogged.set(id, queued);
            this.trail({
              ev: 'queued',
              who: id.slice(0, 8),
              ctl: st.ctlQueued ?? 0,
              bulk: st.bulkQueued ?? 0,
              rtt: st.rttMs,
            });
          }
        },
        full: () => {
          if (!this.state.call?.full) this.patchCall({ full: true });
        },
      },
      {
        relayOnly: s.relayOnly && !!s.turn.url,
        blocked: id => this.blocked(id) || (this.sentOff.get(id) ?? 0) > Date.now(),
      },
    );
    this.mesh.start();
    if (s.keepCalls) this.keepCall(true);
    this.company();
    this.sayWhere(true);
    clearInterval(this.whereTimer);
    this.whereTimer = setInterval(() => this.sayWhere(true), 20e3);
    this.presence(false);
  }
  // ---- transcripts somebody chose to keep (shared/records.ts) ------------------------------------------------------------------
  // Only on this computer or in this browser, never sent anywhere. Everybody in the call is told while it is kept (`rec` in the card).
  private rec?: { r: CallRecord; keys: Map<string, number>; gone: Set<number>; timer?: ReturnType<typeof setTimeout> };
  /** From what is on the screen now on: the lines of this call still shown, and everything after. */
  keepCall(on: boolean) {
    const c = this.state.call;
    if (!c || !!c.rec === on) return;
    if (on) {
      const g = this.group(c.group);
      this.rec = {
        r: {
          id: token(16),
          at: c.since,
          end: Date.now(),
          place: g && g.name !== c.name ? `${g.name} · ${c.name}` : c.name,
          kind: c.kind,
          people: [this.state.me.name],
          lines: [],
        },
        keys: new Map(),
        gone: new Set(),
      };
      this.patchCall({ rec: true });
      for (const l of c.lines) this.recLine(l);
      for (const m of c.chat) if (!m.system) this.recChat(m);
    } else {
      this.recEnd();
      this.patchCall({ rec: false });
    }
    this.mesh?.sendAll(this.card());
    void jt.log?.(`transcript ${on ? 'kept' : 'no longer kept'}`).catch(() => {});
  }
  private recLine(l: Line) {
    const r = this.rec;
    if (!r) return;
    const k = 'l' + l.key,
      i = r.keys.get(k);
    if (l.gone) {
      if (i !== undefined) r.gone.add(i);
      return this.recSoon();
    }
    if (!l.text.trim() || l.nonverbal) return;
    const name = this.nameOf(l.who) || '…',
      x: RecLine = {
        at: l.at,
        who: l.who,
        name,
        text: l.text,
        ...(l.lang ? { lang: l.lang } : {}),
        ...(l.out && l.out !== l.text ? { out: l.out, ...(l.outLang ? { outLang: l.outLang } : {}) } : {}),
      };
    if (i === undefined) {
      r.keys.set(k, r.r.lines.length);
      r.r.lines.push(x);
    } else r.r.lines[i] = x;
    if (!r.r.people.includes(name)) r.r.people.push(name);
    this.recSoon();
  }
  private recChat(m: { id: string; who: string; name: string; text: string; at: number; out?: string }) {
    const r = this.rec;
    if (!r || !m.text.trim() || r.keys.has('m' + m.id)) return;
    r.keys.set('m' + m.id, r.r.lines.length);
    r.r.lines.push({ at: m.at, who: m.who, name: m.name, text: m.text, typed: true, ...(m.out ? { out: m.out } : {}) });
    if (!r.r.people.includes(m.name)) r.r.people.push(m.name);
    this.recSoon();
  }
  /** Written a few seconds after the last change, so that a crash loses little and a long call is not written with every word. */
  private recSoon() {
    const r = this.rec;
    if (r && !r.timer) r.timer = setTimeout(() => void this.recSave(r), 4000);
  }
  private async recSave(r: NonNullable<typeof this.rec>) {
    clearTimeout(r.timer);
    r.timer = undefined;
    const out = { ...r.r, end: Date.now(), lines: r.r.lines.filter((_, i) => !r.gone.has(i)) };
    if (!out.lines.length) return;
    await jt.records.put(out).catch(() => {});
    await this.loadRecords();
  }
  private recEnd() {
    const r = this.rec;
    this.rec = undefined;
    if (!r) return;
    const n = r.r.lines.length - r.gone.size;
    void this.recSave(r);
    if (n > 0) this.up({ kept: { id: r.r.id, n } });
  }
  forgetKept() {
    this.up({ kept: undefined });
  }
  async loadRecords() {
    this.up({ records: await jt.records.list().catch(() => []) });
  }
  async dropRecord(id?: string) {
    await jt.records.drop(id);
    if (!id || this.state.kept?.id === id) this.up({ kept: undefined });
    await this.loadRecords();
  }
  // ---- diagnostics that keep themselves, for fault reports (renderer/diag.ts) ----------------------------------------------------
  readonly diag = new Diag();
  /** somebody (not a helper) was in this call with me: then it is worth asking how it was */
  private met = false;
  /** The voices of the call, as far as each person allows: theirs only with `dk`; mine and what was played here only while nobody here refuses,
   *  and what was played only while everybody here allows it, because it holds all of them. */
  private diagTracks() {
    const c = this.state.call,
      others = c?.people.filter(p => !p.helper) ?? [],
      none = !c || others.some(p => p.noRec),
      keys = new Set(['me', 'heard']);
    this.diag.track('me', this.mixer.sent(), !none);
    const all = !none && others.length > 0 && others.every(p => p.keepOk);
    this.diag.track('heard', all ? this.mixer.heard() : undefined, all);
    for (const p of others) {
      const k = p.id.slice(0, 8);
      keys.add(k);
      this.diag.track(k, this.remote.get(p.id), !!p.keepOk && !p.noRec);
    }
    for (const k of this.diag.tracks) if (!keys.has(k)) this.diag.track(k, undefined, false);
  }
  /** One event of the call, for a research recording and for diagnostics alike (renderer/research.ts, diag.ts). */
  private trail(e: Record<string, unknown>) {
    this.research?.event(e);
    this.diag.event(e);
  }
  /** what goes with every bundle: version, abilities and settings, nothing about other people */
  private about() {
    const s = this.state.set;
    return {
      app: this.state.info?.version,
      web: !!jt.web,
      agent: navigator.userAgent,
      cpu: this.state.info?.cpu,
      cores: this.state.info?.cores,
      ramGB: this.state.info?.ramGB,
      engine: this.state.engine,
      models: this.state.models.map(m => ({ id: m.id, status: m.status })),
      caps: this.caps,
      relays: this.state.relays.map(r => ({ url: r.url, up: r.up, ms: r.ms })),
      set: {
        ui: s.ui,
        pace: s.pace,
        aloud: s.aloud,
        echo: s.echo,
        noise: s.noise,
        ptt: s.ptt,
        device: s.device,
        relayOnly: s.relayOnly,
        publicRelays: s.publicRelays,
        turn: !!s.turn.url,
      },
      me: { hears: this.state.me.hears, learning: this.state.me.learning, from: this.state.me.from },
    };
  }
  // ---- feedback from inside the app (ui/feedback.tsx): a direct message to the developer, who becomes a friend ----------------------------
  /** tests replace this */
  isDeveloper = (pk: unknown) => isDeveloper(pk);
  get takesFeedback() {
    return this.isDeveloper(this.state.me.pk);
  }
  /** The developer's key, as our server names it and only if it is his (research.ts). */
  async developer(): Promise<string | undefined> {
    const pk = (await this.homeOffers()).feedback;
    return pk && this.isDeveloper(pk) && pk !== this.state.me.pk ? pk : undefined;
  }
  private fbToday = { day: '', n: 0 };
  /** The developer's side: somebody who is not a friend yet sent feedback. They become one, as if he had accepted their request. */
  private feedbackFrom(from: string, card: ReturnType<typeof readCard>) {
    const f = this.friend(from),
      day = new Date().toDateString();
    if (f?.state === 'friend') return;
    if (this.fbToday.day !== day) this.fbToday = { day, n: 0 };
    if (++this.fbToday.n > 200) return; // a flood is no feedback
    if (f) this.patchFriend(from, { ...card, state: 'friend', seen: Date.now() }, true);
    else
      this.saveFriends([
        ...this.state.friends,
        { pk: from, ...card, name: card.name || '…', state: 'friend', added: Date.now() },
      ]);
    this.signal.send(from, { t: 'fok', ...this.meCard() }, 30e3);
  }
  /** Sends feedback, with what the person chose of the diagnostics. Asks for nothing more: the form said what goes where. */
  /** Sends feedback. The words go at once (mailed like any message); with `attach`, the diagnostics follow as files, whole calls in parts of at
   *  most PART_BYTES, each on the server's drop when it fits, uploaded in the background. `study`: the sender also lets this report be used to
   *  improve JustChat; it says so in the report, beside what each person in its calls allowed. */
  async sendFeedback(
    kind: FeedbackKind,
    text: string,
    attach: boolean,
    call?: CallScope,
    study = false,
  ): Promise<'ok' | 'off' | 'failed'> {
    const to = await this.developer();
    if (!to) return 'off';
    const f = this.friend(to);
    if (!f || f.state === 'in') {
      const r = this.addFriend(friendCode(to));
      if (r === 'bad' || r === 'self') return 'failed';
    }
    // their name, in case the developer is not online to say it himself
    if (!this.friend(to)?.name) this.patchFriend(to, { name: 'Hankawa' }, true);
    const words = text.trim().slice(0, 4000);
    this.sendDm(to, words, undefined, kind);
    if (attach)
      void (async () => {
        const parts = await this.diag.bundle(
            { ...this.about(), ...(call ? { call } : {}), study: { sender: study } },
            call,
          ),
          base = `JustChat-${kind}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`;
        for (const [i, b] of parts.entries()) {
          const name = parts.length > 1 ? `${base}-${i + 1}of${parts.length}.zip` : `${base}.zip`;
          await this.sendFile(
            { k: 'd', pk: to },
            new File([b as Uint8Array<ArrayBuffer>], name, { type: 'application/zip' }),
            '',
            kind,
            true,
          );
        }
        void jt.log?.(`feedback diagnostics sent: ${parts.length} part(s)`).catch(() => {});
      })().catch(() => this.toast(this.t('fb.failed'), 'bad'));
    void jt.log?.(`feedback sent: ${kind}${attach ? ', diagnostics follow' : ', words only'}`).catch(() => {});
    return 'ok';
  }
  diagSummary(call?: CallScope) {
    return this.diag.summary(call);
  }
  // ---- after a call: how was it? (0.6.1) ---------------------------------------------------------------------------------------------
  /** One of three, voluntarily. Only the choice is counted on our server, for the day: no identity, no call, no words (server/main.ts rateStat). */
  rateCall(r: 1 | 2 | 3) {
    const x = this.state.rate;
    if (!x || x.r) return;
    this.up({ rate: { ...x, r } });
    this.sendHome('api/rate', { r });
  }
  /** Skipped, or done with: nothing more is sent. */
  dropRate() {
    if (this.state.rate) this.up({ rate: undefined });
  }
  async clearDiag() {
    await this.diag.clear();
    this.toast(this.t('diag.cleared'));
  }

  // ---- research recordings, the owner only (renderer/research.ts) --------------------------------------------------------------
  private research?: Research;
  /** the newest stream of every person, so that a recording started later finds it */
  private remote = new Map<string, MediaStream>();
  get mayResearch() {
    return mayResearch(this.state.me.pk);
  }
  researchCall(on: boolean) {
    const c = this.state.call;
    if (!c || !!c.research === on || (on && !(this.mayResearch && this.state.set.research))) return;
    const me = this.state.me,
      people = () =>
        (this.state.call?.people ?? c.people).map(p => ({
          id: p.id,
          name: p.name,
          hears: p.hears,
          ver: p.ver,
          caps: p.caps,
          helper: p.helper,
          noRec: p.noRec,
        }));
    if (on) {
      const g = this.group(c.group);
      this.research = new Research({
        app: this.state.info?.version,
        me: { id: me.pk, name: me.name, hears: me.hears, from: me.from },
        place: g && g.name !== c.name ? `${g.name} · ${c.name}` : c.name,
        kind: c.kind,
        callSince: c.since,
        pace: this.state.set.pace,
        device: this.state.engine?.device,
        caps: this.caps,
        people: people(),
        tracks:
          'NN-<first 8 of the public key>.webm: what that person sends; NN-me.webm: my microphone as sent; NN-heard.webm: everything played here',
      });
      this.keepCall(true);
      this.patchCall({ research: true });
      for (const l of c.lines) this.research.event({ ev: 'line', ...l, preview: undefined, before: true });
      this.researchTracks();
    } else {
      const r = this.research;
      this.research = undefined;
      void r?.close({ people: people() });
      this.patchCall({ research: false });
    }
    this.mesh?.sendAll(this.card());
    void jt.log?.(`research recording ${on ? 'started' : 'stopped'}`).catch(() => {});
  }
  private voiced = new Set<string>();
  /** What this computer made for others, for the recording: every translation, and every voice as it went out (one raw file per language). */
  private researchTrace(e: Record<string, unknown>, pcm?: Int16Array) {
    if (pcm) this.diag.voice(e as { s: string; u: number; q: number; n?: number; lang?: string }, pcm);
    else this.diag.event(e);
    const r = this.research;
    if (!r) return;
    if (!pcm) return r.event(e);
    const file = `out-${String(e.lang).replace(/\W/g, '')}.s16`,
      at = r.pcm(file, pcm),
      k = `${e.s}:${e.u}:${e.q}:${e.n}:${e.lang}`;
    if (!this.voiced.has(k)) {
      this.voiced.add(k);
      r.event({ ev: 'voice-file', s: e.s, u: e.u, q: e.q, n: e.n, lang: e.lang, file, byte: at, rate: 24000 });
    }
  }
  /** I would rather not have my voice recorded by whoever records this call. */
  skipResearch(on: boolean) {
    if (!this.state.call || !!this.state.call.noRec === on) return;
    this.patchCall({ noRec: on });
    this.mesh?.sendAll(this.card());
  }
  /** Every voice that may be recorded is, those who asked not to be are not. */
  private researchTracks() {
    this.diagTracks();
    const r = this.research,
      c = this.state.call;
    if (!r || !c) return;
    if (!r.has('me'))
      r.track('me', this.mixer.sent(), { who: this.state.me.pk, name: this.state.me.name, what: 'sent' });
    if (!r.has('heard')) r.track('heard', this.mixer.heard(), { what: 'played' });
    for (const p of c.people) {
      const k = p.id.slice(0, 8),
        want = !p.noRec && !p.helper && this.remote.has(p.id);
      if (want && !r.has(k)) r.track(k, this.remote.get(p.id), { who: p.id, name: p.name, hears: p.hears, ver: p.ver });
      else if (!want && r.has(k)) r.stop(k);
    }
  }
  private links = new Map<string, string>();
  /** How the voice connection to each person goes, written down when it changes kind, beside the screens' connections (research 18). */
  private logLink(id: string, st: PeerStats) {
    const k = `${st.state}${st.lan ? ' lan' : ''}`;
    const p = this.state.call?.people.find(x => x.id === id);
    if (this.links.get(id) === k || st.state === 'connecting' || !p?.ver) return; // after their card, which says who it is
    this.links.set(id, k);
    void jt
      .log?.(
        `voice ${(this.nameOf(id) || id.slice(0, 6)).slice(0, 24)} ${k}${st.rttMs === undefined ? '' : ` ${st.rttMs} ms there and back`} (their version ${p.ver})`,
      )
      .catch(() => {});
  }
  private iceServers(): RTCIceServer[] {
    const t = this.state.set.turn;
    return [
      { urls: STUN },
      ...(t.url ? [{ urls: t.url.split(/[\s,]+/).filter(Boolean), username: t.user, credential: t.pass }] : []),
    ];
  }
  /** A relay of our own, for networks that cannot reach each other directly. Short-lived access, asked for when needed; none when it isn't set up. */
  private home?: { at: number; servers: Promise<RTCIceServer[]> };
  private homeIce(): Promise<RTCIceServer[]> {
    // a relay of one's own, or no public servers at all: then nothing of ours is asked either (AGENTS.md, principle 1)
    if (this.state.set.turn.url || (!jt.web && !this.state.set.publicRelays)) return Promise.resolve([]);
    if (!this.home || Date.now() - this.home.at > 3600e3)
      this.home = {
        at: Date.now(),
        servers: jt.web
          ? jt.web.ice()
          : fetch(WEB_HOME + 'api/ice', { signal: AbortSignal.timeout(4000) })
              .then(r => r.json())
              .then(j => (Array.isArray(j.servers) ? j.servers : []))
              .catch(() => []),
      };
    // no relay (yet, or not reached): ask again after a few minutes instead of an hour, so one switched on in the meantime is used
    const h = this.home;
    void h.servers.then(x => {
      if (!x.length && this.home === h) h.at = Date.now() - 3300e3;
    });
    return this.home.servers;
  }
  /** How this network will do in calls; see net/netcheck.ts. */
  async checkNet(): Promise<NetReport> {
    return netCheck(STUN, await this.homeIce(), this.state.relays);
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
      this.research?.stop('me');
      this.researchTracks();
      this.patchCall({ micError: undefined });
    } catch (e) {
      this.mesh?.setTrack(null);
      this.patchCall({ micError: (e as Error).name });
    }
  }
  hangup() {
    const c = this.state.call;
    if (!c) return;
    const diagId = this.diag.end({
        people: c.people.map(p => ({ who: p.id.slice(0, 8), hears: p.hears, ver: p.ver, helper: p.helper })),
      }),
      // worth asking about: a call with somebody, long enough to have been one
      rate =
        Date.now() - c.since >= 20e3 && (this.met || c.people.some(p => p.ready && !p.helper)) && !this.state.lending
          ? { id: diagId, since: c.since, end: Date.now(), place: c.name }
          : undefined;
    void jt
      .log?.(`call ended after ${Math.round((Date.now() - c.since) / 1000)} s, ${c.people.length} others`)
      .catch(() => {});
    this.links.clear();
    for (const id of [...this.lives.keys()]) this.liveStop(id);
    this.liveAsked.clear();
    this.liveGave.clear();
    this.researchCall(false);
    this.remote.clear();
    this.recEnd();
    this.setSince(undefined);
    this.reportCall();
    setTimeout(() => this.claim(), 50);
    this.sayWhere(false);
    this.stopShow();
    this.screens?.close();
    this.screens = undefined;
    clearInterval(this.whereTimer);
    clearTimeout(this.aloneTimer);
    this.alone = false;
    clearInterval(this.ringTimer);
    if (c.ringing) this.signal.send(c.ringing, { t: 'unring', secret: c.secret });
    for (const p of c.people) if (this.listening.has(p.id)) this.ai.closeStream(p.id);
    this.ai.closeStream('self');
    this.mesh?.close();
    this.mesh = undefined;
    this.talk?.stop();
    this.talk = undefined;
    if (this.simulPeers.size) {
      this.simulPeers.clear();
      this.quickPartsSync();
    }
    this.clearWork();
    clearTimeout(this.knownTimer);
    this.clips?.forget();
    this.clips = undefined;
    for (const p of c.people) this.mixer.remove(p.id);
    this.mixer.closeMic();
    this.senders.clear();
    this.mixer.onMic = () => {};
    jt.inCall(false);
    clearTimeout(this.lostTimer);
    this.lostTimer = undefined;
    const back = this.state.view.k === 'call',
      group = this.group(c.group);
    this.up({ call: undefined, rate });
    if (this.slot?.on && !this.voice) void this.syncVoice();
    this.useCloud();
    if (back && c.with && this.friend(c.with)) this.go({ k: 'dm', pk: c.with });
    else if (back) this.go(group ? { k: 'group', secret: group.secret, ch: c.ch || undefined } : { k: 'home' });
    this.loreSoon();
    this.presence(false);
  }
  setMuted(m: boolean) {
    const c = this.state.call;
    if (!c || c.muted === m) return;
    if (!m && this.hushed(this.state.me.pk)) return this.toast('toast.hushed');
    this.mixer.setMuted(m);
    this.mesh?.silence(m);
    this.patchCall({ muted: m });
    this.mesh?.sendAll({ t: 'mute', on: m });
    if (m) this.ai.flush('self');
    this.sayWhere(true);
  }
  ptt(down: boolean) {
    if (!this.state.set.ptt || this.pttDown === down) return;
    this.pttDown = down;
    this.setMuted(!down);
  }
  setVolume(id: string, v: number) {
    this.tune(id, { o: v, d: v });
  }
  /** How I hear somebody: their own voice, their translated voice, or not at all. Only for me, and remembered for next time. */
  tune(pk: string, p: { o?: number; d?: number; m?: boolean }) {
    const was = this.state.set.tune[pk] ?? {},
      next = { ...was, ...p, m: p.m === undefined ? was.m : p.m ? (1 as const) : undefined };
    for (const k of ['o', 'd'] as const) if (next[k] === 1) delete next[k];
    if (next.m === undefined) delete next.m;
    const { [pk]: _x, ...rest } = this.state.set.tune;
    this.setSetting({ tune: Object.keys(next).length ? { ...rest, [pk]: next } : rest });
    this.applyTune(pk);
  }
  tuneOf(pk: string) {
    const t = this.state.set.tune[pk] ?? {};
    return { o: t.o ?? 1, d: t.d ?? 1, m: !!t.m || this.state.set.blocked.includes(pk) || this.hushed(pk) };
  }
  private applyTune(pk: string) {
    if (!this.state.call?.people.some(p => p.id === pk)) return;
    const t = this.tuneOf(pk);
    this.mixer.setOwn(pk, t.m ? 0 : t.o, t.m ? 0 : t.d);
    this.patchPerson(pk, { volume: t.m ? 0 : t.o });
  }
  /** Not to be heard from again on this computer: no messages, no calls, not heard in rooms. They are not told. */
  block(pk: string, on: boolean) {
    const l = this.state.set.blocked.filter(x => x !== pk);
    this.setSetting({ blocked: on ? [...l, pk] : l });
    this.applyTune(pk);
  }
  blocked(pk: string) {
    return this.state.set.blocked.includes(pk);
  }
  /** Held back by the group I am talking in. */
  hushed(pk: string, secret = this.state.call?.group) {
    const g = this.group(secret);
    return !!g && this.place(g).hush.includes(pk);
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
    this.callCount('fixes');
    const s = scriptLang(t),
      lang = !s
        ? l.lang && !/^(zh|ja|ko|ru|th|ar|hi|yue)$/.test(l.lang)
          ? l.lang
          : (latinLang(t) ?? 'en')
        : s === 'zh' && l.lang === 'ja'
          ? 'ja'
          : s,
      w = corrected(l.text, t);
    const { [key]: _h, ...huh } = c.huh;
    this.patchCall({
      huh,
      learn:
        w && !this.state.me.words.includes(w) && !this.loreFor(this.scope()).words.some(x => x.w === w)
          ? { ...c.learn, [key]: w }
          : c.learn,
    });
    this.talk?.amend(l.who, { uid: l.uid, seq: l.seq, text: t, lang });
    this.mesh?.sendAll({ t: 'fix', u: l.uid, q: l.seq, text: t, lang });
  }
  /** "I didn't get that" - the only way a speaker can learn that the translation came out wrong. */
  huh(l: Line) {
    const c = this.state.call;
    if (!c || c.huh[l.key]) return;
    this.patchCall({ huh: { ...c.huh, [l.key]: [this.state.me.name] } });
    this.callCount('huh');
    this.mesh?.send(l.who, { t: 'huh', u: l.uid, q: l.seq });
    this.talk?.again(l.key); // with the words around it, often the half of a sentence it was cut from
  }
  sendChat(text: string, picture?: Uint8Array, x?: Extra) {
    const t = text.trim().slice(0, 4000),
      c = this.state.call;
    if ((!t && !picture) || !c) return;
    const w = this.whereOfCall(c);
    // an answer or a mention: as a message of the friendship, which carries them
    if (x && w?.k === 'd') {
      if (t) this.callCount('text');
      return void this.sendDm(w.pk, t, undefined, undefined, x);
    }
    if (t) this.callCount('text');
    if (picture) this.callCount('pics');
    this.learnWord(t, this.scope());
    // in a group's room, or with a friend, what is typed belongs to that conversation and stays there
    if (this.group(c.group)) {
      const m = this.sendGroup(c.group!, t, chatOf(c.ch ?? ''), picture, undefined, x)!;
      this.mesh?.sendAll({ t: 'chat', id: m.id.slice(0, 16), text: t, m: wire(m) });
      return;
    }
    if (!t) return; // pictures go to groups and their channels only (docs/WEB.md)
    const id = token(10);
    this.putChat({ id, who: this.state.me.pk, text: t, at: Date.now(), mine: true });
    this.mesh?.sendAll({ t: 'chat', id, text: t });
    if (c.with && c.people.some(p => p.id === c.with))
      this.putDm(c.with, { id, mine: true, text: t, at: Date.now(), state: 'sent' });
  }
  // ---- "is writing" (only that somebody is, never what) ---------------------------------------------------------------------------
  private typedAt = new Map<string, number>();
  /** My composer changed (`on`: it holds something), or what it held was sent. Old versions ignore all of this. */
  typing(p: Where, on: boolean | 'sent') {
    const k = placeKey(p),
      last = this.typedAt.get(k) ?? 0;
    if (on === 'sent') return void this.typedAt.delete(k); // the message itself ends it for the others
    if (on ? Date.now() - last < TYPING_EVERY : !last) return;
    if (on) this.typedAt.set(k, Date.now());
    else this.typedAt.delete(k);
    const v = on ? 1 : 0;
    if (p.k === 'call') this.mesh?.sendAll({ t: 'typ', on: v });
    else if (p.k === 'g') {
      if (this.group(p.secret)) this.signal.broadcast(p.secret, { t: 'gtyp', c: p.ch, on: v });
    } else if (this.friend(p.pk)?.state === 'friend' && this.online(p.pk))
      this.signal.send(p.pk, { t: 'typ', on: v }, 3000);
  }
  private typeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private heardTyping(place: string, pk: string, on: boolean) {
    if (pk === this.state.me.pk || (on && this.blocked(pk))) return;
    const k = place + '|' + pk;
    clearTimeout(this.typeTimers.get(k));
    this.typeTimers.delete(k);
    if (on)
      this.typeTimers.set(
        k,
        setTimeout(() => this.heardTyping(place, pk, false), TYPING_MS),
      );
    const was = this.state.typing[place] ?? [];
    if (on === was.includes(pk)) return;
    const { [place]: _was, ...rest } = this.state.typing,
      now = on ? [...was, pk] : was.filter(x => x !== pk);
    this.up({ typing: now.length ? { ...rest, [place]: now } : rest });
  }
  /** who is writing there now, in the order they began */
  typers(p: Where): string[] {
    const l = this.state.typing[placeKey(p)] ?? [],
      c = this.state.call;
    return p.k === 'call' ? l.filter(pk => c?.people.some(x => x.id === pk)) : l;
  }
  /** Somebody explains a word in passing ("chela = beer", "pinche means damn", "摆烂的意思是…"): from then on recognition and translation of this
   *  place know it, for everybody in it (the group's words, docs/research/16-lexicon.md). Only my own messages, and only in the forms people use to explain. */
  private learnWord(text: string, s: { kind: 'group' | 'friend' | 'room'; id: string } | undefined) {
    const w = explained(text);
    if (!s || !w) return;
    const b = this.loreFor(s),
      had = b.words.find(x => x.w.toLowerCase() === w.w.toLowerCase());
    if (had && had.aka.join() === w.aka.join()) return;
    this.setLore(s, { words: [...b.words.filter(x => x !== had), w].slice(-80) });
    this.toast('toast.learned');
  }
  private putChat(m: {
    id: string;
    who: string;
    text: string;
    at: number;
    mine: boolean;
    aside?: boolean;
    p?: string;
  }) {
    const c = this.state.call;
    if (!c || c.chat.some(x => x.id === m.id)) return false;
    if (!m.mine) this.heardTyping('call', m.who, false);
    const l = this.look(m.who);
    this.patchCall({ chat: [...c.chat, { ...m, name: l.name, hue: l.hue }].slice(-300) });
    this.recChat({ ...m, name: l.name });
    this.trail({ ev: 'chat', ...m });
    return true;
  }
  private patchChat(id: string, out: string) {
    const c = this.state.call;
    if (c?.chat.some(x => x.id === id)) this.patchCall({ chat: c.chat.map(x => (x.id === id ? { ...x, out } : x)) });
    const r = this.rec,
      i = r?.keys.get('m' + id);
    if (r && i !== undefined && r.r.lines[i]) {
      r.r.lines[i] = { ...r.r.lines[i]!, out };
      this.recSoon();
    }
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
      ...(m.words.length && !this.caps.hear ? { words: m.words } : {}),
      caps: this.caps,
      share: s.voiceShare,
      callVoice: s.callVoice,
      // the generic voice I chose (0.4.12; earlier versions ignore it)
      ...(generic(s.genVoice) ? { gv: s.genVoice } : {}),
      // whoever listens for me is asked to send back what they understood
      ...(this.caps.hear ? {} : { own: 1 }),
      streamVoice: s.translationMode === 'stream' ? 1 : 0,
      // I listen with simultaneous interpretation: send me your captions every 0.3 s (0.7.8; earlier versions ignore it)
      ...(this.state.simulReady ? { simul: 1 } : {}),
      ...(s.seeMine ? { mt: 1 } : {}), // send me how you translated my words (0.6.28; earlier versions ignore it)
      // so that everybody here knows (0.4.8; earlier versions ignore it, and are named to the one who keeps it)
      ...(this.state.call?.rec ? { rec: 1 } : {}),
      ...(this.state.call?.research ? { ra: 1 } : {}),
      ...(this.state.call?.noRec || !s.letDiag ? { nr: 1 } : { dk: 1, ...(s.study ? { st: 1 } : {}) }),
      // keeps recent diagnostics of this call here: the lines as text, my own microphone (0.6.1; earlier versions ignore it)
      ...(this.diag.active ? { dg: 1 } : {}),
      // the group whose voice channel this is, for those who came by a link that only names the room (0.4.10; earlier versions ignore it)
      ...(this.state.call?.group && this.state.call.group === this.state.call.secret
        ? { gn: this.group(this.state.call.group)?.name }
        : {}),
    };
  }
  /** Come by a group's link into its voice channel without being a member: whoever has its secret may join it, and pictures and channels follow. */
  takeGroup() {
    const c = this.state.call;
    if (!c?.offerGroup || c.group) return;
    if (!this.group(c.secret)) this.addToGroups({ secret: c.secret, name: c.offerGroup, members: [], at: Date.now() });
    this.patchCall({ kind: 'group', group: c.secret, ch: '', offerGroup: undefined });
    this.mesh?.sendAll(this.card());
    this.loreSoon();
  }
  private syncSelf() {
    const m = this.state.me;
    this.talk?.update({
      id: m.pk,
      name: m.name,
      hears: m.hears,
      caps: this.caps,
      voiceShare: this.state.set.voiceShare,
      voice: this.voice,
      connected: true,
      from: m.from,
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
    this.lostSoon();
    this.patchCall({ ringing: undefined, people: [...c.people.filter(x => x.id !== id), p] });
    this.trail({ ev: 'join', who: id });
    this.applyTune(id);
    this.company();
    this.loreSoon();
  }
  private peerOut(id: string) {
    const c = this.state.call,
      p = c?.people.find(x => x.id === id);
    if (p?.ready && !p.helper) this.met = true;
    this.remote.delete(id);
    setTimeout(() => this.diagTracks(), 0); // their voice ends here, and what was played may now be kept
    this.research?.stop(id.slice(0, 8));
    this.trail({ ev: 'leave', who: id });
    this.talk?.leave(id);
    this.liveStop(id);
    this.liveAsked.delete(id);
    if (this.state.call?.liveGiven?.includes(id))
      this.patchCall({ liveGiven: this.state.call.liveGiven.filter(x => x !== id) });
    this.clearWork(id);
    this.clips?.forget(id);
    /* drops their voice from memory too */ if (this.listening.delete(id)) this.ai.closeStream(id);
    this.mixer.remove(id);
    this.own.delete(id);
    this.deaf.kicks = 0;
    void this.syncListening(); // whoever listened for somebody may just have left, or the rule changed with them (0.3.x leaving turns on `spread`)
    this.lostSoon();
    this.lastLang.delete(id);
    this.langRun.delete(id);
    if (this.simulPeers.delete(id)) this.quickPartsSync();
    for (const k of this.marks.keys()) if (k.startsWith(id + ':')) this.marks.delete(k);
    if (c && p) {
      this.patchCall({ people: c.people.filter(x => x.id !== id) });
      this.screens?.gone(id);
      this.company();
      if (p.ready) this.system('left', p);
      this.loreSoon();
    }
  }
  /** A group remembers who has been in it, so absent members' names are understood too. */
  private roster(secret: string, pk: string, m: { name: string; lang?: Lang; from?: string; aka: string[] } & Look) {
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
  private system(kind: 'joined' | 'left' | 'rec.on' | 'rec.off' | 'res.on' | 'res.off' | 'res.skip', p: Person) {
    const c = this.state.call;
    if (c && this.state.set.sounds && (kind === 'joined' || kind === 'left')) this.mixer.chime(kind);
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
    if (this.pictures.handle(id, m) || this.screens?.handle(id, m)) return;
    const u = num(m.u, 0, 1e9, 0),
      q = num(m.q, 0, 999, 0);
    switch (m.t) {
      case 'typ':
        this.heardTyping('call', id, !!m.on);
        break;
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
          gv: typeof m.gv === 'string' && generic(m.gv) ? m.gv : undefined,
          voice: prev?.voice,
          cloud: prev?.cloud,
          connected: true,
          from: region(m.from),
        });
        this.patchPerson(id, {
          name,
          ...look,
          ver: card.ver ?? '0.2.0',
          min: card.min,
          hears,
          caps: k,
          ready: true,
          aka: akas(m.aka),
          words: ownWords(m.words),
          helper: !!m.helper,
          from: card.from,
        });
        if (m.own) this.own.add(id);
        else this.own.delete(id);
        if (m.streamVoice === 1) t.streamPeers.add(id);
        else t.streamPeers.delete(id);
        if (m.simul === 1) this.simulPeers.add(id);
        else this.simulPeers.delete(id);
        this.quickPartsSync();
        if (m.mt) t.echo.add(id);
        else t.echo.delete(id);
        if (
          prev &&
          (prev.hears.join() !== hears.join() ||
            prev.caps.translate !== k.translate ||
            prev.caps.hear !== k.hear ||
            prev.caps.speak !== k.speak)
        )
          this.clearWork(id);
        if (prev && prev.hears.join() !== hears.join()) {
          // they changed their languages: shown as they now say, and heard here with them (research 33, 36); the stream opens again below
          this.clips?.forget(id);
          this.mixer.hush(id);
          this.lastLang.delete(id);
          this.langRun.delete(id);
          this.patchPerson(id, { speakingLang: undefined });
          if (this.listening.delete(id)) {
            this.mixer.listen(id);
            this.ai.closeStream(id);
          }
        }
        this.lostSoon();
        if (!m.helper)
          this.roster(c.group ?? c.secret, id, { name, ...look, lang: hears[0], from: card.from, aka: akas(m.aka) });
        this.pictures.want(id, card.av);
        this.loreSoon();
        if (!person.ready) this.system('joined', { ...person, name });
        this.trail({
          ev: 'person',
          who: id,
          name,
          hears,
          ver: card.ver,
          caps: k,
          from: m.from,
          dk: !!m.dk,
          st: !!m.st,
          nr: !!m.nr,
        });
        if (!!m.ra !== !!person.researching) {
          this.patchPerson(id, { researching: !!m.ra });
          if (m.ra || person.ready) this.system(m.ra ? 'res.on' : 'res.off', { ...person, name });
        }
        if (typeof m.gn === 'string' && m.gn.trim() && !c.group && !c.offerGroup && c.kind === 'room')
          this.patchCall({ offerGroup: m.gn.trim().slice(0, 40) });
        if (!!m.dg !== !!person.diag) this.patchPerson(id, { diag: !!m.dg });
        if (!!m.dk !== !!person.keepOk) {
          this.patchPerson(id, { keepOk: !!m.dk });
          this.diagTracks();
        }
        if (!!m.st !== !!person.study) {
          this.patchPerson(id, { study: !!m.st });
          this.trail({ ev: 'consent', who: id, st: !!m.st });
        }
        if (!!m.nr !== !!person.noRec) {
          this.patchPerson(id, { noRec: !!m.nr });
          if (m.nr) this.diag.refuse(id);
          if (m.nr && this.research) this.system('res.skip', { ...person, name });
          this.researchTracks();
        }
        if (!!m.rec !== !!person.keeps) {
          this.patchPerson(id, { keeps: !!m.rec });
          if (m.rec || person.ready) this.system(m.rec ? 'rec.on' : 'rec.off', { ...person, name });
        }
        if (person.friend && !m.helper) this.patchFriend(id, { ...card, seen: Date.now() }, true);
        if (m.callVoice) this.callVoiceOk.add(id);
        else this.callVoiceOk.delete(id);
        this.refreshForeign(id);
        void this.syncListening();
        this.liveSync();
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
      case 'cvoice': {
        const mem = t.members.get(id);
        if (mem) mem.cloud = str(m.k, 40) || undefined;
        break;
      }
      case 'mute':
        this.patchPerson(id, { muted: !!m.on, talking: false });
        break;
      case 'talk':
        this.trail({ ev: 'talk', who: id, on: !!m.on, u });
        // for somebody heard here, the lines carry this engine's numbers; theirs would land on other sentences
        if (!this.listening.has(id)) this.mark(id, u, !!m.on);
        this.patchPerson(id, { talking: !!m.on });
        this.liveTalk(id, !!m.on);
        break;
      case 'live':
        this.liveMessage(id, m);
        break;
      case 'part':
        if (isLang(m.lang)) this.noteLang(id, { lang: m.lang, text: '', live: true });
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
      case 'rx':
        // what reached them, for my research recording or my diagnostics; only what they chose to send (docs/research/20)
        if ((this.research || this.diag.active) && typeof m.k === 'string')
          this.trail({
            ev: 'rx',
            from: id,
            k: m.k.slice(0, 160),
            text: String(m.text ?? '').slice(0, 2000),
            lang: m.lang,
            out: m.out === undefined ? undefined : String(m.out).slice(0, 4000),
            outLang: m.outLang,
            state: m.state,
            unsure: m.unsure,
            fixed: m.fixed,
            tOut: Number(m.tOut) || undefined,
            tVoice: Number(m.tVoice) || undefined,
            aloud: m.aloud,
          });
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
        {
          const p = readPiece(m);
          if (!p) break;
          this.noteLang(id, p);
          t.piece(id, p);
        }
        break;
      case 'heard':
        this.wasHeard(id, m);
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
      case 'mtr':
        if (isLang(m.lang) && str(m.text, 1500))
          t.mirrored({ u, q, n: num(m.n, 0, 99, 0), lang: m.lang, text: str(m.text, 1500) });
        break;
      case 'draft':
        if (isLang(m.lang) && isLang(m.sl) && typeof m.s === 'string')
          t.draft(id, { s: m.s, u, q, lang: m.lang, sl: m.sl, text: str(m.text, 1500), src: str(m.src, 600) });
        break;
      case 'tr':
        if (
          isLang(m.lang) &&
          isLang(m.sl) &&
          typeof m.s === 'string' &&
          (m.s === id || c.people.some(p => p.id === m.s))
        )
          t.remote(
            {
              s: m.s,
              u,
              q,
              lang: m.lang,
              text: str(m.text, 1500),
              fail: m.fail ? 1 : undefined,
              src: str(m.src, 1200),
              sl: m.sl,
            },
            id,
          );
        break;
      case 'chat': {
        const text = str(m.text, 4000),
          mid = str(m.id, 16) || token(10);
        if (m.m && this.group(c.group)) {
          this.addGroup(c.group!, [m.m], false, id);
          break;
        }
        // a guest who came by a link writes without the group's key, or into somebody else's friendship: shown in the call all the same
        const aside = !!this.group(c.group) || (!!c.with && c.with !== id),
          // and as a guest I cannot check a group's message, but a picture in it is its author's, who is here and hands it over
          p = m.m && m.m.who === id && isPicture(m.m.p) ? (m.m.p as string) : undefined;
        if ((!text && !p) || !this.putChat({ id: mid, who: id, text, at: Date.now(), mine: false, aside, p })) break;
        if (p) this.pictures.want(id, p, undefined, true);
        if (!text) break;
        const dm = c.with === id && this.putDm(id, { id: mid, mine: false, text, at: Date.now() });
        if (this.tryComputer(id, mid, text)) break;
        void this.translateText(text).then(out => {
          if (!out) return this.askOut(id, mid, text);
          this.patchChat(mid, out);
          if (dm) this.patchDm(id, mid, { out });
        });
        break;
      }
    }
  }
  /** people who want to know what was understood of their words */
  private own = new Set<string>();
  private scribe = { id: '', at: 0 };
  /** I spoke and nobody said what they understood: my card makes every version since 0.3.0 check again whom it listens to. */
  private deaf = { from: 0, at: 0, kicks: 0, timer: undefined as any };
  private unheard(active: boolean) {
    const d = this.deaf;
    if (active) return void (d.from ||= Date.now());
    const long = d.from && Date.now() - d.from > 1200;
    d.from = 0;
    if (!long || this.caps.hear || d.timer || d.kicks >= 3) return;
    d.timer = setTimeout(() => {
      d.timer = undefined;
      const c = this.state.call;
      if (!c || this.caps.hear || !c.people.some(p => p.caps.hear) || Date.now() - d.at < 30e3) return;
      d.at = Date.now();
      d.kicks++;
      this.mesh?.sendAll(this.card());
    }, 8000);
  }
  /** My words, as somebody else's computer understood them. If several listen, one is enough. */
  private wasHeard(id: string, m: any) {
    const p = readPiece(m),
      now = Date.now(),
      t = this.talk;
    if (!p || !t || this.caps.hear) return;
    clearTimeout(this.deaf.timer);
    this.deaf.timer = undefined;
    this.deaf.kicks = 0;
    if (this.scribe.id !== id && now - this.scribe.at < 8e3 && t.members.has(this.scribe.id)) return;
    this.scribe = { id, at: now };
    // the same mark, not a copy: its end comes later. A sentence begun after this piece was over is not it.
    const k = `self:${p.uid}`,
      begun = this.mixer.micRing.total - 24000 * p.sec;
    let best: { a: number; b?: number } | undefined;
    for (const [x, v] of this.marks) if (x.startsWith('self:') && v.a <= begun && (!best || v.a > best.a)) best = v;
    if (best && !this.marks.has(k)) this.marks.set(k, best);
    const { spk, ...w } = p;
    t.piece(this.state.me.pk, w);
    // anybody in a call could send this; a voice is only learned from what a friend's computer says
    if (spk && this.friend(id)?.state === 'friend')
      this.learnFrom({ spk, sec: p.sec, conf: num(m.conf, 0, 1, 0), mood: p.mood, nonverbal: p.nonverbal });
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
  /** The engine counts the same samples as the replay buffer, from a later start. The first piece of a sentence begins where its mark does (0.6 s
   *  before the voice), which gives the difference; then each piece can be heard on its own. */
  private markPiece(id: string, p: { uid: number; seq: number; startMs: number; endMs: number }) {
    const m = this.marks.get(`${id}:${p.uid}`),
      at = (ms: number) => (ms / 1000) * 24000;
    if (!m) return;
    if (p.seq === 0) m.o = m.a - at(p.startMs);
    if (m.o !== undefined) (m.p ??= {})[p.seq] = [m.o + at(p.startMs), m.o + at(p.endMs)];
  }
  /** "Hear the original": the last ~100 s of sound stay in memory only. A line is one piece of a sentence or several joined ones; where the pieces
   *  are not known (heard on another computer), the whole sentence. */
  replay(l: Pick<Line, 'who' | 'uid' | 'seq' | 'parts'>) {
    const mine = l.who === this.state.me.pk,
      r = mine ? this.mixer.micRing : this.mixer.ring(l.who),
      pad = 24000 * 0.15;
    if (!r || !this.state.set.replay) return false;
    let a = Infinity,
      b = -Infinity;
    for (const x of l.parts ?? [l]) {
      const m = this.marks.get(`${mine ? 'self' : l.who}:${x.uid}`),
        q = m?.p?.[x.seq];
      if (!m) continue;
      a = Math.min(a, q ? q[0] - pad : m.a);
      b = Math.max(b, q ? q[1] + pad : (m.b ?? r.total));
    }
    if (a === Infinity) return false;
    const x = r.get(a, b);
    if (x.length < 2400) return false;
    this.mixer.hush('~replay');
    this.mixer.playRaw('~replay', x);
    return true;
  }
  /** A laugh or a short reaction is not translated: its original is replayed only if a translation was covering it. */
  private playLaugh(who: string, sec: number) {
    const r = this.mixer.ring(who);
    if (r && this.state.set.aloud && this.mixer.masked(who, sec + 0.75))
      this.mixer.playRaw(who, r.get(r.total - 24000 * (sec + 0.75), r.total - 24000 * 0.3));
  }
  /** The language shown beside somebody, which also decides whether their original steps back: the one they named until they clearly speak
   *  another (`shows`, research 36). */
  private noteLang(id: string, p: { lang: Lang; text: string; live?: boolean; nonverbal?: boolean }) {
    const l = p.lang,
      named = this.talk?.members.get(id)?.hears ?? [];
    let run = 0;
    if (named.includes(l)) this.langRun.delete(id);
    else if (!p.live && !p.nonverbal) {
      const r = this.langRun.get(id);
      run = r?.lang === l ? r.n + 1 : 1;
      this.langRun.set(id, { lang: l, n: run });
    }
    if (!shows(named, p, run)) return;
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
      all = [this.state.me, ...(c?.people ?? []), ...(this.group(c?.group)?.members ?? [])];
    return all
      .map(p => ({ name: spoken(p.name), hue: p.hue }))
      .filter(
        (p, i, a) => [...p.name].length > 1 && text.includes(p.name) && a.findIndex(x => x.name === p.name) === i,
      );
  }
  /** when each line was final here, and when its translation and its voice reached me: for whoever records the call for research */
  private rxSeen = new Map<string, { final: number; out?: number; voice?: number; sent?: boolean }>();
  private rxTrack(l: Line) {
    const c = this.state.call;
    if (
      !c ||
      c.noRec ||
      !this.state.set.letDiag ||
      l.who === this.state.me.pk ||
      !c.people.some(p => p.researching || (p.diag && !p.helper))
    )
      return;
    const now = Date.now();
    let x = this.rxSeen.get(l.key);
    if (!x && !l.live) this.rxSeen.set(l.key, (x = { final: now }));
    if (!x) return;
    if (l.out && !x.out) x.out = now;
    if (l.state === 'speaking' && !x.voice) x.voice = now;
    if (x.sent || !['done', 'skipped', 'failed'].includes(l.state ?? '')) return; // lines in my own language need nothing
    x.sent = true;
    // a moment later, so that a voice still on its way is counted
    setTimeout(() => {
      const k = this.state.call;
      if (!k || k.noRec) return;
      const v = k.lines.find(y => y.key === l.key) ?? l;
      // to whoever records this call for research, and to whoever keeps its diagnostics (0.6.3): what reached me, so that they can tell later
      for (const p of k.people)
        if (p.researching || (p.diag && !p.helper))
          this.mesh?.send(p.id, {
            t: 'rx',
            k: v.key,
            text: v.text,
            lang: v.lang,
            out: v.out,
            outLang: v.outLang,
            state: v.state,
            unsure: v.unsure,
            fixed: v.fixed,
            tOut: x.out && x.out - x.final,
            tVoice: x.voice && x.voice - x.final,
            aloud: this.state.set.aloud,
          });
      if (this.rxSeen.size > 400) this.rxSeen.delete(this.rxSeen.keys().next().value!);
    }, 8000);
  }
  /** a translated voice began to arrive for a line */
  private rxVoice(s: string, u: number, q: number) {
    const x = this.rxSeen.get(`${s}:${u}:${q % 100}`);
    if (x && !x.voice) x.voice = Date.now();
  }
  private putLine(l: Line) {
    const c = this.state.call;
    if (!c) return;
    this.statLine(l);
    this.rxTrack(l);
    this.recLine(l);
    this.trail({ ev: 'line', ...l, preview: undefined });
    if (l.gone) return this.patchCall({ lines: c.lines.filter(x => x.key !== l.key) });
    const i = c.lines.findIndex(x => x.key === l.key);
    this.patchCall({ lines: i >= 0 ? c.lines.map((x, k) => (k === i ? l : x)) : [...c.lines, l].slice(-200) });
  }
  private relayClip(to: string, h: { s: string; u: number; q: number }, pcm: Int16Array | null) {
    const talk = this.talk,
      mesh = this.mesh;
    if (!talk || !mesh) return;
    this.senders.push(
      to,
      h,
      pcm,
      () => talk.audioSession(h.s, to),
      b => {
        if (this.mesh === mesh) mesh.sendBulk(to, b);
      },
    );
  }

  // ---- showing a screen, see net/screens.ts ------------------------------------------------------------------------------------
  screens?: Screens;
  private volumes = new Map<string, number>();
  private speakers = new Map<string, HTMLVideoElement>();
  private duckTimer?: any;
  private showsChanged() {
    const s = this.screens,
      c = this.state.call;
    if (!s || !c) return;
    const m = s.mine;
    this.patchCall({
      show: m && { title: m.title, kind: m.kind, audio: m.audio, viewers: s.viewers(), peek: this.peeking },
      shows: [...s.shown].map(([id, x]) => ({
        id,
        kind: x.kind,
        audio: x.audio,
        watching: s.watching(id),
        live: s.streamOf(id)?.id,
        volume: this.volumes.get(id) ?? 1,
      })),
    });
    this.sayWhere(true);
  }
  /** windows and screens that can be shown, with small pictures; `quick`: names and icons only, in a tenth of the time */
  sources(quick = false): Promise<Source[]> {
    return jt.screens?.(quick) ?? Promise.resolve([]);
  }
  /** Returns why it did not work. `src`: chosen from our own list; browsers have one of theirs. */
  /** Shows my screen; an error's text key when it could not. */
  async startShow(src?: Source): Promise<string | undefined> {
    const e = await this.showScreen(src).catch(() => 'scr.fail');
    this.callCount(e ? 'scrFail' : 'scrOk');
    return e;
  }
  private async showScreen(src?: Source): Promise<string | undefined> {
    const s = this.state.set,
      mode = s.showMode;
    if (!this.screens) return 'scr.fail';
    if (src)
      await jt.chooseScreen?.({ id: src.id, sound: !s.showSound ? 'none' : src.kind === 'window' ? 'app' : 'all' });
    // our own program makes the pictures; Chromium is only asked for the sound then, and for everything where that doesn't work
    let feed = src && (await feedOf(jt, src, () => this.stopShow()));
    const quiet = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    let stream: MediaStream;
    if (feed && !s.showSound) stream = new MediaStream([feed.track]);
    else
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: FPS[mode], max: FPS[mode] }, width: { max: 1920 }, height: { max: 1080 } },
          // our own voices would come back to the people who spoke them
          audio: s.showSound ? { ...quiet, restrictOwnAudio: true, suppressLocalAudioPlayback: false } : false,
          ...(jt.web
            ? {
                systemAudio: 'include',
                windowAudio: 'window',
                selfBrowserSurface: 'exclude',
                surfaceSwitching: 'include',
                monitorTypeSurfaces: 'include',
              }
            : {}),
        } as DisplayMediaStreamOptions);
        if (feed) {
          for (const t of stream.getVideoTracks()) t.stop();
          stream = new MediaStream([feed.track, ...stream.getAudioTracks()]);
        }
      } catch (e) {
        feed?.close();
        return (e as Error).name === 'NotAllowedError' ? 'cancelled' : 'scr.fail';
      }
    const v = stream.getVideoTracks()[0],
      set = v?.getSettings();
    if (!v || !this.screens || !this.state.call) {
      feed?.close();
      stream.getTracks().forEach(t => t.stop());
      return 'scr.fail';
    }
    v.contentHint = mode === 'motion' ? 'motion' : 'detail';
    v.onended = () => this.stopShow(); // the window was closed, or the browser's own button was used
    this.screens.start(
      {
        stream,
        mode,
        title: src?.title ?? '',
        kind:
          src?.kind ??
          ({ monitor: 'screen', window: 'window', browser: 'tab' } as const)[set.displaySurface ?? 'monitor'] ??
          'screen',
        audio: !!stream.getAudioTracks()[0],
        feed,
        w: feed?.w ?? set.width ?? 1920,
        h: feed?.h ?? set.height ?? 1080,
      },
      this.mesh?.ids() ?? [],
    );
    return undefined;
  }
  stopShow() {
    this.peeking = false;
    this.screens?.stop(this.mesh?.ids() ?? []);
  }
  /** Under my own lines in a call: how the others read them; asked about one line, that line is shown at once where this computer can translate. */
  seeMine(on: boolean, key?: string) {
    this.setSetting({ seeMine: on });
    if (on && key) this.talk?.mirrorNow(key);
  }
  /** Whether I see what I show myself, to check it is the right thing (ui/screens.tsx). Off by default, it costs a little. */
  private peeking = false;
  peekShow(on: boolean) {
    this.peeking = on;
    if (!on) this.screens?.peek();
    this.showsChanged();
  }
  watch(id: string, yes: boolean) {
    if (yes) this.screens?.watch(id, innerWidth * devicePixelRatio * 0.7, innerHeight * devicePixelRatio * 0.6);
    else this.screens?.leave(id);
  }
  setShowVolume(id: string, v: number) {
    this.volumes.set(id, v);
    this.showVolumes();
    this.showsChanged();
  }
  /** Which element plays the sound of somebody's screen. Picture and sound stay in one element, so they stay together. */
  hearShow(id: string, v: HTMLVideoElement | undefined, old?: HTMLVideoElement) {
    if (v) this.speakers.set(id, v);
    else if (this.speakers.get(id) === old) this.speakers.delete(id);
    this.showVolumes(true);
    clearInterval(this.duckTimer);
    if (this.speakers.size) this.duckTimer = setInterval(() => this.showVolumes(), 120);
  }
  private showVolumes(output = false) {
    const s = this.state.set,
      low = s.duck && this.mixer.dubbing ? 0.35 : 1;
    for (const [id, v] of this.speakers) {
      const want = Math.min(1, s.volume * (this.volumes.get(id) ?? 1) * low);
      v.volume += Math.abs(want - v.volume) < 0.02 ? want - v.volume : (want - v.volume) * 0.5; // no clicks
      if (output) void (v as any).setSinkId?.(s.spk === 'default' ? '' : s.spk).catch(() => {});
    }
  }

  // ---- waiting for somebody ------------------------------------------------------------------------------------------------------
  // A voice room may stand open for hours with one person in it. Nobody hears them, so nothing is recognised, and after a minute the microphone is let go.
  private alone = false;
  private aloneTimer?: any;
  private whereTimer?: any;
  private company() {
    const c = this.state.call;
    if (!c) return;
    const alone = !c.people.some(p => !p.helper);
    clearTimeout(this.aloneTimer);
    if (alone) {
      this.ai.closeStream('self');
      this.aloneTimer = setTimeout(() => {
        if (!this.state.call || this.state.call.people.some(p => !p.helper)) return;
        this.alone = true;
        this.mesh?.setTrack(null);
        this.mixer.closeMic();
      }, 60e3);
    } else {
      if (this.alone) {
        this.alone = false;
        void this.mic();
      }
      this.openSelf();
    }
  }

  // ---- speech recognition wiring ----------------------------------------------------------------------------------------------
  private openSelf() {
    if (!this.state.call?.people.some(p => !p.helper)) return;
    this.mixer.onMic = x => this.ai.push('self', x);
    void this.ai.openStream('self', true, this.state.me.hears).catch(() => {});
  }
  private restartStreams() {
    this.ai.closeStream('self');
    this.openSelf();
    for (const id of this.listening.keys()) {
      this.mixer.listen(id);
      this.ai.closeStream(id);
      this.listening.delete(id);
    }
    void this.syncListening();
  }
  /** Someone without local AI still gets understood: whoever interprets for them also does the listening. */
  // ---- low latency (experimental, 0.7.3): Google Gemini Live Translate, with my own key, for people who agreed --------------------
  /** on this computer only, encrypted where the system allows (main/store.ts, web/bridge.ts); never in a card, a link or the settings */
  private liveKey?: string;
  /** whom I asked in this call, and what they said */
  private liveAsked = new Map<string, 'asked' | 'yes' | 'no'>();
  // ---- simultaneous interpretation (experimental, 0.7.8) ---------------------------------------------------------------------
  /** people in the call who listen to me simultaneously: my captions then come every 0.3 s */
  private simulPeers = new Set<string>();
  private simulQueue = Promise.resolve();
  /** which voice model my language needs; undefined where simultaneous interpretation does not speak it yet */
  simulVariant() {
    return simulVariant(this.state.me.hears[0]);
  }
  /** the files simultaneous interpretation needs for my language */
  simulFiles() {
    const v = this.simulVariant();
    return v ? filesFor(['simul']).filter(m => m.id === 'simul-mt' || m.id === 'simul-voice-' + v) : [];
  }
  simulModelsReady() {
    const f = this.simulFiles();
    return !!f.length && f.every(m => this.state.models.find(x => x.id === m.id)?.status === 'ready');
  }
  /** Starts or stops the simultaneous voice (switching, language, engine restart); off brings back the ordinary translator and voice. */
  private simulSync() {
    this.simulQueue = this.simulQueue.then(async () => {
      const s = this.state.set,
        variant = s.simul && !jt.web && this.simulModelsReady() ? this.simulVariant() : undefined,
        ready = await this.ai.simul(variant).catch(() => false);
      if (!!this.state.simulReady !== ready) {
        this.up({ simulReady: ready });
        if (this.state.call) this.mesh?.sendAll(this.card());
      }
      if (this.talk) this.talk.simulOn = ready;
      this.quickPartsSync();
    });
  }
  private quickPartsSync() {
    this.ai.quickParts(!!this.state.simulReady || this.simulPeers.size > 0);
  }
  async downloadSimul() {
    await this.download(['simul'], id => this.simulFiles().some(m => m.id === id));
    this.simulSync();
  }
  /** people I allowed in this call: asked again after a reconnect, they get the same answer */
  private liveGave = new Set<string>();
  private lives = new Map<string, LiveTranslate>();
  hasLiveKey() {
    return !!this.liveKey;
  }
  async setLiveKey(k: string) {
    const key = k.trim();
    this.liveKey = key || undefined;
    await jt.save('liveKey', key || null);
    this.liveSync(true);
  }
  /** whom to ask and whom to translate: when people, their languages, the setting or the key change */
  private liveSync(reset = false) {
    const c = this.state.call,
      on = !!c && this.state.set.live && !!this.liveKey;
    if (reset || !on) for (const id of [...this.lives.keys()]) this.liveStop(id);
    if (!c || !on) return;
    const me = this.state.me;
    for (const p of c.people) {
      // they speak what they hear first; Gemini finds the actual language itself and stays silent for mine
      if (p.helper || !p.ready || !p.hears.length || me.hears.includes(p.hears[0])) continue;
      const st = this.liveAsked.get(p.id);
      if (!st) {
        this.liveAsked.set(p.id, 'asked');
        this.mesh?.send(p.id, { t: 'live', ask: 1 });
      } else if (st === 'yes' && !this.lives.has(p.id)) this.liveStart(p.id);
    }
  }
  private liveMessage(id: string, m: any) {
    const c = this.state.call;
    if (!c?.people.some(p => p.id === id)) return;
    if (m.ask) {
      // somebody asks to send my voice to a cloud service for themselves: only I decide, once per call
      if (this.liveGave.has(id)) this.mesh?.send(id, { t: 'live', ok: 1 });
      else if (!c.liveAsks?.includes(id)) this.patchCall({ liveAsks: [...(c.liveAsks ?? []), id] });
    } else if (m.ok !== undefined && this.liveAsked.has(id)) {
      this.liveAsked.set(id, m.ok ? 'yes' : 'no');
      this.trail({ ev: 'live-consent', who: id.slice(0, 8), ok: !!m.ok });
      if (m.ok) this.liveSync();
      else this.liveStop(id);
    }
  }
  /** my answer to somebody who asked to translate my voice with a cloud service */
  liveAnswer(id: string, ok: boolean) {
    const c = this.state.call;
    if (!c) return;
    if (ok) this.liveGave.add(id);
    else this.liveGave.delete(id);
    this.patchCall({ liveAsks: (c.liveAsks ?? []).filter(x => x !== id), liveGiven: [...this.liveGave] });
    this.mesh?.send(id, { t: 'live', ok: ok ? 1 : 0 });
  }
  private liveStart(id: string) {
    const key = this.liveKey,
      to = this.state.me.hears[0];
    if (!key || !to) return;
    const who = id.slice(0, 8);
    const lt = new LiveTranslate(key, to, {
      audio: (clip, pcm) => {
        const p = this.state.call?.people.find(x => x.id === id);
        if (!pcm || (this.state.set.aloud && p && !p.plain)) this.mixer.play(id, clip, pcm, clip, true);
      },
      trace: e => this.trail({ ...e, who }),
      // what the service heard and said, beside the captions in diagnostics (only where diagnostics are kept)
      text: (heard, said) => this.trail({ ev: 'live-text', who, heard, said }),
      failed: why => {
        this.trail({ ev: 'live-failed', who, why });
        this.toast(this.t(LIVE_FAIL[why]), 'bad');
        if (why !== 'net') this.setSetting({ live: false });
      },
    });
    // their pitch from what they said earlier in the call picks the preset voice, so the first session need not wait for it
    lt.heard(this.mixer.recent(id, 30));
    this.lives.set(id, lt);
    this.talk?.cloud.add(id);
    this.mixer.listenLive(id, x => lt.push(x));
    if (this.state.call?.people.find(x => x.id === id)?.talking) this.liveTalk(id, true);
  }
  private liveTalk(id: string, on: boolean) {
    this.lives.get(id)?.talking(on);
  }
  private liveStop(id: string) {
    const lt = this.lives.get(id);
    if (!lt) return;
    lt.close();
    this.lives.delete(id);
    this.mixer.listenLive(id);
    this.talk?.cloud.delete(id);
  }
  private async syncListening() {
    const t = this.talk;
    if (!t) return;
    for (const id of [...t.members.keys()]) {
      // looked up anew each time: while a stream was being opened, somebody's abilities may have changed
      const s = t.members.get(id),
        all = [...t.members.values()];
      if (!s || id === this.state.me.pk) continue;
      const mine = !s.caps.hear && this.caps.hear && duties(this.state.me.pk, s, all).length > 0,
        on = this.listening.has(s.id);
      if (mine && !on) {
        const request = {};
        this.listening.set(s.id, request);
        const ok = await this.ai.openStream(s.id, s.voiceShare !== 'none', s.hears).catch(() => false);
        if (this.talk !== t) return;
        if (this.listening.get(s.id) !== request) continue;
        if (!ok) {
          this.listening.delete(s.id);
          this.trail({ ev: 'listen-failed', who: s.id.slice(0, 8) });
          continue;
        }
        // whoever listened before may have gone mid-sentence: what is still being said is heard from its start. The old helper's
        // version of it translates for nobody any more (its duties are empty), so it is not translated twice.
        const r = this.mixer.ring(s.id),
          tail = r ? speechTail(r) : undefined;
        if (tail) this.ai.push(s.id, tail);
        this.mixer.listen(s.id, x => this.ai.push(s.id, x)); // same tick: nothing between the tail and live sound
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
      if (d.stream.startsWith(LENT)) return;
      this.mark(d.stream, d.uid, d.active);
      if (d.stream === 'self') {
        this.mesh?.sendAll({ t: 'talk', u: d.uid, on: d.active });
        this.mixer.setTalking(d.active);
        this.unheard(d.active);
      } else this.patchPerson(d.stream, { talking: d.active });
    });
    e.on('partial', d => {
      if (d.stream.startsWith(LENT)) return this.lend?.partial(d);
      this.talk?.partial(who(d.stream), d);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'part', u: d.uid, q: d.seq, text: d.text, lang: d.lang });
      else if (d.lang) this.noteLang(d.stream, { lang: d.lang, text: '', live: true });
    });
    e.on('dropped', d => {
      if (d.stream.startsWith(LENT)) return this.lend?.dropped(d);
      this.talk?.drop(who(d.stream), d.uid, d.seq);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'void', u: d.uid, q: d.seq });
    });
    e.on('tentative', d => {
      if (d.stream.startsWith(LENT)) return this.lend?.tentative(d);
      if (d.stream === 'self') this.mesh?.sendAll({ t: 'tent', u: d.uid, text: d.text, lang: d.lang });
      this.talk?.tentative(who(d.stream), d);
    });
    e.on('piece', p => {
      this.trail({
        ev: 'asr',
        stream: p.stream,
        uid: p.uid,
        seq: p.seq,
        text: p.text,
        lang: p.lang,
        conf: p.conf,
        weak: p.weak,
        asrMs: p.asrMs,
        lagMs: p.lagMs,
        sec: +((p.endMs - p.startMs) / 1000).toFixed(2),
        paused: p.paused,
        nonverbal: p.nonverbal,
      });
      if (p.stream.startsWith(LENT)) return this.lend?.piece(p);
      this.markPiece(p.stream, p);
      const w: WirePiece = fromEngine(p);
      if (p.stream === 'self') {
        // "people are talking in there", for those who look at the room from outside
        if (Date.now() - this.spoke > 50e3) setTimeout(() => this.sayWhere(true), 100);
        this.spoke = Date.now();
        this.learnFrom({ ...p, sec: w.sec });
        this.mesh?.sendAll({
          t: 'piece',
          ...writePiece(w),
          // up to 0.2.1 this went out for people who had never agreed to anything as well
          spk:
            this.voiceOpen() || (this.state.set.callVoice && this.state.set.voiceShare === 'all') ? w.spk : undefined,
          // only how high I speak, so that a generic voice of about my height stands in for mine (research 21); not with "don't use my voice"
          f0: this.state.set.voiceShare === 'all' && this.state.set.genVoice === 'auto' ? w.f0 : undefined,
        });
      } else {
        this.noteLang(p.stream, p);
        if (this.own.has(p.stream))
          this.mesh?.send(p.stream, { t: 'heard', ...writePiece(w), conf: p.conf, spk: w.spk });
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
