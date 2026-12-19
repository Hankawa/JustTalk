// Cantonese as people speak it, not as FLEURS writes it (docs/research/27: its texts are written Chinese). Casual Chinese lines translated into
// colloquial Cantonese by our translator, spoken by the second voice model, heard back by the recogniser: does the voice speak Cantonese, and
// say what it was given? docs/research/28-voice-drift.md
//   node --experimental-strip-types test/engine/cantonese.ts
import { makeEngine } from './harness.ts';
import { down24to16, wav16 } from '../../src/engine/audio.ts';
import { hearPrompt } from '../../src/engine/asr.ts';
import { request } from '../../src/engine/http.ts';
import { LANG } from '../../src/shared/langs.ts';

const CHAT = [
  '你好啊，听得到吗？',
  '等一下，我去拿个水。',
  '哈哈哈，笑死我了。',
  '你昨天晚上怎么没来啊？',
  '明天晚上有空吗？一起打游戏吧。',
  '这个地图我还没去过。',
  '好的好的，没问题。',
  '你那边现在几点？',
  '我刚下班，有点累。',
  '你吃饭了吗？',
  '我听不太清楚，你再说一遍？',
  '不好意思，我网络有点卡。',
  '周末你打算干嘛？',
  '真的假的？',
  '我觉得没有必要。',
  '我们下次再聊吧，晚安！',
  '他已经在路上了，大概十分钟到。',
  '你的头像是你自己画的吗？',
  '今天天气太热了。',
  '谢谢你今天陪我聊天。',
];
(LANG as any).yue = { code: 'yue', native: '粵語', zh: '粤语', tts: 'Cantonese', cjk: true, verbFinal: false };
const e = makeEngine('auto', 'cantonese') as any;
await e.start(['hear', 'translate', 'speak']);
await e.setWorld(true);
for (let i = 0; i < 120 && e.extra?.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
const marker = JSON.parse(
  await (await request(e.ear.base + '/props', { headers: { authorization: 'Bearer ' + e.ear.token } })).text(),
).media_marker;
async function hear(pcm16: Float32Array, name?: string) {
  const r = await request(e.ear.base + '/completion', {
    headers: { authorization: 'Bearer ' + e.ear.token },
    timeoutMs: 60000,
    body: JSON.stringify({
      prompt: {
        prompt_string: hearPrompt(marker, '', {}) + (name ? `language ${name}<asr_text>` : ''),
        multimodal_data: [wav16(pcm16, 16000).toString('base64')],
      },
      temperature: 0,
      n_predict: Math.ceil(24 + (pcm16.length / 16000) * 14),
      cache_prompt: true,
      special: true,
    }),
  });
  const c = String(JSON.parse(await r.text()).content ?? ''),
    m = c.match(/^\s*language\s+([^<]*)<asr_text>([\s\S]*)$/);
  return { lang: name ?? m?.[1].trim() ?? '?', text: (m ? m[2] : c).replace(/<\|[^|]*\|>/g, '').trim() };
}
const ref: string = await e.worldTts.reference(undefined);
async function say(text: string, language: string) {
  const r = await request(e.extra.base + '/v1/audio/speech', {
    timeoutMs: 60000,
    body: JSON.stringify({
      model: 'world',
      input: text,
      language,
      voice_ref: { type: 'base64', data: ref },
      response_format: 'pcm',
      stream_format: 'audio',
      seed: 7,
      options: { retry_badcase: 'false', num_inference_steps: '4', guidance_scale: '3' },
    }),
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 300));
  const parts: Buffer[] = [];
  for await (const c of r.body) parts.push(c as Buffer);
  const b = Buffer.concat(parts),
    i16 = new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
  return Float32Array.from(
    i16.filter((_, i) => i % 2 === 0),
    x => x / 32768,
  );
}
const chars = (s: string) => s.normalize('NFKC').match(/[\p{L}\p{N}]/gu) ?? [];
const edit = (a: string[], b: string[]) => {
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++)
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[b.length];
};
let n = 0;
for (const variant of ['yue', 'zh']) {
  let d = 0,
    t = 0,
    asCant = 0;
  for (const z of CHAT) {
    const y = await e.translate(z, 'yue'),
      pcm = await say(y, variant),
      free = await hear(down24to16(pcm)),
      forced = await hear(down24to16(pcm), 'Cantonese');
    if (free.lang === 'Cantonese') asCant++;
    const r = chars(y);
    d += edit(r, chars(forced.text));
    t += r.length;
    if (variant === 'yue' && n++ < 8) console.log('  ', z, '→', y, '| heard:', free.lang, forced.text);
  }
  console.log(
    `language=${variant}: heard as Cantonese ${asCant}/${CHAT.length}, read-back error ${((100 * d) / t).toFixed(1)}% (characters, traditional/simplified differences count)`,
  );
}
await e.stop();
process.exit(0);
