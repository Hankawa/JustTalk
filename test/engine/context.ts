// How much does conversational context help short, ambiguous lines — and how often does it contaminate self-contained ones?
import { makeEngine, fleurs } from './harness.ts';
import type { Lang } from '../../src/shared/langs.ts';
const e = makeEngine('auto', 'ctx');
await e.start(['translate']);
const mt = (e as any).mt;
const chr = (h: string, r: string) => {
  const n = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');
  h = n(h);
  r = n(r);
  let P = 0,
    R = 0;
  for (let k = 1; k <= 6; k++) {
    const g = (s: string) => {
        const m = new Map<string, number>();
        for (let i = 0; i + k <= s.length; i++) m.set(s.slice(i, i + k), (m.get(s.slice(i, i + k)) ?? 0) + 1);
        return m;
      },
      a = g(h),
      b = g(r);
    let o = 0;
    for (const [x, v] of a) o += Math.min(v, b.get(x) ?? 0);
    P += o / Math.max(1, h.length - k + 1);
    R += o / Math.max(1, r.length - k + 1);
  }
  P /= 6;
  R /= 6;
  return P + R ? (500 * P * R) / (4 * P + R) : 0;
};
const by: any = {};
for (const l of ['zh', 'ja', 'ko', 'en'] as Lang[]) for (const u of fleurs(l)) (by[u.id] ??= {})[l] = u.raw;
const par = Object.values(by)
  .filter((x: any) => Object.keys(x).length === 4)
  .slice(0, 14) as any[];
const L = ['zh', 'ja', 'ko', 'en'] as Lang[];
const amb: [string, string, Lang, RegExp][] = [
  ['A：服务器修好了吗？\nB：还没。', 'It went down again last night.', 'zh', /宕|挂|崩|停|故障/],
  ['A：週末の試合どうだった？', '負けちゃった。', 'en', /lost/i],
  ['A：想喝点什么？', '我要大的。', 'en', /large|big/i],
  [
    'A: How was the movie?',
    '별로였어.',
    'en',
    /not (that |very |so |really )?(good|great)|wasn.t|meh|so-so|nothing special/i,
  ],
  ['A：你妹妹回国了吗？', '她下周才到。', 'en', /she|she.ll/i],
  ['A: Is Tom coming to the party?', "He's under the weather.", 'zh', /舒服|病|身体/],
  ['A：駅まで迎えに来てくれる？', 'もちろん、何時？', 'zh', /几点|什么时候/],
  ['A: The bank is closed.', 'Which one, the one by the river?', 'zh', /银行|哪/],
];
for (const [name, mk] of [
  ['no context', () => undefined],
  [
    'named turns (before)',
    (c: any[]) => c.map((t, i) => ({ who: ['小林', 'はると', '지우', 'Maya'][i % 4], text: t })),
  ],
  ['neutral labels', (c: any[]) => c.map((t, i) => ({ who: 'AB'[i % 2], text: t }))],
] as [string, (c: any[]) => any][]) {
  const sc: number[] = [];
  let leak = 0,
    n = 0;
  for (const [i, p] of par.entries())
    for (const s of L)
      for (const t of L)
        if (s !== t) {
          const ctx = [1, 2, 3].map(k => par[(i + k * 3) % par.length][L[(L.indexOf(s) + k) % 4]]);
          mt.cache.clear();
          const o: string = await mt.translate(p[s], t, { context: mk(ctx) }).catch(() => '');
          sc.push(chr(o, p[t]));
          n++;
          if (
            /小林|はると|지우|Maya|^[AB][：:]/.test(o) ||
            ctx.some(
              (c: string) =>
                [...Array(Math.max(0, o.length - 10)).keys()].some(k => c.includes(o.slice(k, k + 10))) &&
                !ctx.includes(p[t]),
            )
          )
            leak++;
        }
  let hit = 0;
  for (const [c, x, t, re] of amb) {
    mt.cache.clear();
    const o: string = await mt
      .translate(x, t, {
        context: name === 'no context' ? undefined : c.split('\n').map(l => ({ who: l[0], text: l.slice(2).trim() })),
      })
      .catch(() => '');
    if (re.test(o)) hit++;
    else console.log('    miss:', x, '=>', o);
  }
  console.log(
    name.padEnd(22),
    'self-contained chrF',
    (sc.reduce((a, b) => a + b, 0) / sc.length).toFixed(1),
    '| contaminated',
    `${leak}/${n}`,
    '| ambiguous short lines right',
    `${hit}/${amb.length}`,
  );
}
await e.stop();
process.exit(0);
