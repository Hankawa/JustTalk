// Languages all three models claim (Qwen3-ASR, Hy-MT3, VoxCPM2) but JustChat does not offer yet, measured on FLEURS recordings beside four it does
// offer (de, id, th, vi): recognition with the language found by itself and given, translation from and into Chinese and into English, and the
// second voice model read back by the recogniser. docs/research/27-more-languages.md
//   node --experimental-strip-types test/engine/morelangs.ts [n=25] [langs=ar,tr,...]
// Needs the graphics card (the second voice model runs nowhere else) and FLEURS dev sets in .lab/data/fleurs (test/engine/fleurs.py).
import fs from 'node:fs';
import path from 'node:path';
import { agc, LAB, load24, makeEngine, med, trim } from './harness.ts';
import { down24to16, wav16, RATE } from '../../src/engine/audio.ts';
import { hearPrompt } from '../../src/engine/asr.ts';
import { request } from '../../src/engine/http.ts';
import { LANG } from '../../src/shared/langs.ts';

type L = { set: string; name: string; zh: string; chars?: true };
const ALL: Record<string, L> = {
  ar: { set: 'ar_eg', name: 'Arabic', zh: '阿拉伯语' },
  tr: { set: 'tr_tr', name: 'Turkish', zh: '土耳其语' },
  hi: { set: 'hi_in', name: 'Hindi', zh: '印地语' },
  ms: { set: 'ms_my', name: 'Malay', zh: '马来语' },
  nl: { set: 'nl_nl', name: 'Dutch', zh: '荷兰语' },
  sv: { set: 'sv_se', name: 'Swedish', zh: '瑞典语' },
  da: { set: 'da_dk', name: 'Danish', zh: '丹麦语' },
  fi: { set: 'fi_fi', name: 'Finnish', zh: '芬兰语' },
  pl: { set: 'pl_pl', name: 'Polish', zh: '波兰语' },
  fil: { set: 'fil_ph', name: 'Filipino', zh: '菲律宾语' },
  el: { set: 'el_gr', name: 'Greek', zh: '希腊语' },
  yue: { set: 'yue_hant_hk', name: 'Cantonese', zh: '粤语', chars: true },
  // offered already, measured the same way to read the numbers above against
  de: { set: 'de_de', name: 'German', zh: '德语' },
  id: { set: 'id_id', name: 'Indonesian', zh: '印尼语' },
  th: { set: 'th_th', name: 'Thai', zh: '泰语', chars: true },
  vi: { set: 'vi_vn', name: 'Vietnamese', zh: '越南语' },
};
const N = +(process.argv[2] ?? 25),
  pick = process.argv[3]?.split(',') ?? Object.keys(ALL),
  MT_N = Math.min(15, N),
  TTS_N = +(process.env.TTS_N ?? 20),
  out = path.join(LAB, 'morelangs');
fs.mkdirSync(out, { recursive: true });

