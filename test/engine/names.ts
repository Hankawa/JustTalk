// Nicknames across four languages through the product's own path: hear -> translate -> say. Synthetic speech, because nobody's recordings contain these names.
import { makeEngine, fleurs, load24, agc, trim } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import { voiceIn } from '../../src/shared/names.ts';
import type { Lang } from '../../src/shared/langs.ts';
const on = process.argv[2] !== 'off',
  show = process.argv.includes('show');
const e = makeEngine('auto', 'names') as any;
await e.start();
const L: Lang[] = ['zh', 'ja', 'ko', 'en'];
const PEOPLE = [
  ['はると', 'ja'],
  ['さくら', 'ja'],
  ['ゆうき', 'ja'],
  ['지우', 'ko'],
  ['민준', 'ko'],
  ['하늘이', 'ko'],
  ['Maya', 'en'],
  ['Lukas', 'de'],
  ['Rain', 'en'],
  ['夜雨', 'zh'],
  ['团子', 'zh'],
  ['小鱼', 'zh'],
  ['老K', 'zh'],
  ['阿哲', 'zh'],
  ['可乐', 'zh'],
].map(([name, lang]) => ({ name, lang: lang as Lang, aka: [] as string[] }));
const S: Record<string, ((n: string) => string)[]> = {
  zh: [n => `${n}，你今天晚上来不来一起玩啊？`, n => `我刚才跟${n}说了，他说等一下就来。`],
  ja: [n => `${n}、今夜一緒に遊ばない？`, n => `さっき${n}に言ったら、すぐ来るって。`],
  ko: [n => `${n}, 오늘 밤에 같이 게임 할래?`, n => `아까 ${n}한테 말했는데 금방 온대.`],
  en: [
    n => `Hey ${n}, are you coming to play with us tonight?`,
    n => `I just talked to ${n}, and they said they will be here soon.`,
  ],
};
if (on) await e.setLore({ people: PEOPLE, words: [], about: '', langs: L });
const voices = [] as string[];
for (const l of ['zh', 'ja'] as Lang[]) {
  const u = fleurs(l).filter(u => u.dur > 8 && u.dur < 15)[3];
  voices.push((await e.tts.extract(trim(agc(load24(u.file))), true)).spk);
}
let heard = 0,
  kept = 0,
  said = 0,
  n = 0,
  m = 0;
const miss: string[] = [];
const { Lore, askName } = await import('../../src/engine/lore.ts');
const ref = new Lore((a, b, c) => askName((t: string, l: Lang) => e.mt.translate(t, l), a, b, c));
await ref.set({ people: PEOPLE, words: [], about: '', langs: L });
const R = ref as any;
for (const l of L)
  for (const [i, p] of PEOPLE.entries())
    for (const [k, f] of S[l].entries()) {
      const P = R.people.find((x: any) => x.name === p.name),
        x = down24to16(
          await e.tts.speakAll({
            text: f(P.voices[l] ?? voiceIn(p.name, p.lang, l) ?? p.name),
            lang: l,
            spk: voices[(i + k) % 2],
          }),
        );
      e.streams.set('t', { who: { list: () => [l] } });
      const h = await e.hear(x, { lang: l });
      e.streams.delete('t');
      const t = e.lore.unify(h.text, l);
      n++;
      const ok = t.includes(p.name);
      if (ok) heard++;
      if (show) console.log(l, p.name, '|', f(P.voices[l] ?? p.name), '->', t);
      for (const to of L)
        if (to !== l) {
          m++;
          const clean = f(p.name),
            o = await e.translate(clean, to),
            good = o.includes(p.name) || (!on && [P.forms[to], P.voices[to]].some((q: string) => q && o.includes(q)));
          if (good) kept++;
          else miss.push(`${clean} -> ${to} ${o}`);
          if (good && e.lore.say(o, to).includes(P.voices[to] ?? '\u0001')) said++;
        }
    }
console.log(
  `${on ? 'told who is here' : 'not told'}: heard ${heard}/${n}  translation names the right person ${kept}/${m}  voice gets a sayable name ${said}/${m}`,
);
console.log(miss.slice(0, 25).join('\n'));
// everyday sentences that contain the same characters as a nickname, or none at all
for (const [s, to] of [
  ['帮我买瓶可乐。', 'en'],
  ['鱼缸里有三条小鱼。', 'en'],
  ['昨天夜雨下得好大。', 'en'],
  ['저 아저씨 누구야?', 'zh'],
  ['It might rain tomorrow.', 'zh'],
  ['さくらが咲いたね。', 'zh'],
  ['我们晚上吃团子吧。', 'ja'],
  ['我今天加班，累死了。', 'en'],
] as const)
  console.log(
    s,
    '->',
    await e.translate(
      e.lore.unify(s, s.match(/[가-힣]/) ? 'ko' : s.match(/[ぁ-ん]/) ? 'ja' : s.match(/[a-z]/) ? 'en' : 'zh'),
      to,
    ),
  );
if (show) console.log(R.people.map((p: any) => p.name + ' ' + JSON.stringify(p.forms)).join('\n'));
await e.stop();
process.exit(0);
