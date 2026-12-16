// Does the conversation so far help the recogniser, and does it ever leak into the result?
import fs from 'node:fs';
import path from 'node:path';
import { llama, qwen } from './casual.mjs';
import { LAB, quant } from './lib.mjs';
import { tally, units } from './score.mjs';
const id = process.argv[2] ?? 'q17-Q4_K_M',
  mm = id.startsWith('q17') ? 'q17-mm' : 'q06-mm';
const s = await llama(`asr2/${id}.gguf`, `asr2/${mm}.gguf`);
const ROWS = fs
    .readFileSync(path.join(LAB, 'conv/set.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(x => JSON.parse(x))
    .filter(r => r.ctx?.length),
  wav = r => fs.readFileSync(path.join(LAB, 'conv/wav', r.id + '.wav'));
const bare = t => t.replace(/[\p{P}\p{S}\s]/gu, ''),
  junk = '周末想一起玩游戏的人请在群里报名，地点在小明家，记得带零食和饮料。';
const V = {
  none: () => '',
  history: r => r.ctx.map(bare).join(' '),
  historyPunct: r => r.ctx.join('\n'),
  last1: r => r.ctx.at(-1),
  unrelated: () => junk,
  wrongHistory: (r, i) => ROWS[(i + 37) % ROWS.length].ctx.join('\n'),
};
for (const [k, f] of Object.entries(V)) {
  const rows = [];
  for (const [i, r] of ROWS.entries()) {
    const c = f(r, i),
      t = performance.now(),
      j = await qwen(s.base, wav(r), { context: c });
    rows.push({ ref: r.text, lang: r.lang, hyp: j.choices[0].message.content, ms: performance.now() - t, c });
  }
  const t = tally(rows);
  const leak = rows.filter(r => {
    if (!r.c) return false;
    const h = units(r.hyp, 'zh').join(''),
      q = units(r.ref, 'zh').join(''),
      c = units(r.c, 'zh').join('');
    for (let i = 0; i + 6 <= h.length; i++) {
      const g = h.slice(i, i + 6);
      if (c.includes(g) && !q.includes(g)) return true;
    }
    return false;
  }).length;
  console.log(
    k.padEnd(13),
    JSON.stringify(t),
    'leaks',
    leak,
    'p50',
    Math.round(
      quant(
        rows.map(r => r.ms),
        0.5,
      ),
    ),
  );
}
await s.stop();
process.exit(0);
