// Fast, colloquial sentences through the live path. The speech is synthetic (nobody recorded these lines), with the voices of real dialogue speakers, sped up 20 % and with room noise. The same files are used for every version.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LAB, load24, makeEngine } from './harness.ts';
import { units, edit } from '../../bench/score.mjs';
const S = [
  '受女朋友蛊惑，对AI很差的那个风评，我觉得我也很难绷。',
  '这把真的绷不住了，对面那个打野纯纯在梦游。',
  '他那个人就是典型的嘴硬心软，你别跟他一般见识。',
  '我昨天摆烂了一整天，啥也没干，光刷短视频了。',
  '你这也太卷了吧，大半夜的还在改代码。',
  '笑死，他居然把文件全删了还说不是他干的。',
  '我寻思着要不咱们周末去搓一顿火锅呗。',
  '那个更新给我整无语了，一进游戏就闪退。',
  '你先别急，等我把这个bug修完再说行不行。',
  '我真的会谢，排了俩小时队结果告诉我卖完了。',
  '他这波操作属实有点下头。',
  '我跟你讲这事儿吧，说来话长，反正最后就黄了。',
  '哎不是，你怎么老是关键时候掉链子啊。',
  '这歌上头啊，我已经单曲循环一下午了。',
  '老板又给我画大饼，说什么年底肯定涨薪。',
  '我社恐犯了，到那儿一句话都没敢说。',
];
const D = path.join(LAB, 'conv/slang'),
  ctx = process.argv.includes('names');
const e = makeEngine('auto', 'slang') as any;
if (!fs.existsSync(D)) {
  fs.mkdirSync(D, { recursive: true });
  await e.start();
  const { wav16 } = await import('../../src/engine/audio.ts');
  const V = ['ramc-003', 'ramc-010', 'ramcfast-004', 'ramcfast-021'].map(v =>
    load24(path.join(LAB, 'conv/wav', v + '.wav')),
  );
  for (const [i, t] of S.entries())
    for (const k of [i % 4, (i + 1) % 4]) {
      const x = await e.tts.speakAll({ text: t, lang: 'zh', spk: (await e.tts.extract(V[k], true)).spk, seed: 11 + i });
      const f = path.join(D, `${String(i).padStart(2, '0')}-${k}`);
      fs.writeFileSync(f + '.tmp.wav', wav16(x, 24000));
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        f + '.tmp.wav',
        '-af',
        'atempo=1.2,highpass=f=90',
        '-ar',
        '24000',
        f + '.wav',
      ]);
      fs.rmSync(f + '.tmp.wav');
    }
} else await e.start(['hear']);
let busy = 0;
for (const k of ['hear', 'fast', 'accurate'])
  if (typeof e[k] === 'function') {
    const f = e[k].bind(e);
    e[k] = async (...a: any[]) => {
      busy++;
      try {
        return await f(...a);
      } finally {
        busy--;
      }
    };
  }
const tick = () => new Promise(r => setImmediate(r));
if (ctx)
  await e.setLore?.({
    people: [],
    words: [
      { w: '风评', aka: [] },
      { w: '难绷', aka: [] },
      { w: '蛊惑', aka: [] },
    ],
    about: '',
    langs: ['zh'],
  });
let d = 0,
  n = 0,
  bad = 0;
for (const f of fs.readdirSync(D).sort()) {
  const t = S[+f.slice(0, 2)],
    x = load24(path.join(D, f)),
    all = new Float32Array(x.length + 24000 * 2.2).map(() => (Math.random() - 0.5) * 0.006);
  for (let i = 0; i < x.length; i++) all[i + 12000] += x[i];
  const out: string[] = [],
    on = (p: any) => out.push(p.text);
  e.on('piece', on);
  e.openStream(f, { expressive: false, langs: ['zh'] });
  for (let i = 0; i < all.length; i += 480) {
    e.pushAudio(f, all.slice(i, i + 480));
    do await tick();
    while (busy);
  }
  await e.flushStream(f);
  for (let i = 0; i < 10; i++) await tick();
  e.closeStream(f);
  e.off('piece', on);
  const a = units(t, 'zh'),
    c = edit(a, units(out.join(''), 'zh'));
  d += c;
  n += a.length;
  bad += +(c / a.length > 0.2);
  if (process.argv.includes('show'))
    console.log(((100 * c) / a.length).toFixed(0).padStart(3) + '%', t, '->', out.join(' | '));
}
console.log(`slang: error ${((100 * d) / n).toFixed(1)}%  sentences badly wrong ${bad}/${fs.readdirSync(D).length}`);
await e.stop();
process.exit(0);
