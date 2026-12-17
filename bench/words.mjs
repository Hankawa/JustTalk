// How many words may somebody give the recogniser? Real speech in which a rare name is spoken, with a list that holds it among 0, 20 or 60 others, and real
// speech without any of them.  node bench/words.mjs <cpu|vulkan> [clips]
import fs from 'node:fs';
import path from 'node:path';
import { llama, qwen } from './casual.mjs';
import { LAB, quant } from './lib.mjs';
import { tally } from './score.mjs';
const N = +(process.argv[3] ?? 80),
  s = await llama('asr2/q17-Q4_K_M.gguf', 'asr2/q17-mm.gguf', { port: 18096 }),
  J = f =>
    fs
      .readFileSync(path.join(LAB, f), 'utf8')
      .trim()
      .split('\n')
      .map(x => JSON.parse(x)),
  wav = r => fs.readFileSync(path.join(LAB, 'conv/wav', r.id + '.wav')),
  pick = l => l.filter((_, i) => i % Math.ceil(l.length / N) === 0),
  NAMED = pick(J('conv/names.jsonl')),
  PLAIN = pick(J('conv/set.jsonl').filter(r => /^(ramc|ramcfast|net)$/.test(r.set)));
// what somebody who plays, programs and studies might enter
const OTHER =
    '面捕 全身追踪 捏模 换装 着色器 骨骼 穿模 预制体 烘焙 掉帧 热更新 消融实验 基线 审稿 截稿 打野 蹲草 大招 回城 推塔 副本 开荒 团灭 拉怪 氪金 保底 歪了 抽卡 摆烂 绷不住 难绷 典中典 蚌埠住了 下头 上头 社恐 显存 量化 微调 推理 蒸馏 提示词 工作流 节点 采样器 Blender Unity Booth Quest Vive Discord GitHub Python Shader Avatar Prefab Commit Docker Steam 沐沐 阿哲'
      .split(' ')
      .slice(0, 60),
  frame = w =>
    w.length ? `这是一段朋友之间的语音聊天。里面可能会提到${w.join('、')}。没有人说话时不输出任何内容。` : '',
  uniq = a => [...new Set(a)],
  HOW = {
    'no list': () => [],
    'the words spoken': r => r.names ?? [],
    'among 20': r => uniq([...OTHER.slice(0, 10), ...(r.names ?? []), ...OTHER.slice(10, 20)]),
    'among 60': r => uniq([...OTHER.slice(0, 30), ...(r.names ?? []), ...OTHER.slice(30)]),
    '60 others': () => OTHER,
  };
for (const [name, f] of Object.entries(HOW)) {
  const a = [],
    b = [],
    t = [];
  let hit = 0,
    n = 0,
    ghost = 0;
  for (const r of NAMED) {
    const hyp = (await qwen(s.base, wav(r), { context: frame(f(r)) })).choices[0].message.content;
    a.push({ ref: r.text, hyp, lang: 'zh' });
    for (const x of r.names) {
      n++;
      hit += hyp.includes(x);
    }
  }
  for (const r of PLAIN) {
    const w = f(r),
      t0 = performance.now(),
      hyp = (await qwen(s.base, wav(r), { context: frame(w) })).choices[0].message.content;
    t.push(performance.now() - t0);
    b.push({ ref: r.text, hyp, lang: 'zh' });
    for (const x of w) if (hyp.includes(x) && !r.text.includes(x)) ghost++;
  }
  const A = tally(a),
    B = tally(b);
  console.log(
    `${name.padEnd(17)} words right ${hit}/${n} (${Math.round((100 * hit) / n)}%), error ${A.err}% | sentences without them: error ${B.err}%, words nobody said ${ghost}/${PLAIN.length} | p50 ${Math.round(quant(t, 0.5))} ms`,
  );
}
await s.stop();
process.exit(0);
