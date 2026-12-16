// Nicknames across languages, with synthetic speech (nobody's real recordings contain them): can the voice say them, the recogniser hear them, the translator keep them?
import { makeEngine, fleurs, load24, agc, trim } from './harness.ts';
import { down24to16 } from '../../src/engine/audio.ts';
import type { Lang } from '../../src/shared/langs.ts';
const e = makeEngine('auto', 'nicks') as any;
await e.start();
const NICK = ['はると', '지우', 'Maya', '夜雨', '团子', '老K', 'さくら', 'Neko_77', '민준', '阿哲', 'Lukas', '星野'];
const S: Record<string, (n: string) => string> = {
  zh: n => `${n}，你今天晚上来不来一起玩啊？`,
  ja: n => `ねえ${n}、今夜一緒に遊ばない？`,
  ko: n => `${n}, 오늘 밤에 같이 게임 할래?`,
  en: n => `Hey ${n}, are you coming to play with us tonight?`,
};
const voices = [] as string[];
for (const l of ['zh', 'ja'] as Lang[]) {
  const u = fleurs(l).filter(u => u.dur > 8 && u.dur < 15)[3];
  voices.push((await e.tts.extract(trim(agc(load24(u.file))), true)).spk);
}
for (const l of ['zh', 'ja', 'ko', 'en'] as Lang[])
  for (const [i, n] of NICK.entries()) {
    const x = down24to16(await e.tts.speakAll({ text: S[l](n), lang: l, spk: voices[i % 2] }));
    e.words = '';
    const a = await e.hear(x, { lang: l });
    e.words = NICK.join(' ');
    const b = await e.hear(x, { lang: l });
    console.log(
      `${l} ${n.padEnd(8)} plain [${a.text.slice(0, 40)}]  told [${b.text.slice(0, 40)}] ${b.text.includes(n) ? 'OK' : '--'}`,
    );
  }
for (const [s, to] of [
  ['はると、今夜一緒に遊ばない？', 'zh'],
  ['夜雨，你今天晚上来不来啊？', 'ja'],
  ['团子昨天又迟到了，笑死我了。', 'en'],
  ['团子昨天又迟到了，笑死我了。', 'ja'],
  ['さくらが来たら始めよう。', 'zh'],
  ['안녕 민준, 하늘이는 언제 와?', 'zh'],
  ['Hey Summer, did Rain call you?', 'zh'],
  ['老K说他明天来。', 'en'],
  ['星野，你那边几点了？', 'ko'],
  ['小鱼来了没有？', 'en'],
] as const)
  console.log(to, s, '->', await e.translate(s, to));
await e.stop();
process.exit(0);
