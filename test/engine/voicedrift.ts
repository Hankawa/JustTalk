// How often does the second voice model (VoxCPM2) say something other than its text, and what would catch it cheaply?
// Every sentence is spoken, then read back by the recogniser in the same language. Records per sentence: read-back error, sound length against
// the text, how long the voice took, and for bad ones whether another seed says it right. docs/research/28-voice-drift.md
//   node --experimental-strip-types test/engine/voicedrift.ts [langs=id,th,vi] [fleurs=80]
import fs from 'node:fs';
import path from 'node:path';
import { LAB, makeEngine } from './harness.ts';
import { down24to16, wav16, RATE } from '../../src/engine/audio.ts';
import { hearPrompt } from '../../src/engine/asr.ts';
import { request } from '../../src/engine/http.ts';
import { LANG, speechUnits } from '../../src/shared/langs.ts';

const SET: Record<string, { set: string; name: string; chars?: true }> = {
  id: { set: 'id_id', name: 'Indonesian' },
  th: { set: 'th_th', name: 'Thai', chars: true },
  vi: { set: 'vi_vn', name: 'Vietnamese' },
  ms: { set: 'ms_my', name: 'Malay' },
  nl: { set: 'nl_nl', name: 'Dutch' },
  tr: { set: 'tr_tr', name: 'Turkish' },
  hi: { set: 'hi_in', name: 'Hindi' },
  ar: { set: 'ar_eg', name: 'Arabic' },
  pl: { set: 'pl_pl', name: 'Polish' },
  sv: { set: 'sv_se', name: 'Swedish' },
  yue: { set: 'yue_hant_hk', name: 'Cantonese', chars: true },
};
const ZH: Record<string, string> = {
  ms: '马来语',
  nl: '荷兰语',
  tr: '土耳其语',
  hi: '印地语',
  ar: '阿拉伯语',
  pl: '波兰语',
  sv: '瑞典语',
  yue: '粤语',
};
// what people say in calls: short, casual, with names and numbers now and then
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
const langs = (process.argv[2] ?? 'id,th,vi').split(','),
  NF = +(process.argv[3] ?? 80),
  out = path.join(LAB, 'voicedrift');
fs.mkdirSync(out, { recursive: true });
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
for (const [c, l] of Object.entries(SET))
  if (!(c in LANG))
    (LANG as any)[c] = { code: c, native: l.name, zh: ZH[c], tts: l.name, cjk: false, verbFinal: false };

const e = makeEngine('auto', 'voicedrift') as any;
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
async function say(text: string, lang: string, seed?: number) {
  const t = performance.now(),
    parts: Int16Array[] = [];
  let first = 0;
  for await (const c of e.worldTts.speak({ text, lang, seed })) {
    first ||= performance.now() - t;
    parts.push(c);
  }
  const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) for (const v of p) all[o++] = v / 32768;
  return { pcm: all, ms: performance.now() - t, first };
}

const rows: any[] = [];
for (const code of langs) {
  const l = SET[code],
    fleurs = fs
      .readFileSync(path.join(LAB, 'data/fleurs', l.set + '.tsv'), 'utf8')
      .trim()
      .split('\n')
      .map(x => x.split('\t')[2])
      .filter((x, i, a) => x && x.length < 160 && a.indexOf(x) === i)
      .slice(0, NF),
    chat: string[] = [];
  for (const z of CHAT) chat.push(await e.translate(z, code).catch(() => ''));
  const texts = [...fleurs.map(t => ({ t, kind: 'read' })), ...chat.filter(Boolean).map(t => ({ t, kind: 'chat' }))];
  let bad = 0;
  for (const [i, x] of texts.entries()) {
    const s = await say(x.t, code),
      heard = await hear(down24to16(s.pcm), l.name),
      r = toks(x.t, l.chars),
      err = edit(r, toks(heard, l.chars)) / Math.max(1, r.length),
      sec = s.pcm.length / RATE,
      units = speechUnits(x.t),
      row: any = {
        lang: code,
        kind: x.kind,
        text: x.t,
        heard,
        err: +err.toFixed(2),
        sec: +sec.toFixed(2),
        perUnit: +(sec / Math.max(1, units)).toFixed(3),
        ms: Math.round(s.ms),
        first: Math.round(s.first),
      };
    if (err > 0.5) {
      bad++;
      fs.writeFileSync(path.join(out, `${code}-${i}.wav`), wav16(s.pcm, RATE));
      // does another seed say it right?
      const again = await say(x.t, code, 11),
        h2 = await hear(down24to16(again.pcm), l.name);
      row.again = +(edit(r, toks(h2, l.chars)) / Math.max(1, r.length)).toFixed(2);
    }
    rows.push(row);
  }
  const mine = rows.filter(r => r.lang === code);
  console.log(
    code,
    'sentences',
    mine.length,
    'bad (>50%)',
    bad,
    'read',
    mine.filter(r => r.kind === 'read' && r.err > 0.5).length + '/' + mine.filter(r => r.kind === 'read').length,
    'chat',
    mine.filter(r => r.kind === 'chat' && r.err > 0.5).length + '/' + mine.filter(r => r.kind === 'chat').length,
  );
  fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows, null, 1));
}
await e.stop();
process.exit(0);
