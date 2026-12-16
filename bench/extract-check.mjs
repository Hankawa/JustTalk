import { ttsServer, say } from './qtts.mjs';
import { request } from './http.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { LAB } from './lib.mjs';
const s = await ttsServer({ backend: 'vulkan' });
const wav = fs.readFileSync(path.join(LAB, 'out/anchor/zhf-en.wav'));
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  var r = await (
    await request(s.base + '/v1/audio/voices/extract', {
      method: 'POST',
      body: JSON.stringify({ wav_b64: wav.toString('base64') }),
    })
  ).json();
  console.log('extract', (performance.now() - t) | 0, 'ms frames', r.frames);
}
console.log(
  'spk identical',
  Buffer.from(r.spk_b64, 'base64').equals(fs.readFileSync(path.join(LAB, 'out/anchor/zhf-en.spk'))),
  'rvq identical',
  Buffer.from(r.rvq_b64, 'base64').equals(fs.readFileSync(path.join(LAB, 'out/anchor/zhf-en.rvq'))),
  'bytes',
  Buffer.from(r.rvq_b64, 'base64').length,
);
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  const q = await (
    await request(s.base + '/v1/audio/voices/extract', {
      method: 'POST',
      body: JSON.stringify({ spk_only: true, wav_b64: wav.toString('base64') }),
    })
  ).json();
  console.log(
    'spk only',
    (performance.now() - t) | 0,
    'ms',
    q.spk_b64 === r.spk_b64 ? 'same embedding' : 'DIFF',
    q.rvq_b64.length,
  );
}
const g = await say(s, 'This voice comes only from the inline embedding.', 'English', undefined, {
  spk_b64: r.spk_b64,
});
console.log('inline spk', g.dur.toFixed(2), 's ttfa', g.ttfa | 0);
const o = await request(s.base + '/v1/models');
console.log('cors header', o.body.headers['access-control-allow-origin']);
await s.stop();
process.exit();
