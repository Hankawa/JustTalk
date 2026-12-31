// Engine process entry. Talks to the window over a MessagePort (audio never crosses the main process) and to main over parentPort.
import { readFileSync } from 'node:fs';
import { Engine } from './engine.ts';
import { CATALOG } from '../shared/catalog.ts';
import { net } from 'electron';
import type { SpeakRequest } from '../shared/types.ts';
const pp = (process as any).parentPort;
let engine: Engine;
const ports = new Set<any>();
const cast = (ev: string, d: unknown) => {
  for (const p of ports) p.postMessage({ ev, d });
};
/** Stretches of model files on their way from friends: the window has the connection, this process writes and checks. */
const feeds = new Map<number, (m: { b?: Uint8Array; end?: boolean; e?: string }) => void>();
let feedNo = 0;
async function* viaFriend(id: string, sha: string, from: number, to: number, signal: AbortSignal) {
  const r = ++feedNo,
    q: { b?: Uint8Array; end?: boolean; e?: string }[] = [];
  let bell = () => {};
  const stop = () => (q.push({ e: 'aborted' }), bell());
  feeds.set(r, m => (q.push(m), bell()));
  signal.addEventListener('abort', stop, { once: true });
  cast('need', { r, id, sha, from, to });
  try {
    for (;;) {
      const m = q.shift();
      if (!m) await new Promise<void>(f => (bell = f));
      else if (m.e) throw new Error(m.e);
      else if (m.end) return;
      else if (m.b) yield m.b;
    }
  } finally {
    feeds.delete(r);
    signal.removeEventListener('abort', stop);
    cast('needless', { r });
  }
}
const api: Record<string, (a: any, reply: (m: any) => void) => any> = {
  status: () => engine.status(),
  caps: () => engine.caps(),
  models: () => ({ list: engine.models.all(), free: engine.models.freeBytes(), dir: engine.models.dir }),
  start: a => engine.start(a?.stages),
  stop: () => engine.stop(),
  restart: () => engine.restart(),
  device: async a => {
    engine.setDevice(a.device);
    return engine.restart();
  },
  detect: () => engine.detect(),
  rescan: () => engine.rescan(),
  download: async a => {
    await engine.models.download(a.id);
  },
  cancelDownload: a => engine.models.cancel(a.id),
  removeModel: a => engine.models.remove(a.id),
  importModel: a => engine.models.importFile(a.path),
  shareable: () => engine.models.shareable(),
  readShared: a => engine.models.readShared(String(a.h), a.a, a.b),
  friendHas: a =>
    engine.models.addFriend(a.id, a.ids, {
      name: 'friend:' + a.id,
      max: 2,
      read: (m, from, to, signal) => viaFriend(a.id, m.sha256, from, to, signal),
    }),
  friendGone: a => engine.models.dropFriend(a.id),
  feed: a => feeds.get(a.r)?.(a),
  probe: () => engine.probe(),
  setProbe: a => engine.setProbe(a.probe),
  lore: a => engine.setLore(a),
  lexicon: a => engine.setKnown(a.shards ?? [], a.focus ?? []),
  world: a => engine.setWorld(!!a.on),
  simul: a => engine.setSimul(a.variant === 'zhen' || a.variant === 'ml' ? a.variant : undefined),
  quickParts: a => engine.setQuickParts(!!a.on),
  prefix: a => engine.prefix(String(a.text), a.to, String(a.forced ?? ''), Number(a.lora) || 0),
  pacedSpeak: (a, reply) =>
    engine.pacedSpeak({ id: String(a.id), text: String(a.text), spk: a.spk }, pcm => reply({ pcm })),
  pacedFeed: a => engine.pacedFeed(String(a.id), a.f ?? {}),
  pace: a => engine.setPace(a.pace),
  openStream: a => engine.openStream(a.id, { expressive: a.expressive, langs: a.langs }),
  closeStream: a => engine.closeStream(a.id),
  flushStream: a => engine.flushStream(a.id),
  translate: a => engine.translate(a.text, a.to, a.o),
  cancelSpeak: a => engine.cancelSpeak(a.id),
  speak: (a: SpeakRequest, reply) => engine.speak(a, pcm => reply({ pcm })),
  enrol: a => engine.enrol(new Float32Array(a.pcm), a.langs),
  voiceFromCall: a => engine.voiceFromCall(new Float32Array(a.pcm)),
  transcribe: a => engine.transcribe(new Float32Array(a.pcm), a.langs),
};
function attach(port: any) {
  ports.add(port);
  port.on('close', () => {
    ports.delete(port);
    for (const id of mine) engine.closeStream(id);
  });
  const mine = new Set<string>();
  port.on('message', async ({ data: m }: any) => {
    if (!m) return; // a message the port could not carry (a transferred buffer)
    if (m.push) {
      engine.pushAudio(m.push, m.pcm);
      return;
    }
    const { i, m: name, a } = m;
    if (name === 'openStream') mine.add(a.id);
    try {
      const f = api[name];
      if (!f) throw new Error('unknown call ' + name);
      port.postMessage({ i, r: await f(a, x => port.postMessage({ i, ...x })) });
    } catch (e) {
      port.postMessage({ i, e: String((e as Error).message ?? e) });
    }
  });
  port.start();
}
pp.on('message', async (e: any) => {
  if (e.data.init) {
    const at = process.env.JT_ATTACH;
    const { proxied, offline, ...init } = e.data.init;
    const store = {
      // where the system uses a proxy, some sites can only be reached through it and others are faster without: try both
      via: proxied ? [{ tag: ' (proxy)', get: (u: string, o: any) => net.fetch(u, o) as Promise<Response> }] : [],
      ...(offline ? { catalog: CATALOG.map(m => ({ ...m, urls: [] })) } : {}),
    };
    engine = new Engine({ ...init, store, ...(at ? { attach: JSON.parse(readFileSync(at, 'utf8')) } : {}) });
    for (const ev of ['status', 'model', 'speech', 'partial', 'tentative', 'piece', 'utteranceEnd', 'dropped', 'fault'])
      engine.on(ev, d => cast(ev, d));
    pp.postMessage({ ready: true });
  } else if (e.data.port) attach(e.ports[0]);
  else if (e.data.quit) {
    await engine?.stop().catch(() => {});
    pp.postMessage({ bye: true });
    process.exit(0);
  }
});
process.on('uncaughtException', e => {
  cast('fault', 'engine: ' + e.message);
  console.error(e);
});
