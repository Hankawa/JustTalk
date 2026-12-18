// What the recogniser's hints do in a real call: every stretch of speech of the people who were recognised on this computer, from a research recording
// (renderer/research.ts), heard again three ways: without hints, with the hints as they were given in the call (framed in the first language of the
// call), and framed in the speaker's own language. The recording is private and stays in .lab; this prints counts, and the differences into a file
// beside it for reading (docs/research/20-three-in-a-channel.md).
//   node test/engine/hints.ts <folder under .lab/realtalk> [words, comma separated] [name of the result file]
// My own voice has no reported stretches: its lines' times stand in for them, roughly.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { LAB, makeEngine } from './harness.ts';
import { recogniser, recited } from '../../src/engine/asr.ts';
import { Lore } from '../../src/engine/lore.ts';
import type { Lang } from '../../src/shared/langs.ts';

const dir = path.join(LAB, 'realtalk', process.argv[2] ?? 'call'),
  words = (process.argv[3] ?? 'VRChat').split(',').filter(Boolean),
  result = process.argv[4] ?? 'hints';
const ev = fs
  .readFileSync(path.join(dir, 'research/events.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map(l => JSON.parse(l));
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'research/meta.json'), 'utf8'));
const names = new Map<string, { name: string; lang: Lang }>([
  [meta.me.id, { name: meta.me.name, lang: meta.me.hears[0] }],
]);
for (const e of ev) if (e.ev === 'person' && e.name !== '…') names.set(e.who, { name: e.name, lang: e.hears[0] });

/** the tracks of each person, with when they began */
const tracks = ev.filter(e => e.ev === 'track' && e.who);
const pcm16 = new Map<string, Float32Array>();
const audio = (file: string) => {
  let x = pcm16.get(file);
  if (!x) {
    const b = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', path.join(dir, 'research', file), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'],
      { maxBuffer: 1 << 30 },
    );
    pcm16.set(file, (x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))));
  }
  return x;
};
/** stretches of speech, as the speaker's own client reported them */
const spans: { who: string; from: number; to: number }[] = [];
const open = new Map<string, number>();
for (const e of ev)
  if (e.ev === 'talk') {
    if (e.on) open.set(e.who, e.at);
    else if (open.has(e.who)) {
      spans.push({ who: e.who, from: open.get(e.who)! - 300, to: e.at + 300 });
      open.delete(e.who);
    }
  }
{
  // my own lines: from a little before the first words were shown to the end of the sound, lines close together as one stretch
  const last = new Map<string, any>();
  for (const e of ev) if (e.ev === 'line' && e.who === meta.me.id && !e.live && !e.gone) last.set(e.key, e);
  let cur: { who: string; from: number; to: number } | undefined;
  for (const l of [...last.values()].sort((a, b) => a.at - b.at)) {
    const from = l.at - 1200,
      to = l.at + l.sec * 1000 + 400;
    if (cur && from - cur.to < 300 && to - cur.from < 20000) cur.to = Math.max(cur.to, to);
    else spans.push((cur = { who: meta.me.id, from, to }));
  }
  spans.sort((a, b) => a.from - b.from);
}
const present = (at: number) => {
  const here = new Set([meta.me.id]);
  for (const e of ev) {
    if (e.at > at) break;
    if (e.ev === 'join') here.add(e.who);
    if (e.ev === 'leave') here.delete(e.who);
  }
  return [...here].flatMap(id => (names.has(id) ? [names.get(id)!] : []));
};
const shown = (who: string, from: number, to: number) => {
  const last = new Map<string, any>();
  for (const e of ev)
    if (e.ev === 'line' && e.who === who && !e.live && e.at >= from - 1500 && e.at <= to + 1500) last.set(e.key, e);
  return [...last.values()]
    .filter(l => !l.gone)
    .map(l => l.text)
    .join(' ');
};

const e = makeEngine('auto', 'hints');
const st = await e.start(['hear']);
if (st.hear !== 'ready') throw new Error('no recogniser: ' + JSON.stringify(st.errors));
const ear = (e as any).ear;
const lore = new Lore(async () => undefined);
let prompt = '';
const hear = recogniser(
  () => ear.base,
  () => ear.token,
  () => prompt,
);
const out: any[] = [];
let n = 0;
for (const s of spans) {
  const t = tracks.filter(x => x.who === s.who && x.at <= s.from).at(-1);
  if (!t || !names.has(s.who)) continue;
  const x = audio(t.file),
    a = Math.max(0, Math.round(((s.from - t.at) / 1000) * 16000)),
    b = Math.min(x.length, Math.round(((s.to - t.at) / 1000) * 16000));
  if (b - a < 16000 * 0.5 || b - a > 16000 * 28) continue;
  const pcm = x.slice(a, b),
    own = names.get(s.who)!.lang,
    people = present(s.from);
  await lore.set({
    langs: [meta.me.hears[0]],
    about: '',
    words: words.map(w => ({ w, aka: [] })),
    people: people.map(p => ({ name: p.name, lang: p.lang, aka: [] })),
  } as any);
  const langs = [...new Set([meta.me.hears[0], ...people.map(p => p.lang)])] as Lang[];
  const asCall = lore.hearing(langs),
    asOwn = lore.hearing([own, ...langs.filter(l => l !== own)]);
  const r: any = {
    at: s.from,
    who: names.get(s.who)!.name,
    sec: +((b - a) / 16000).toFixed(1),
    shown: shown(s.who, s.from, s.to),
  };
  for (const [k, p] of [
    ['bare', ''],
    ['call', asCall.prompt],
    ['own', asOwn.prompt],
  ] as const) {
    prompt = p;
    const h = await hear(pcm);
    r[k] = h.text;
    r[k + 'Conf'] = +h.conf.toFixed(2);
    if (p) r[k + 'Recited'] = recited(h.text, k === 'call' ? asCall : asOwn) ?? null;
  }
  out.push(r);
  if (++n % 50 === 0) console.log(n, 'stretches');
}
await e.stop?.();
fs.writeFileSync(path.join(dir, result + '.json'), JSON.stringify(out, null, 1));
const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}]/gu, '');
const count = (f: (r: any) => boolean) => out.filter(f).length;
console.log(`${out.length} stretches`);
for (const k of ['call', 'own'])
  console.log(
    k.padEnd(5),
    'differs from bare:',
    count(r => norm(r[k]) !== norm(r.bare)),
    '| text where bare has none:',
    count(r => !norm(r.bare) && !!norm(r[k])),
    '| caught as read back:',
    count(r => !!r[k + 'Recited']),
    '| mean confidence',
    (out.reduce((n, r) => n + r[k + 'Conf'], 0) / out.length).toFixed(3),
  );
console.log('bare  mean confidence', (out.reduce((n, r) => n + r.bareConf, 0) / out.length).toFixed(3));
process.exit(0);
