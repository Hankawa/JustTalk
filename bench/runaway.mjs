import { ttsServer, regVoice, say, CONV, QL } from './qtts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { LAB } from './lib.mjs';
const X = { zh: CONV.zh, en: CONV.en, ja: CONV.ja };
for (const [talker, batch] of [
  ['Q8_0', 1],
  ['Q4_K_M', 1],
  ['Q8_0', 3],
  ['Q4_K_M', 3],
]) {
  const s = await ttsServer({ backend: 'vulkan', talker, args: ['--max-batch', String(batch)] });
  const out = [];
  for (const v of ['zhf', 'zhm', 'enm']) {
    await regVoice(s, v, fs.readFileSync(path.join(LAB, `out/anchor/${v}.wav`)), '');
    let cap = 0,
      n = 0,
      sec = 0,
      tot = 0;
    for (const l in X)
      for (const t of X[l]) {
        const g = await say(s, t, QL[l], v, { max_new_tokens: 150 });
        n++;
        sec += g.dur;
        tot += g.total;
        if (g.dur > 11.5) cap++;
      }
    out.push(`${v}: runaway ${cap}/${n} avg ${(sec / n).toFixed(1)}s ${(tot / n) | 0}ms`);
  }
  console.log(talker, 'batch', batch, '|', out.join(' | '));
  await s.stop();
}
process.exit();
