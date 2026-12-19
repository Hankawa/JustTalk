// Can a setting of the second voice model (VoxCPM2) make it stick to its text, at no cost in time? Same sentences, read back by the recogniser,
// for each variant. docs/research/28-voice-drift.md
//   node --experimental-strip-types test/engine/voiceparams.ts [langs=id,th,vi] [per kind=30]
import fs from 'node:fs';
import path from 'node:path';
import { LAB, makeEngine } from './harness.ts';
import { down24to16, wav16 } from '../../src/engine/audio.ts';
import { hearPrompt } from '../../src/engine/asr.ts';
import { request } from '../../src/engine/http.ts';
import { LANG } from '../../src/shared/langs.ts';

const SET: Record<string, { set: string; name: string; chars?: true }> = {
  id: { set: 'id_id', name: 'Indonesian' },
  th: { set: 'th_th', name: 'Thai', chars: true },
  vi: { set: 'vi_vn', name: 'Vietnamese' },
  nl: { set: 'nl_nl', name: 'Dutch' },
  tr: { set: 'tr_tr', name: 'Turkish' },
  hi: { set: 'hi_in', name: 'Hindi' },
};
const CHAT = [
  '你好啊，听得到吗？',
  '等一下，我去拿个水。',
  '哈哈哈，笑死我了。',
  '你昨天晚上怎么没来啊？',
  '明天晚上有空吗？一起打游戏吧。',
  '这个地图我还没去过。',
  '好的好的，没问题。',
  '你那边现在几点？',
  '我这边下午三点半。',
  '我刚下班，有点累。',
  '你吃饭了吗？',
  '这首歌挺好听的，叫什么名字？',
  '我听不太清楚，你再说一遍？',
  '不好意思，我网络有点卡。',
  '周末你打算干嘛？',
  '我在学日语，但是很难。',
  '真的假的？',
  '你说得对。',
  '我觉得没有必要。',
  '我们下次再聊吧，晚安！',
  '他已经在路上了，大概十分钟到。',
  '这个价格有点贵，两百块。',
  '你的头像是你自己画的吗？',
  '我养了一只猫，叫小白。',
  '今天天气太热了，三十五度。',
  '你喜欢吃辣的吗？',
  '我第一次来这个世界，好漂亮。',
  '可以加个好友吗？',
  '我们去那边看看吧。',
  '谢谢你今天陪我聊天。',
];
type V = { name: string; options?: Record<string, string>; refText?: boolean };
// CFG=2,2.5,3,4: only text guidance, each against the others
const VARIANTS: V[] = process.env.CFG
  ? process.env.CFG.split(',').map(g => ({ name: 'cfg' + g, options: { guidance_scale: g } }))
  : [{ name: 'now' }, { name: 'cfg3', options: { guidance_scale: '3' } }, { name: 'reftext', refText: true }];
const langs = (process.argv[2] ?? 'id,th,vi').split(','),
  K = +(process.argv[3] ?? 30);
