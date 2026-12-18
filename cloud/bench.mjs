// How the engine in the cloud does for people: several rooms at once, each with two people who take turns, in different languages.
// Sound comes from FLEURS (read sentences, .lab/data/fleurs), never from real calls. Prints what a listener waits for: from the end of a sentence
// to the first sound of its translation (recognise + translate + first audio), and how the card copes as rooms are added.
//
//   node cloud/bench.mjs --rooms=1,2,4 --sec=60 [--url=...]     (JT_CLOUD_URL and JT_CLOUD_TOKEN from cloud.env.local)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, 'cloud.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter(l => /^[A-Z_]+=/.test(l))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const arg = (n, d) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
const URL_ = arg('url', env.JT_CLOUD_URL),
  KEY = env.JT_CLOUD_TOKEN,
  ROOMS = arg('rooms', '1').split(',').map(Number),
  SEC = +arg('sec', '60'),
  PAIRS = [
    ['zh', 'en'],
    ['ja', 'zh'],
    ['en', 'ja'],
    ['ko', 'en'],
    ['th', 'zh'],
    ['vi', 'en'],
    ['es', 'ja'],
    ['ru', 'zh'],
  ];
const SET = {
  zh: 'cmn_hans_cn',
  ja: 'ja_jp',
  ko: 'ko_kr',
  en: 'en_us',
  es: 'es_419',
  ru: 'ru_ru',
  th: 'th_th',
  vi: 'vi_vn',
};
const auth = { authorization: 'Bearer ' + KEY };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clips = {};
function clip(lang, i) {
  const l = (clips[lang] ??= fs
    .readFileSync(path.join(ROOT, '.lab/data/fleurs', SET[lang] + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(x => x.split('\t'))
    .filter(x => +x[5] / 16000 > 3 && +x[5] / 16000 < 9));
  const [, file, raw] = l[i % l.length];
  const pcm = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      path.join(ROOT, '.lab/data/fleurs', SET[lang], 'dev', file),
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      's16le',
      '-',
    ],
    {
      maxBuffer: 1 << 26,
    },
  );
  return { pcm, raw, sec: pcm.length / 32000 };
}
async function post(p, body, type) {
  const r = await fetch(URL_ + p, { method: 'POST', headers: { ...auth, 'content-type': type }, body });
  if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + (await r.text()).slice(0, 100));
  return r;
}
/** One sentence the way a listener experiences it. */
async function turn(from, to, i, voice) {
  const c = clip(from, i),
    t = performance.now();
  const h = await (await post('/hear?langs=' + from, c.pcm, 'application/octet-stream')).json();
  const tHear = performance.now() - t;
  const m = await (
    await post('/translate', JSON.stringify({ text: h.text, to, src: from }), 'application/json')
  ).json();
  const tMt = performance.now() - t - tHear;
  const r = await post(
    '/speak',
    JSON.stringify({ text: m.text, lang: to, ...(voice ? { spk: voice } : {}) }),
    'application/json',
  );
  let first = 0,
    bytes = 0;
  for await (const b of r.body) {
    if (!first) first = performance.now() - t;
    bytes += b.length;
  }
  const total = performance.now() - t;
  return {
    from,
    to,
    sec: c.sec,
    hear: tHear,
    mt: tMt,
    first,
    total,
    out: bytes / 48000,
    text: h.text,
    tr: m.text,
    raw: c.raw,
  };
}
const q = (x, p) => (x.length ? [...x].sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(x.length * p))] : NaN);
const f = x => (x / 1000).toFixed(2);

// cold start: from the first request until the engine answers
{
  const t = performance.now();
  let last = '';
  for (;;) {
    const r = await fetch(URL_ + '/health').catch(e => ({ status: 'ERR ' + e.message }));
    const j = r.json ? await r.json().catch(() => ({})) : {};
    last = `${r.status} ${JSON.stringify(j).slice(0, 160)}`;
    if (j.ready) break;
    if (performance.now() - t > 600e3) throw new Error('not ready: ' + last);
    await sleep(1000);
  }
  console.log(
    `ready after ${f(performance.now() - t)} s (engine start inside: ${last.match(/"startMs":(\d+)/)?.[1]} ms)`,
  );
}
// one voice description per speaking language, from the first clip: what a learned voice looks like to the cloud
const voices = {};
for (const [a] of PAIRS) {
  const c = clip(a, 1),
    up = Buffer.alloc(Math.floor((c.pcm.length * 3) / 2));
  for (let i = 0; i < up.length / 2; i++) up.writeInt16LE(c.pcm.readInt16LE(Math.floor((i * 2) / 3) * 2), i * 2);
  const v = await (await post('/voice', up, 'application/octet-stream').catch(() => null))?.json();
  if (v?.spk) voices[a] = v.spk;
}
console.log('voices', Object.keys(voices).join(' '));

for (const n of ROOMS) {
  const rows = [],
    errs = [],
    end = performance.now() + SEC * 1000;
  await Promise.all(
    Array.from({ length: n }, async (_, k) => {
      const [a, b] = PAIRS[k % PAIRS.length];
      await sleep(k * 700);
      for (let i = 0; performance.now() < end; i++) {
        const [from, to] = i % 2 ? [b, a] : [a, b];
        const c = clip(from, i + k * 7);
        await sleep(c.sec * 1000); // the sentence is being spoken
        try {
          rows.push(await turn(from, to, i + k * 7, voices[from]));
        } catch (e) {
          errs.push(String(e.message).slice(0, 80));
        }
      }
    }),
  );
  const first = rows.map(r => r.first);
  console.log(
    `${n} room(s): ${rows.length} sentences, ${errs.length} failed | end of sentence -> first sound median ${f(q(first, 0.5))} s, p90 ${f(q(first, 0.9))} s | ` +
      `hear ${f(
        q(
          rows.map(r => r.hear),
          0.5,
        ),
      )} mt ${f(
        q(
          rows.map(r => r.mt),
          0.5,
        ),
      )} voice-first ${f(
        q(
          rows.map(r => r.first - r.hear - r.mt),
          0.5,
        ),
      )} | ` +
      `voice made ${(
        rows.reduce((s, r) => s + r.out, 0) /
        Math.max(
          1,
          rows.reduce((s, r) => s + (r.total - r.first) / 1000, 0),
        )
      ).toFixed(1)}x real time`,
  );
  if (errs.length) console.log('  errors:', [...new Set(errs)].slice(0, 3).join(' | '));
  for (const r of rows.slice(0, n === ROOMS[0] ? 4 : 0))
    console.log(`  ${r.from}>${r.to} ${r.text.slice(0, 50)} => ${r.tr.slice(0, 50)}`);
}
