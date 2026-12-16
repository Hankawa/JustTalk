import { audioServer, fleurs, M } from './lib.mjs';
import { request } from './http.mjs';
import fs from 'node:fs';
const s = await audioServer({
  backend: 'vulkan',
  models: [
    {
      id: 'c',
      task: 'asr',
      mode: 'offline',
      family: 'cohere_asr2',
      path: M('asr/cohere-transcribe-2.0-nano-q8_0.gguf'),
    },
    { id: 'sv', family: 'sense_asr', task: 'asr', mode: 'offline', path: M('asr/sensevoice-small-q8.gguf') },
  ],
});
for (const l of ['cmn_hans_cn', 'en_us', 'ja_jp', 'ko_kr']) {
  const u = fleurs(l, 8)[5];
  const w = fs.readFileSync(u.file).toString('base64');
  for (const [m, o] of [
    ['sv', { return_timestamps: 'true', audio_chunk_mode: 'none', keep_tags: 'true' }],
    ['c', { return_timestamps: 'true' }],
  ]) {
    let r, ms;
    for (let i = 0; i < 2; i++) {
      const t = performance.now();
      r = await (
        await request(s.base + '/v1/tasks/run', {
          method: 'POST',
          body: JSON.stringify({ model: m, request: { audio_base64: w, options: o } }),
        })
      ).text();
      ms = performance.now() - t;
    }
    console.log(m, ms | 0, 'ms dur', u.dur, r.slice(0, 620), '...', r.slice(-160));
  }
}
await s.stop();
process.exit();
