// Could names and background do harm? A long contact list, a long background and a word list, on speech and text that have nothing to do with them.
import fs from 'node:fs';
import { makeEngine, fleurs, LAB } from './harness.ts';
import { readWav } from '../../src/engine/audio.ts';
import { tally } from '../../bench/score.mjs';
import type { Lang } from '../../src/shared/langs.ts';
const e = makeEngine('auto', 'harm') as any;
await e.start(['hear', 'translate']);
const J = (f: string) =>
  fs
    .readFileSync(`${LAB}/conv/${f}`, 'utf8')
    .trim()
    .split('\n')
    .map(x => JSON.parse(x));
const wav = (id: string) => readWav(fs.readFileSync(`${LAB}/conv/wav/${id}.wav`)).f32;
const NAMES =
  'はると 지우 Maya 夜雨 团子 老K さくら Neko_77 민준 阿哲 Lukas 星野 可乐 天天 夏天 小鱼 糖糖 十七 安安 大鹏 沐沐 阿正 小茗 ゆうき 하늘이 Rain Oliver しょうた けんじ 서연 张伟 王小明 雪儿 军军 明天 星星 年年 多多 Ace Leo Mika 豆豆 月月 晨晨 乐乐 果果 Sophie 阿杰 老王 大刘'
    .split(' ')
    .map((name, i) => ({
      name,
      lang: (/[ぁ-ん]/.test(name) ? 'ja' : /[가-힣]/.test(name) ? 'ko' : /[A-Z]/.test(name) ? 'en' : 'zh') as Lang,
      aka: i % 7 ? [] : [name + '酱'],
    }));
const BIG = {
  people: NAMES,
  words: [
    '开黑 一起打游戏',
    '穿模 模型互相穿插',
    '鸽 放鸽子',
    '难绷 忍不住想笑',
    '捏脸 制作虚拟形象',
    '面捕 面部追踪',
    '预制体 Prefab',
    '烘焙 预先计算光照',
  ].map(x => {
    const [w, ...aka] = x.split(' ');
    return { w, aka };
  }),
  about:
    '我们认识很多年了，常一起玩 VRChat，也有几个人在用 Unity 做游戏。平时说话很随意，喜欢互相开玩笑，聊虚拟形象、世界、面捕设备、建模和上班的事。大家分别住在中国、日本、韩国和德国，所以经常要对时差。',
  langs: ['zh', 'ja', 'ko', 'en'] as Lang[],
};
const SP = J('set.jsonl')
  .filter(r => /^(ramc|ramcfast|net|jatalk)$/.test(r.set))
  .filter((_: any, i: number) => i % 2 === 0);
const zh = fleurs('zh'),
  en = new Map(fleurs('en').map(u => [u.id, u.raw])),
  pairs = zh.filter((u, i) => en.has(u.id) && zh.findIndex(v => v.id === u.id) === i).slice(0, 80);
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
for (const [tag, x] of [
  ['nothing known', { people: [], words: [], about: '', langs: ['zh'] }],
  ['50 people, 8 words, long background', BIG],
] as const) {
  await e.setLore(x);
  const by: Record<string, any[]> = {};
  let ghost = 0;
  const gh: string[] = [];
  for (const r of SP) {
    e.streams.set('t', { who: { list: () => [r.lang] } });
    const h = e.lore.unify((await e.hear(wav(r.id))).text, r.lang);
    e.streams.delete('t');
    (by[r.set] ??= []).push({ ref: r.text, hyp: h, lang: r.lang });
    for (const n of NAMES)
      if (h.includes(n.name) && !r.text.includes(n.name)) {
        ghost++;
        gh.push(`${n.name}: ${r.text.slice(0, 24)} => ${h.slice(0, 24)}`);
      }
  }
  let c = 0;
  const odd: string[] = [];
  for (const u of pairs) {
    const t = await e.translate(u.raw, 'en');
    c += chrf(t, en.get(u.id)!);
    for (const n of NAMES)
      if (!/[A-Z]/.test(n.name) && t.includes(n.name) && !u.raw.includes(n.name))
        odd.push(n.name + ': ' + t.slice(0, 50));
  }
  console.log(
    `\n${tag}\n  ` +
      Object.entries(by)
        .map(([k, v]) => {
          const t = tally(v);
          return `${k} ${t.err}% (lost ${t.bad}%)`;
        })
        .join('  '),
    `\n  names nobody said: ${ghost}/${SP.length} ${gh.slice(0, 6).join(' ; ')}\n  translation of unrelated text chrF ${(c / pairs.length).toFixed(1)}, names that slipped in: ${odd.length} ${odd.slice(0, 3).join(' ; ')}`,
  );
}
await e.stop();
process.exit(0);