const toks = (s: string, chars?: boolean) => {
  const t = s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, ' ');
  return chars ? (t.match(/[\p{L}\p{N}]/gu) ?? []) : (t.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);
};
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
const e = makeEngine('auto', 'voiceparams') as any;
await e.start(['hear', 'translate', 'speak']);
await e.setWorld(true);
for (let i = 0; i < 120 && e.extra?.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
console.log('servers', e.ear?.state, e.mind?.state, e.mouth?.state, e.extra?.state);
const marker = JSON.parse(
  await (await request(e.ear.base + '/props', { headers: { authorization: 'Bearer ' + e.ear.token } })).text(),
).media_marker;
async function hear(pcm16: Float32Array, name: string) {
  const r = await request(e.ear.base + '/completion', {
    headers: { authorization: 'Bearer ' + e.ear.token },
    timeoutMs: 60000,
    body: JSON.stringify({
      prompt: {
        prompt_string: hearPrompt(marker, '', {}) + `language ${name}<asr_text>`,
        multimodal_data: [wav16(pcm16, 16000).toString('base64')],
      },
      temperature: 0,
      n_predict: Math.ceil(24 + (pcm16.length / 16000) * 14),
      cache_prompt: true,
      special: true,
    }),
  });
  return String(JSON.parse(await r.text()).content ?? '')
    .replace(/<\|[^|]*\|>/g, '')
    .trim();
}
const ref: string = await e.worldTts.reference(undefined);
/** the request WorldSpeaker makes (src/engine/tts.ts), with the variant's changes, read whole */
async function say(text: string, lang: string, v: V) {
  const t = performance.now(),
    r = await request(e.extra.base + '/v1/audio/speech', {
      timeoutMs: 60000,
      body: JSON.stringify({
        model: 'world',
        input: text,
        language: lang,
        voice_ref: { type: 'base64', data: ref },
        ...(v.refText ? { reference_text: LANG.en.sample } : {}),
        response_format: 'pcm',
        stream_format: 'audio',
        seed: 7,
        options: {
          retry_badcase: 'false',
          num_inference_steps: '4',
          stream_frames_per_event: '8',
          stream_left_context: '3',
          ...v.options,
        },
      }),
    });
  if (!r.ok) throw new Error((await r.text()).slice(0, 300));
  const parts: Buffer[] = [];
  for await (const c of r.body) parts.push(c as Buffer);
  const b = Buffer.concat(parts),
    i16 = new Int16Array(b.buffer, b.byteOffset, b.length >> 1),
    f = Float32Array.from(i16, x => x / 32768);
  return { f, ms: performance.now() - t };
}
// does the server take the transcript at all?
if (VARIANTS[2]?.refText)
  try {
    await say('Halo.', 'id', VARIANTS[2]);
    console.log('reference_text accepted');
  } catch (err) {
    console.log('reference_text refused:', String(err).slice(0, 200));
    VARIANTS.pop();
  }
// how much the voice sounds like the reference: the first voice model's speaker description, cosine
const spk = async (f24: Float32Array) => {
  const b = Buffer.from((await e.tts.extract(f24, true)).spk, 'base64');
  return new Float32Array(b.buffer, b.byteOffset, b.length >> 2);
};
const cos = (a: Float32Array, b: Float32Array) => {
  let x = 0,
    y = 0,
    z = 0;
  for (let i = 0; i < a.length; i++) {
    x += a[i] * b[i];
    y += a[i] * a[i];
    z += b[i] * b[i];
  }
  return x / Math.sqrt(y * z);
};
const refWav = Buffer.from(ref, 'base64'),
  refPcm = Float32Array.from(
    new Int16Array(refWav.buffer, refWav.byteOffset + 44, (refWav.length - 44) >> 1),
    x => x / 32768,
  ),
  me = await spk(refPcm);
const RATE48 = 48000;
const out: any[] = [];
for (const code of langs) {
  const l = SET[code],
    read = fs
      .readFileSync(path.join(LAB, 'data/fleurs', l.set + '.tsv'), 'utf8')
      .trim()
      .split('\n')
      .map(x => x.split('\t')[2])
      .filter((x, i, a) => x && x.length < 140 && !/\d/.test(x) && a.indexOf(x) === i)
      .slice(0, K),
    chat: string[] = [];
  for (const z of CHAT.slice(0, K)) chat.push(await e.translate(z, code).catch(() => ''));
  const texts = [...read.map(t => ({ t, kind: 'read' })), ...chat.filter(Boolean).map(t => ({ t, kind: 'chat' }))];
  for (const v of VARIANTS) {
    let bad = 0,
      d = 0,
      n = 0;
    const ms: number[] = [],
      sims: number[] = [];
    for (const x of texts) {
      const s = await say(x.t, code, v),
        // the stream is 48 kHz from this server; the recogniser wants 16 kHz
        pcm16 = down24to16(s.f.filter((_, i) => i % 2 === 0)),
        h = await hear(pcm16, l.name),
        r = toks(x.t, l.chars),
        e1 = edit(r, toks(h, l.chars));
      d += e1;
      n += r.length;
      if (e1 / Math.max(1, r.length) > 0.5) bad++;
      ms.push(s.ms);
      if (s.f.length > 48000 * 1.5) sims.push(cos(me, await spk(s.f.filter((_, i) => i % 2 === 0))));
      out.push({
        lang: code,
        v: v.name,
        kind: x.kind,
        text: x.t,
        heard: h,
        err: +(e1 / Math.max(1, r.length)).toFixed(2),
      });
    }
    ms.sort((a, b) => a - b);
    console.log(
      code,
      v.name.padEnd(8),
      'bad',
      `${bad}/${texts.length}`,
      'error',
      ((100 * d) / n).toFixed(1) + '%',
      'median ms',
      Math.round(ms[ms.length >> 1]),
      'likeness',
      sims.sort((a, b) => a - b)[sims.length >> 1]?.toFixed(3),
    );
  }
  fs.writeFileSync(path.join(LAB, 'voiceparams.json'), JSON.stringify(out, null, 1));
}
void RATE48;
await e.stop();
process.exit(0);
