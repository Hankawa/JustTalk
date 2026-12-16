// Where do ZONOS3 errors come from, and which sampling settings fix them?
import { audioServer, transcribe, fleurs, units, editDistance, M, LAB, wavPcm16, mean } from './lib.mjs';
import { speak, TTS } from './tts.mjs';
import fs from 'node:fs';
import path from 'node:path';
const SETS = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
const srv = await audioServer({ backend: 'cuda', models: [{ id: 'z', mode: 'streaming', ...TTS['zonos3-emb'].cfg }] });
const asr = await audioServer({
  backend: 'cuda',
  port: 18085,
  models: [
    {
      id: 'asr',
      task: 'asr',
      mode: 'offline',
      family: 'cohere_asr2',
      path: M('asr/cohere-transcribe-2.0-nano-q8_0.gguf'),
    },
  ],
});
const npys = fs
  .readdirSync(path.join(LAB, 'out/tts'))
  .filter(f => f.endsWith('.npy'))
  .map(f => path.join(LAB, 'out/tts', f).replaceAll('\\', '/'));
const conv = {
  zh: ['昨天我去看了那个电影，真的很好看。', '你晚上有空吗？我们一起吃饭吧。', '哈哈，你这个人太有意思了！'],
  ja: [
    '昨日その映画を見に行ったけど、本当に面白かったよ。',
    '今晩空いてる？一緒にご飯を食べよう。',
    'はは、君って本当に面白い人だね！',
  ],
  ko: [
    '어제 그 영화 보러 갔는데 정말 재미있었어.',
    '오늘 저녁에 시간 있어? 같이 밥 먹자.',
    '하하, 너 진짜 재미있는 사람이다!',
  ],
  en: [
    'I went to see that movie yesterday, it was really good.',
    'Are you free tonight? Let us have dinner together.',
    'Haha, you are such a funny person!',
  ],
};
const variants = {
  default: {},
  'temp0.5': { temperature: '0.5' },
  'temp0.3': { temperature: '0.3' },
  cfg1_5: { guidance_scale: '1.5' },
  'rep1.5': { repetition_penalty: '1.5' },
  't.5,rep1.5': { temperature: '0.5', repetition_penalty: '1.5' },
};
for (const [vn, o] of Object.entries(variants)) {
  const line = [];
  for (const l in SETS)
    for (const [kind, texts] of [
      [
        'read',
        fleurs(SETS[l], 400)
          .filter(u => u.dur > 4 && u.dur < 9 && !/[0-9()]/.test(u.raw))
          .slice(0, 3)
          .map(u => u.raw),
      ],
      ['chat', conv[l]],
    ]) {
      let e = 0,
        t = 0;
      for (const x of texts)
        for (const n of npys.slice(0, 5)) {
          const g = await speak(srv, 'z', { input: x, language: l, options: { speaker_embedding_file: n, ...o } }, 11);
          const i16 = new Int16Array(g.pcm.buffer.slice(g.pcm.byteOffset, g.pcm.byteOffset + (g.pcm.length & ~1)));
          const h = (
            await transcribe(
              asr,
              'asr',
              wavPcm16(
                Float32Array.from(i16, v => v / 32768),
                44100,
              ),
              { language: l },
            )
          ).text;
          const a = units(x, l),
            b = units(h, l),
            d = editDistance(a, b);
          e += d;
          t += a.length;
          if (vn === 'default' && d / a.length > 0.15)
            console.log(
              `  [${l} ${kind}] ${(i16.length / 44100).toFixed(1)}s\n     want ${x.slice(0, 80)}\n     got  ${h.slice(0, 90)}`,
            );
        }
      line.push(`${l}/${kind} ${((100 * e) / t).toFixed(1)}`);
    }
  console.log(vn.padEnd(12), line.join(' | '));
}
await srv.stop();
await asr.stop();
process.exit();
