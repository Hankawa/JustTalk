import { audioServer, fleurs, M, sleep } from './lib.mjs';
import { speak, TTS } from './tts.mjs';
import fs from 'node:fs';
const [, , backend, mode] = process.argv;
const id = 'qwen3tts-0.6b-' + mode;
const m = TTS[id];
const srv = await audioServer({ backend, models: [{ id, mode: 'streaming', ...m.cfg }] });
const u = fleurs('cmn_hans_cn', 3)[1];
const ref = { path: u.file.replaceAll('\\', '/'), text: u.raw };
for (const [t, l] of [
  ['Hello there, nice to meet you today.', 'en'],
  ['今日はとても天気がいいですね。', 'ja'],
  ['오늘 날씨가 정말 좋네요.', 'ko'],
])
  try {
    const g = await speak(srv, id, m.body(t, l, ref));
    console.log(
      backend,
      mode,
      l,
      'ttfa',
      g.ttfa | 0,
      'total',
      g.total | 0,
      'audio',
      (g.pcm.length / 2 / 24000).toFixed(2),
      'chunks',
      g.chunks,
      JSON.stringify(g.meta).slice(0, 200),
    );
  } catch (e) {
    console.log(backend, mode, l, 'ERR', e.message, e.cause?.message, 'exit', srv.proc.exitCode, srv.proc.signalCode);
    if (srv.proc.exitCode !== null) break;
  }
console.log(fs.readFileSync('../.lab/server-18080.log', 'utf8').slice(-300));
if (srv.proc.exitCode === null) await srv.stop();
process.exit();
