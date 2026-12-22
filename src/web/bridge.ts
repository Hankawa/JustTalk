import { withoutVoice } from '../shared/card.ts';
// What the desktop program's main process does for the window, done by the browser instead. The rest of the app does not notice the difference.
import type { Bridge, CardInfo, WebInfo } from '../renderer/engine-client.ts';
import {
  CardError,
  inspect,
  makeIdentityCard,
  makeNameCard,
  merge,
  openIdentityCard,
  owner,
  pack,
  usePictures,
} from '../shared/card.ts';
import { getPublicKey, hexToBytes, token } from '../net/crypto.ts';
import type { UpdateState } from '../shared/update.ts';
import { blobs, data, pictures, records } from './db.ts';
import { WebEngine } from './engine.ts';
import { canPasskey, forgetPasskey, makePasskey, usePasskey } from './passkey.ts';

declare const __VERSION__: string;
/** Set by the server, see server/config.mjs. Everything is optional: without it the app works with public servers only. */
interface Config {
  relays?: string[];
  ice?: boolean;
  cloud?: { by: string; voices: boolean; ours?: boolean; auto?: boolean };
  /** the server's public key for web push, when it offers it */ push?: string;
  /** files wait there for people who are offline (server/drop.ts) */ drop?: boolean;
  /** where feedback goes, checked against the hash the app carries */ feedback?: string;
  /** pictures can be explained (server/cloud/picture.ts, 0.6.7) */ pic?: boolean;
  /** accounts can be kept, sealed (server/keep.ts, 0.6.24) */ keep?: boolean;
  voiceSync?: boolean;
}
const base = new URL('./', location.href.split('#')[0]).href;
let config: Config = {};
const answer = async <T>(f: () => Promise<T> | T): Promise<T | { error: string }> => {
  try {
    return await f();
  } catch (e) {
    return { error: e instanceof CardError ? e.code : 'failed' };
  }
};

// ---- links: /#join/<secret>/<name> and /#add/<friend code>. What follows the # is never sent to the server. ---------------------
const taken = () => {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
};
const linkHere = () => (/^#(join|add|login|keep)\//.test(location.hash) ? location.href : undefined);

// ---- files ----------------------------------------------------------------------------------------------------------------------
function pick(accept: string): Promise<File | undefined> {
  return new Promise(ok => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => ok(i.files?.[0]);
    i.oncancel = () => ok(undefined);
    i.click();
  });
}
function give(name: string, b: Uint8Array<ArrayBuffer> | Blob, type = 'image/png') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b instanceof Blob ? b : new Blob([b], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}

// ---- identity cards, the same files as on the desktop ------------------------------------------------------------------------------
let card: { file: Uint8Array; open?: any } | undefined;
const load = (file: Uint8Array): CardInfo => {
  const k = inspect(file);
  card = k.kind === 'identity' ? { file } : undefined;
  return k;
};

// ---- a phone must not fall asleep in the middle of a call ----------------------------------------------------------------------------
let awake: { release(): Promise<void> } | undefined,
  calling = false;
async function stayAwake() {
  if (!calling || awake || document.visibilityState !== 'visible') return;
  const l = await (navigator as any).wakeLock?.request('screen').catch(() => undefined);
  if (!l) return;
  awake = l;
  l.addEventListener('release', () => (awake = undefined));
  if (!calling) void l.release();
}
document.addEventListener('visibilitychange', () => void stayAwake());

// ---- the server may get a new version while the page is open. It keeps working; the person decides when to load the new one. ---------
let built: number | undefined,
  tell: (s: UpdateState) => void = () => {};
