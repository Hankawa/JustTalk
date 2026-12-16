import fs from 'node:fs';
import path from 'node:path';
import { llama } from './casual.mjs';
import { LAB } from './lib.mjs';
const s = await llama('asr2/q17-Q4_K_M.gguf', 'asr2/q17-mm.gguf');
const P = await (await fetch(s.base + '/props')).json();
console.log('marker', P.media_marker, JSON.stringify(P.modalities), '\n', P.chat_template.slice(0, 1500));
const ask = async (wav, ctx, pre, extra = {}) => {
  const t = performance.now(),
    r = await fetch(s.base + '/completion', {
      method: 'POST',
      body: JSON.stringify({
        prompt: {
          prompt_string: `<|im_start|>system\n${ctx}<|im_end|>\n<|im_start|>user\n<|audio_start|>${P.media_marker ?? '<__media__>'}<|audio_end|><|im_end|>\n<|im_start|>assistant\n${pre}`,
          multimodal_data: [wav.toString('base64')],
        },
        temperature: 0,
        n_predict: 200,
        cache_prompt: true,
        special: true,
        ...extra,
      }),
    });
  const j = await r.json();
  return {
    ms: Math.round(performance.now() - t),
    c: j.content ?? JSON.stringify(j),
    p: j.completion_probabilities?.map(x => [x.token, +Math.exp(x.logprob).toFixed(2)]),
    n: j.timings?.prompt_n,
  };
};
const R = fs
  .readFileSync(path.join(LAB, 'conv/set.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map(x => JSON.parse(x));
for (const id of ['ramc-001', 'ramcfast-000', 'mix-000', 'jatalk-000', 'read-de-001']) {
  const r = R.find(x => x.id === id),
    w = fs.readFileSync(path.join(LAB, 'conv/wav', id + '.wav'));
  console.log('\nREF', r.text);
  const a = await ask(w, '', '');
  console.log(a.ms, a.n, JSON.stringify(a.c));
  const m = a.c.match(/^language ([^<]*)<asr_text>(.*)$/s);
  if (m) {
    const half = m[2].slice(0, m[2].length >> 1);
    const b = await ask(w, '', `language ${m[1]}<asr_text>${half}`, { n_probs: 1 });
    console.log(b.ms, b.n, 'after', JSON.stringify(half), '->', JSON.stringify(b.c), JSON.stringify(b.p?.slice(0, 8)));
  }
}
const z = Buffer.alloc(44 + 32000);
fs.readFileSync(path.join(LAB, 'conv/wav/ramc-001.wav')).copy(z, 0, 0, 44);
z.writeUInt32LE(32000, 40);
z.writeUInt32LE(36 + 32000, 4);
console.log('silence', JSON.stringify((await ask(z, '', '')).c));
await s.stop();
process.exit(0);