// ---- data
const rows = (set: string) =>
  fs
    .readFileSync(path.join(LAB, 'data/fleurs', set + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(x => {
      const [id, file, raw, , , n] = x.split('\t');
      return { id: +id, file: path.join(LAB, 'data/fleurs', set, 'dev', file), raw, dur: +n / 16000 };
    })
    .filter((u, i, a) => a.findIndex(v => v.id === u.id) === i);
const byId = (set: string) => new Map(rows(set).map(u => [u.id, u.raw]));
const zhRef = byId('cmn_hans_cn'),
  enRef = byId('en_us');

// ---- scoring: words, or characters where words are not separated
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
/** chrF (character 6-grams, recall weighted twice), on the whole set at once */
const chrf = (pairs: [string, string][]) => {
  let f = 0;
  for (let n = 1; n <= 6; n++) {
    let hit = 0,
      hyp = 0,
      ref = 0;
    for (const [h, r] of pairs) {
      const g = (s: string) => {
        const x = s.normalize('NFKC').replace(/\s+/g, ''),
          m = new Map<string, number>();
        for (let i = 0; i + n <= x.length; i++) m.set(x.slice(i, i + n), (m.get(x.slice(i, i + n)) ?? 0) + 1);
        return m;
      };
      const a = g(h),
        b = g(r);
      for (const [k, v] of a) hit += Math.min(v, b.get(k) ?? 0);
      for (const v of a.values()) hyp += v;
      for (const v of b.values()) ref += v;
    }
    const P = hit / Math.max(1, hyp),
      R = hit / Math.max(1, ref);
    f += P + R ? (5 * P * R) / (4 * P + R) : 0;
  }
  return (100 * f) / 6;
};

// ---- engine
for (const [c, l] of Object.entries(ALL))
  if (!(c in LANG)) (LANG as any)[c] = { code: c, native: l.name, zh: l.zh, tts: l.name, cjk: false, verbFinal: false };
const e = makeEngine('auto', 'morelangs') as any;
// NOVOICE=1 JT_CPU_STAGES=hear,translate: a quick look on the processor only, without the second voice model
const voice = !process.env.NOVOICE;
await e.start(voice ? ['hear', 'translate', 'speak'] : ['hear', 'translate']);
if (voice) await e.setWorld(true);
for (let i = 0; voice && i < 120 && e.extra?.state !== 'ready'; i++) await new Promise(r => setTimeout(r, 1000));
console.log('servers', e.ear?.state, e.mind?.state, e.mouth?.state, e.extra?.state, 'on the processor:', [
  ...e.cpuStages,
]);
const marker = JSON.parse(
  await (await request(e.ear.base + '/props', { headers: { authorization: 'Bearer ' + e.ear.token } })).text(),
).media_marker;
/** the recogniser without anything of ours around it: `name` given, or found by itself */
async function hear(pcm16: Float32Array, name?: string) {
  const prompt_string = hearPrompt(marker, '', {}) + (name ? `language ${name}<asr_text>` : ''),
    r = await request(e.ear.base + '/completion', {
      headers: { authorization: 'Bearer ' + e.ear.token },
      timeoutMs: 60000,
      body: JSON.stringify({
        prompt: { prompt_string, multimodal_data: [wav16(pcm16, 16000).toString('base64')] },
        temperature: 0,
        n_predict: Math.ceil(24 + (pcm16.length / 16000) * 14),
        cache_prompt: true,
        special: true,
      }),
    }),
    c = String(JSON.parse(await r.text()).content ?? ''),
    m = c.match(/^\s*language\s+([^<]*)<asr_text>([\s\S]*)$/);
  return {
    lang: name ?? m?.[1].trim() ?? '?',
    text: (m ? m[2] : c).replace(/<\|[^|]*\|>/g, '').trim(),
  };
}

const result: any[] = [];
for (const code of pick) {
  const l = ALL[code],
    us = rows(l.set)
      .filter(u => fs.existsSync(u.file) && u.dur > 3 && u.dur < 14)
      .slice(0, N);
  // recognition
  let dA = 0,
    dF = 0,
    n = 0,
    lid = 0;
  const found = new Map<string, number>(),
    ms: number[] = [];
  for (const u of us) {
    const x = down24to16(trim(agc(load24(u.file)))),
      a = await hear(x),
      t = performance.now(),
      f = await hear(x, l.name);
    ms.push(performance.now() - t);
    found.set(a.lang, (found.get(a.lang) ?? 0) + 1);
    if (a.lang === l.name) lid++;
    const r = toks(u.raw, l.chars);
    dA += edit(r, toks(a.text, l.chars));
    dF += edit(r, toks(f.text, l.chars));
    n += r.length;
  }
  // translation: sentences that FLEURS has in Chinese and English too
  const mt = rows(l.set)
      .filter(u => zhRef.has(u.id) && enRef.has(u.id))
      .slice(0, MT_N),
    toZh: [string, string][] = [],
    toEn: [string, string][] = [],
    fromZh: [string, string][] = [],
    eg: string[] = [];
  for (const u of mt) {
    const z = await e.translate(u.raw, 'zh').catch(() => ''),
      en = await e.translate(u.raw, 'en').catch(() => ''),
      back = await e.translate(zhRef.get(u.id)!, code).catch(() => '');
    toZh.push([z, zhRef.get(u.id)!]);
    toEn.push([en, enRef.get(u.id)!]);
    fromZh.push([back, u.raw]);
    if (eg.length < 3) eg.push(`${u.raw}\n      → ${z}\n      ← ${back}`);
  }
  // the second voice model, read back by the recogniser in the same language
  let dT = 0,
    nT = 0,
    worst = { e: 0, said: '', heard: '' },
    sec = 0,
    took = 0,
    failed = 0;
  for (const u of voice ? us.filter(u => u.raw.length < 160).slice(0, TTS_N) : []) {
    const t = performance.now(),
      parts: Int16Array[] = [];
    try {
      for await (const c of e.worldTts.speak({ text: u.raw, lang: code })) parts.push(c);
    } catch (err) {
      failed++;
      console.log('   voice:', String(err).slice(0, 120));
      continue;
    }
    took += performance.now() - t;
    const all = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) for (const v of p) all[o++] = v / 32768;
    sec += all.length / RATE;
    if (!all.length) {
      failed++;
      continue;
    }
    if (dT === 0 && nT === 0) fs.writeFileSync(path.join(out, code + '.wav'), wav16(all, RATE));
    const h = await hear(down24to16(all), l.name),
      r = toks(u.raw, l.chars);
    const d = edit(r, toks(h.text, l.chars));
    if (d / r.length > worst.e) worst = { e: +(d / r.length).toFixed(2), said: u.raw, heard: h.text };
    dT += d;
    nT += r.length;
  }
  const row = {
    code,
    name: l.name,
    n: us.length,
    asrAuto: +((100 * dA) / n).toFixed(1),
    asrGiven: +((100 * dF) / n).toFixed(1),
    lid: `${lid}/${us.length}`,
    foundAs: Object.fromEntries(found),
    asrMs: Math.round(med(ms)),
    toZh: +chrf(toZh).toFixed(1),
    toEn: +chrf(toEn).toFixed(1),
    fromZh: +chrf(fromZh).toFixed(1),
    voiceErr: nT ? +((100 * dT) / nT).toFixed(1) : null,
    voiceRtf: sec ? +(took / 1000 / sec).toFixed(2) : null,
    voiceFailed: failed,
  };
  result.push({ ...row, eg, worst });
  console.log(JSON.stringify(row));
  for (const x of eg) console.log('    ', x);
  console.log('     worst read-back', worst.e, '\n      ', worst.said, '\n      ', worst.heard);
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
}
await e.stop();
process.exit(0);
