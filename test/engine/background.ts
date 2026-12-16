// What a written background does to translation: ambiguous lines with the right background, the same lines with a WRONG one, and everyday lines that need none.
import { makeEngine, fleurs } from './harness.ts';
import { LANG, type Lang } from '../../src/shared/langs.ts';
import { cleanOutput } from '../../src/engine/mt.ts';
const e = makeEngine('auto', 'bg') as any;
await e.start(['translate']);
const ask = async (p: string, s: string) => cleanOutput(await e.mt.once(p, 200), s);
const BG: Record<string, string> = {
  vrchat: '我们是一群经常一起玩 VRChat 的朋友，聊虚拟形象、世界、房间和面捕设备。',
  unity: '我们几个人在用 Unity 开发一款游戏，平时讨论场景、脚本、美术和性能优化。',
  moba: '我们是一起打王者荣耀和英雄联盟的队友，边打边聊。',
  paper: '我们是同一个实验室的研究生，在讨论机器学习论文的实验和投稿。',
};
const Q: [string, string, RegExp][] = [
  ['vrchat', '你这个模型是自己捏的吗？', /avatar/i],
  ['vrchat', '这个世界人太多了，我们换一个吧。', /world|instance/i],
  ['vrchat', '我把你拉进我的房间。', /invit|room|instance|pull you/i],
  ['vrchat', '我的面捕又坏了。', /fac(e|ial).{0,12}(track|captur)/i],
  ['vrchat', '这件衣服我改了一下骨骼。', /bone|rig|skelet/i],
  ['unity', '把脚本挂到这个物体上。', /attach|add/i],
  ['unity', '这个预制体你别动。', /prefab/i],
  ['unity', '角色走到墙边就穿模了。', /clip|penetrat/i],
  ['unity', '光照还没烘焙呢。', /bak(e|ed|ing)/i],
  ['unity', '记得给它加个刚体。', /rigid ?body/i],
  ['unity', '这里掉帧很厉害。', /frame/i],
  ['moba', '奶我一口，快！', /heal/i],
  ['moba', '对面在偷家！', /base|backdoor|nexus/i],
  ['moba', '你别再送了。', /feed|dying|die/i],
  ['moba', '我去草里蹲他。', /bush|brush|grass|ambush|gank/i],
  ['moba', '大招还没好。', /ult|skill/i],
  ['moba', '这把我打野。', /jungl/i],
  ['paper', '消融还没跑完。', /ablation/i],
  ['paper', '二审又要补实验。', /review/i],
  ['paper', '这个模型过拟合了。', /overfit/i],
  ['paper', '我们这篇被拒了。', /reject/i],
  ['paper', '学习率是不是调太大了？', /learning rate/i],
];
const plain = (s: string, to: Lang) =>
  `将以下文本翻译为${LANG[to].zh}，注意只需要输出翻译后的结果，不要额外解释：\n\n${s}`;
const F: Record<string, (b: string, s: string, to: Lang) => string> = {
  none: (_b, s, to) => plain(s, to),
  template: (b, s, to) =>
    `【背景信息】\n${b}\n\n请结合背景信息将以下文本翻译为${LANG[to].zh}，注意只需要输出翻译后的结果，不要额外解释。\n\n【待翻译文本】\n${s}`,
  inline: (b, s, to) =>
    `以下文本出自一段语音聊天（${b}）。请翻译为${LANG[to].zh}，注意只需要输出翻译后的结果，不要额外解释：\n\n${s}`,
};
const grams = (s: string) => {
  const m = new Map<string, number>(),
    t = s.toLowerCase().replace(/\s+/g, ' ');
  for (let n = 1; n <= 6; n++)
    for (let i = 0; i + n <= t.length; i++) m.set(t.slice(i, i + n), (m.get(t.slice(i, i + n)) ?? 0) + 1);
  return m;
};
const chrf = (h: string, r: string) => {
  const a = grams(h),
    b = grams(r);
  let p = 0,
    q = 0;
  for (let n = 1; n <= 6; n++) {
    let m = 0,
      x = 0,
      y = 0;
    for (const [k, v] of a)
      if (k.length === n) {
        x += v;
        m += Math.min(v, b.get(k) ?? 0);
      }
    for (const [k, v] of b) if (k.length === n) y += v;
    p += m / Math.max(1, x) / 6;
    q += m / Math.max(1, y) / 6;
  }
  return (100 * 5 * p * q) / Math.max(1e-9, 4 * p + q);
};
const zh = fleurs('zh'),
  en = new Map(fleurs('en').map(u => [u.id, u.raw])),
  pairs = zh.filter((u, i) => en.has(u.id) && zh.findIndex(v => v.id === u.id) === i).slice(0, 60);
const keys = Object.keys(BG);
const daily = [
  '你吃饭了吗？',
  '我明天要早起，先睡了。',
  '哈哈哈笑死我了。',
  '你那边几点了？',
  '外面下雨了，记得带伞。',
  '我妈给我打电话了，等一下。',
  '这个太贵了吧。',
  '周末有空吗？',
  '我有点感冒了。',
  '他昨天又放我鸽子了。',
];
for (const [k, f] of Object.entries(F)) {
  let ok = 0,
    wrong = 0;
  const miss: string[] = [];
  for (const [b, s, re] of Q) {
    const r = await ask(f(BG[b], s, 'en'), s);
    if (re.test(r)) ok++;
    else miss.push(`${s}=>${r}`);
    if (k !== 'none') {
      const w = await ask(f(BG[keys[(keys.indexOf(b) + 1) % 4]], s, 'en'), s);
      if (re.test(w)) wrong++;
    }
  }
  let c = 0;
  for (const [i, u] of pairs.entries()) c += chrf(await ask(f(BG[keys[i % 4]], u.raw, 'en'), u.raw), en.get(u.id)!);
  const d: string[] = [];
  for (const [i, s] of daily.entries()) d.push(await ask(f(BG[keys[i % 4]], s, 'en'), s));
  console.log(
    `\n${k}: right background ${ok}/${Q.length}  wrong background ${wrong}/${Q.length}  unrelated long sentences chrF ${(c / pairs.length).toFixed(1)}\n  missed: ${miss.join(' | ')}\n  daily: ${d.join(' | ')}`,
  );
}
await e.stop();
process.exit(0);
