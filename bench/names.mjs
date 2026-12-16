// Names and terms: does telling the recogniser who is in the room help, and does it start hearing names nobody said?  node bench/names.mjs [model]
import fs from 'node:fs';
import path from 'node:path';
import { llama, qwen } from './casual.mjs';
import { LAB, quant } from './lib.mjs';
import { tally } from './score.mjs';
const id = process.argv[3] ?? 'q17-Q4_K_M';
const s = await llama(`asr2/${id}.gguf`, `asr2/${id.slice(0, 3)}-mm.gguf`);
const J = f =>
    fs
      .readFileSync(path.join(LAB, f), 'utf8')
      .trim()
      .split('\n')
      .map(x => JSON.parse(x)),
  wav = r => fs.readFileSync(path.join(LAB, 'conv/wav', r.id + '.wav'));
const NAMED = J('conv/names.jsonl'),
  PLAIN = J('conv/set.jsonl')
    .filter(r => /^(ramc|ramcfast|net)$/.test(r.set))
    .filter((_, i) => i % 2 === 0);
const NICK = [
  '沐沐',
  '阿正',
  '小茗',
  '老K',
  '糖糖',
  '夜雨',
  'はると',
  '지우',
  'Maya',
  '团子',
  '十七',
  '安安',
  '大鹏',
  '可乐',
  '阿哲',
  '星野',
  'Neko',
  '小鱼',
];
const uniq = a => [...new Set(a)];
const mixup = (a, n) => uniq([...a, ...NICK.slice(0, n)]).sort();
const V = {
  none: () => '',
  spaced: w => w.join(' '),
  listed: w => w.join('、'),
  sentence: w => `聊天里会提到：${w.join('、')}。`,
  lines: w => w.join('\n'),
};
for (const [k, f] of Object.entries(V)) {
  const a = [];
  let hit = 0,
    n = 0,
    fake = 0;
  for (const r of NAMED) {
    const w = mixup(r.room, 8),
      hyp = (await qwen(s.base, wav(r), { context: f(w) })).choices[0].message.content;
    a.push({ ref: r.text, hyp, lang: 'zh' });
    for (const x of r.names) {
      n++;
      hit += hyp.includes(x);
    }
    for (const x of w) if (hyp.includes(x) && !r.text.includes(x)) fake++;
  }
  const b = [];
  let ghost = 0;
  const gh = [];
  const t = [];
  for (const r of PLAIN) {
    const t0 = performance.now(),
      hyp = (await qwen(s.base, wav(r), { context: f(NICK) })).choices[0].message.content;
    t.push(performance.now() - t0);
    b.push({ ref: r.text, hyp, lang: 'zh' });
    for (const x of NICK)
      if (hyp.includes(x) && !r.text.includes(x)) {
        ghost++;
        gh.push(`${r.text.slice(0, 22)} -> ${hyp.slice(0, 22)}`);
      }
  }
  const A = tally(a),
    B = tally(b);
  console.log(
    k.padEnd(9),
    `names right ${hit}/${n} (${Math.round((100 * hit) / n)}%) wrong name ${fake}  err ${A.err}%  | nobody named: err ${B.err}% lost ${B.bad}% ghost names ${ghost}/${PLAIN.length}  p50 ${Math.round(quant(t, 0.5))} ms`,
    gh.slice(0, 3).join(' ; '),
  );
}
await s.stop();
process.exit(0);