async function look() {
  if (document.visibilityState !== 'visible') return;
  try {
    const v = await (
      await fetch(base + 'version.json', { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    ).json();
    built ??= v.built;
    if (v.built !== built) tell({ state: 'ready', version: String(v.version), notes: '' });
  } catch {
    /* offline: later */
  }
}
void look();
setInterval(() => void look(), 20 * 60e3);
document.addEventListener('visibilitychange', () => void look());

// ---- a log like the desktop program's logs/call.log, for fault reports: decisions, never what people said. The newest 512 KB. --------
let logBuf = '',
  logging: Promise<void> | undefined,
  logWrites = 0;
function weblog(line: string) {
  logBuf += `${new Date().toISOString()} ${String(line).slice(0, 2000)}\n`;
  // one write at a time; what comes meanwhile goes with the next
  return (logging ??= flushLog().finally(() => (logging = undefined)));
}
async function flushLog() {
  while (logBuf) {
    const b = logBuf;
    logBuf = '';
    try {
      await blobs.put('logs', 'call.log', b, true);
      if (++logWrites % 40) continue;
      const l = (await blobs.list('logs')).find(x => x.name === 'call.log');
      if (l && l.size > 1 << 20) {
        const all = await blobs.read('logs', 'call.log', l.size - (512 << 10));
        if (all) await blobs.put('logs', 'call.log', all);
      }
    } catch {
      /* a log must never take anything down */
    }
  }
}
addEventListener('pagehide', () => void flushLog());

// ---- the identity lives only here: ask the browser not to clear it when the disk gets full (docs/research/35-first-join.md) --------------
// Chrome, Edge and Safari decide silently; Firefox would ask with a window of its own, so there it waits until the person saves their identity.
function keep() {
  if (/Firefox\//.test(navigator.userAgent)) return;
  void navigator.storage
    ?.persisted?.()
    .then(on => on || navigator.storage.persist())
    .catch(() => {});
}
void data.all().then(d => d.onboarded && keep());

const engine = new WebEngine(base);
const nothing = async () => {};
const never = () => () => {};
export const web: WebInfo = {
  base,
  relays: () => config.relays ?? [],
  cloud: () => config.cloud,
  home: () => ({
    drop: !!config.drop,
    ...(config.feedback ? { feedback: config.feedback } : {}),
    ...(config.pic ? { pic: true } : {}),
    ...(config.voiceSync ? { voiceSync: true } : {}),
    ...(config.keep ? { keep: true } : {}),
  }),
  passkey: { can: canPasskey, make: makePasskey, use: () => usePasskey(), forget: forgetPasskey },
  canText: () => engine.canText,
  desktop: /Windows NT/.test(navigator.userAgent) && !matchMedia('(pointer: coarse)').matches,
  canPush() {
    if (!config.push || !('serviceWorker' in navigator)) return 'no';
    // Safari on iPhone and iPad offers pushes only to pages added to the home screen
    if (!('PushManager' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'install' : 'no';
    return 'yes';
  },
  async push(on, sign) {
    try {
      const reg = await navigator.serviceWorker.register(base + 'sw.js', { scope: base }),
        send = (b: object) =>
          fetch(base + 'api/push', { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(8000) });
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!on) {
        if (sub) {
          await send({ ev: sign(sub.endpoint), off: true }).catch(() => {});
          await sub.unsubscribe();
        }
        return 'ok';
      }
      if ((await Notification.requestPermission()) !== 'granted') return 'denied';
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: config.push });
      return (await send({ ev: sign(sub.endpoint), sub: sub.toJSON() })).ok ? 'ok' : 'failed';
    } catch {
      return 'failed';
    }
  },
  async ice() {
    if (!config.ice) return [];
    try {
      return (await (await fetch(base + 'api/ice', { signal: AbortSignal.timeout(4000) })).json()).servers ?? [];
    } catch {
      return [];
    }
  },
};
const bridge: Bridge = {
  web,
  async load() {
    const [db] = await Promise.all([
      data.all(),
      fetch(base + 'config.json', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
        .then(r => r.json())
        .then(c => (config = c))
        .catch(() => {}),
    ]);
    return db;
  },
  save: async (k, v) => {
    await data.set(k, v);
    if (k === 'onboarded' && v) keep();
  },
  info: async () => ({
    version: __VERSION__,
    cpu: '',
    cores: navigator.hardwareConcurrency || 4,
    ramGB: 0,
    locale: navigator.language,
    langs: [...(navigator.languages ?? [navigator.language])],
    link: linkHere(),
    e2e: false,
    data: '',
  }),
  pictures: () => pictures.all(),
  savePicture: (h, b) => pictures.save(h, b),
  keepPictures: h => pictures.keep(h),
  records,
  blobs: {
    put: (a, n, d, append) => blobs.put(a, n, d, append),
    read: (a, n, f, t) => blobs.read(a, n, f, t),
    list: a => blobs.list(a),
    move: (a, f, t) => blobs.move(a, f, t),
    drop: (a, n) => blobs.drop(a, n),
    async saveAs(a, n, as, type) {
      const b = await blobs.whole(a, n);
      if (!b) return false;
      give(as.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').slice(-120) || 'file', type ? new Blob([b], { type }) : b);
      return true;
    },
  },
  log: line => weblog(line),
  reload: async () => location.reload(),
  linkTaken: taken,
  openExternal: u => {
    if (/^https?:\/\//i.test(u)) window.open(u, '_blank', 'noopener,noreferrer');
  },
  inCall: on => {
    calling = on;
    if (on) void stayAwake();
    else void awake?.release();
  },
  engineLink: async () => {
    const { port1, port2 } = new MessageChannel();
    engine.serve(port1);
    window.postMessage('jt:engine-port', location.origin, [port2]);
  },
  onLink: f => {
    const h = () => {
      const l = linkHere();
      if (l) f(l);
    };
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  },
  cardLoad: b => answer(() => load(b)),
  cardPick: () =>
    answer(async () => {
      const f = await pick('image/png');
      return f && load(new Uint8Array(await f.arrayBuffer()));
    }) as Promise<CardInfo | { error: string } | undefined>,
  cardSave: o =>
    answer(async () => {
      let out: Uint8Array<ArrayBuffer>;
      if (o.kind === 'name') out = makeNameCard(o.png, o.code, o.name);
      else {
        const db = pack(await data.all(), !!o.talks),
          pw = String(o.password ?? '');
        out = await makeIdentityCard(
          o.png,
          { app: __VERSION__, db, pictures: usePictures(db, await pictures.all()) },
          pw,
        );
        if ((await openIdentityCard(out, pw)).db.sk !== db.sk) throw new CardError('damaged');
        await data.set('cardAt', Date.now());
        // somebody who keeps their identity wants this browser to keep it too; in Firefox this is the moment to ask
        void navigator.storage?.persist?.().catch(() => {});
      }
      const name = `JustChat ${o.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'card'}${o.kind === 'identity' ? ' ID' : ''}.png`;
      give(name, out);
      return { path: name };
    }),
  cardMake: o =>
    answer(async () => {
      const db = pack(await data.all(), !!o.talks, o.recovery),
        out = await makeIdentityCard(
          o.png,
          { app: __VERSION__, db, pictures: usePictures(db, await pictures.all()) },
          o.password,
        );
      if ((await openIdentityCard(out, o.password)).db.sk !== db.sk) throw new CardError('damaged');
      return out;
    }) as Promise<Uint8Array | { error: string }>,
  cardOpen: (password, recovery) =>
    answer(async () => {
      if (!card) throw new CardError('not-a-card');
      const j = (card.open = await openIdentityCard(card.file, password));
      if (recovery) withoutVoice(j.db);
      return owner(j, await data.all(), getPublicKey(hexToBytes(j.db.sk)));
    }),
  cardApply: () =>
    answer(async () => {
      const j = card?.open;
      if (!j) throw new CardError('not-a-card');
      const here = await data.all(),
        next = merge(here, j.db, here.sk === j.db.sk);
      for (const [h, b] of Object.entries(j.pictures ?? {})) await pictures.save(h, b as string);
      next.here = { id: here.here?.id ?? token(10), since: Math.max(Date.now(), (here.here?.since ?? 0) + 1) };
      next.cardAt = Date.now(); // whoever restored from a card has one
      await data.replace(next);
      location.reload();
      return true as const;
    }),
  cardForget: async () => {
    card = undefined;
  },
  cardRenew: sk =>
    answer(async () => {
      if (!/^[0-9a-f]{64}$/.test(sk)) throw new CardError('damaged');
      const here = await data.all(),
        friends = (here.friends ?? []).map((f: any) => (f.state === 'friend' ? { ...f, state: 'out' } : f));
      await data.replace({ ...here, sk, friends, formerly: here.sk, cardAt: undefined });
      location.reload();
      return true as const;
    }),
  // a browser tab has no window frame, notification area, updater or folders
  setBackground: nothing,
  checkUpdate: look,
  downloadUpdate: nothing,
  installUpdate: async () => location.reload(),
  autoUpdate: nothing,
  pickModel: async () => [],
  pickModelsDir: async () => undefined,
  showFolder: () => {},
  attention: () => {},
  focus: () => window.focus(),
  setDevice: () => {},
  win: () => {},
  onMax: never,
  onHidden: never,
  onDnd: never,
  onUpdate: f => {
    tell = f;
    return () => (tell = () => {});
  },
};
(window as any).jt = bridge;
