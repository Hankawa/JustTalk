// The languages added in 0.2.1, with real human recordings: are they heard right, recognised as themselves, and translated?
import { agc, fleurs, load24, makeEngine, med, trim } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import { settled, Tongues } from '../../src/engine/asr.ts';
import { LANG, type Lang } from '../../src/shared/langs.ts';
import { edit, units } from '../../bench/score.mjs';
const N = +(process.argv[2] ?? 30),
  NEW: Lang[] = ['ru', 'id', 'th', 'vi'];
const e = makeEngine((process.argv[3] as 'cpu') ?? 'auto', 'newlangs') as any;
await e.start(['hear', 'translate']);
const en = new Map(fleurs('en').map(u => [u.id, u.raw]));
for (const l of NEW) {
  const us = fleurs(l)
    .filter((u, i, a) => u.dur > 3 && u.dur < 14 && a.findIndex(v => v.id === u.id) === i)
    .slice(0, N);
  let d = 0,
    n = 0,
    lid = 0,
    frag = 0;
  const ms: number[] = [],
    wrong: string[] = [];
  for (const u of us) {
    const x = down24to16(trim(agc(load24(u.file)))),
      t = performance.now(),
      h = await e.hear(x);
    ms.push(performance.now() - t);
    if (h.lang === l) lid++;
    else wrong.push(`${h.lang}:${h.text.slice(0, 24)}`);
    const own = settled(e.hear, new Tongues([l])),
      f = await own(x.slice(0, 16000 * 1.4));
    if (!f.text || f.lang === l) frag++;
    const r = units(u.raw, l);
    d += edit(r, units(h.text, l));
    n += r.length;
  }
  console.log(
    `${LANG[l].tts.padEnd(11)} errors ${((100 * d) / n).toFixed(1)}%  language ${lid}/${us.length}  first 1.4 s ${frag}/${us.length}  ${med(ms).toFixed(0)} ms ${wrong.slice(0, 2).join(' ; ')}`,
  );
  for (const u of us.slice(0, 2))
    console.log('    ', u.raw.slice(0, 70), '->', (await e.translate(u.raw, 'zh')).slice(0, 60));
  console.log(
    '     zh->',
    await e.translate('你昨天晚上怎么没来啊？大家都在等你，笑死我了。', l),
    '|',
    await e.translate('明天晚上有空吗？一起打游戏吧。', l),
  );
}
void en;
await e.stop();
process.exit(0);
