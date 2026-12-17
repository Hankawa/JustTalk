// When there is hardly any speech, does the recogniser read its hints aloud? Coughs, laughter, room noise, breaths and clipped starts, with a real group's names and background set.
import fs from 'node:fs';
import { makeEngine, load24, LAB } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import type { Lang } from '../../src/shared/langs.ts';
const e = makeEngine((process.argv[2] as any) ?? 'auto', 'echo') as any;
await e.start(['hear', 'translate']);
const P = [
  ['小林', 'zh'],
  ['はると', 'ja'],
  ['지우', 'ko'],
  ['Maya', 'en'],
  ['团子', 'zh'],
  ['阿哲', 'zh'],
].map(([name, lang]) => ({ name, lang: lang as Lang, aka: [] }));
const about = '我们常一起玩 VRChat，也聊 Unity 游戏开发。阿明负责建模，老李写代码。';
const X: { x: Float32Array; l: Lang; k: string }[] = [];
for (const d of ['mdzh', 'mdja'])
  for (const f of fs.readdirSync(`${LAB}/data/conv/${d}`).filter(f => /^A.*txt$/.test(f))) {
    const wav = load24(`${LAB}/data/conv/${d}/${f.replace('txt', 'wav')}`);
    for (const s of fs.readFileSync(`${LAB}/data/conv/${d}/${f}`, 'utf8').split('\n')) {
      const m = s.match(/^﻿?\[([\d.]+),([\d.]+)\]\s+\S+\s+\S+\s+(\[(?:SONANT|ENS|SYSTEM|LAUGHTER|MUSIC)\])?/);
      if (!m) continue;
      const a = +m[1],
        b = +m[2],
        l = d === 'mdzh' ? 'zh' : ('ja' as Lang);
      if (m[3] && b - a < 6) X.push({ x: down24to16(wav.slice((a * 24000) | 0, (b * 24000) | 0)), l, k: 'noise' });
      else if (!m[3]) {
        X.push({
          x: down24to16(wav.slice(Math.max(0, ((a - 0.75) * 24000) | 0), ((a + 0.15) * 24000) | 0)),
          l,
          k: 'clipped start',
        });
        X.push({ x: down24to16(wav.slice(((b - 0.1) * 24000) | 0, ((b + 0.8) * 24000) | 0)), l, k: 'after the end' });
      }
    }
  }
for (let i = 0; i < 60; i++)
  X.push({
    x: new Float32Array(16000 * (0.6 + i / 30)).map(() => (Math.random() - 0.5) * (0.0004 * 1.12 ** i)),
    l: 'zh',
    k: 'hiss',
  });
const Y = X.filter((_, i) => i % 5 === 0);
// what people write for people, and a full list of own words
const rules = '这个频道：一起练习日语和打游戏，不用主动说话，安静挂机也可以。大家互相尊重，不要刷屏，说错没关系。',
  OWN =
    '面捕 全身追踪 捏模 换装 着色器 骨骼 穿模 预制体 烘焙 掉帧 热更新 消融实验 基线 审稿 截稿 打野 蹲草 大招 回城 推塔'.split(
      ' ',
    );
for (const [tag, ab, own] of [
  ['names only', '', []],
  ['names and background', about, []],
  ['a channel with rules and 20 own words', rules, OWN],
] as [string, string, string[]][]) {
  await e.setLore({
    people: P,
    words: [...own.map(w => ({ w, aka: [] })), { w: '开黑', aka: ['一起打游戏'] }],
    about: ab,
    langs: ['zh', 'ja', 'ko', 'en'],
  });
  const n: Record<string, number> = {},
    bad: Record<string, number> = {};
  const ex: string[] = [];
  for (const { x, l, k } of Y) {
    e.streams.set('t', { who: { list: () => [l] } });
    const h = await e.hear(x);
    e.streams.delete('t');
    n[k] = (n[k] ?? 0) + 1;
    const hits = [
      ...P.map(p => p.name),
      'VRChat',
      'Unity',
      '建模',
      '开黑',
      '一起打游戏',
      '哈鲁托',
      '智宇',
      '挂机',
      '刷屏',
      '练习日语',
      ...own,
    ].filter(w => h.text.includes(w)).length;
    if (hits) {
      bad[k] = (bad[k] ?? 0) + 1;
      ex.push(`${h.text.slice(0, 40)} (${h.conf.toFixed(2)}, ${(x.length / 16000).toFixed(1)}s)`);
    }
  }
  console.log(
    tag,
    Object.keys(n)
      .map(k => `${k}: ${bad[k] ?? 0}/${n[k]}`)
      .join('  '),
    '\n  ',
    ex.slice(0, 10).join('\n   '),
  );
}
await e.stop();
process.exit(0);
