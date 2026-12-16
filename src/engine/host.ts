// Engine process entry. Talks to the window over a MessagePort (audio never crosses the main process) and to main over parentPort.
import { readFileSync } from 'node:fs';
import { Engine } from './engine.ts';
import type { SpeakRequest } from '../shared/types.ts';
const pp = (process as any).parentPort;
let engine: Engine;
const ports = new Set<any>();
const cast = (ev: string, d: unknown) => {
  for (const p of ports) p.postMessage({ ev, d });
};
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
  download: async a => {
    await engine.models.download(a.id);
  },
  cancelDownload: a => engine.models.cancel(a.id),
  removeModel: a => engine.models.remove(a.id),
  importModel: a => engine.models.importFile(a.path),
  probe: () => engine.probe(),
  setProbe: a => engine.setProbe(a.probe),
  lore: a => engine.setLore(a),
  openStream: a => engine.openStream(a.id, { expressive: a.expressive, langs: a.langs }),
  closeStream: a => engine.closeStream(a.id),
  flushStream: a => engine.flushStream(a.id),
  translate: a => engine.translate(a.text, a.to, a.o),
  cancelSpeak: a => engine.cancelSpeak(a.id),
  speak: (a: SpeakRequest, reply) => engine.speak(a, pcm => reply({ pcm })),
  enrol: a => engine.enrol(new Float32Array(a.pcm), a.langs),
  voiceFromCall: a => engine.voiceFromCall(new Float32Array(a.pcm)),
};
function attach(port: any) {
  ports.add(port);
  port.on('close', () => {
    ports.delete(port);
    for (const id of mine) engine.closeStream(id);
  });
  const mine = new Set<string>();
  port.on('message', async ({ data: m }: any) => {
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
    engine = new Engine({ ...e.data.init, ...(at ? { attach: JSON.parse(readFileSync(at, 'utf8')) } : {}) });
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
