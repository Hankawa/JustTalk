// Idea under test: "target-language voice anchors". Enrol = x-vector synthesis of one anchor sentence per target language, keep the candidate
// closest to the real voice, then clone in-context from that anchor while still conditioning on the REAL speaker embedding.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { audioServer, transcribe, fleurs, editDistance, quant, mean, M, LAB, wavPcm16, decodeAudio } from './lib.mjs';
import { ttsServer, regVoice, say, spkModel, cos, U, SETS, QL, CONV } from './qtts.mjs';
import { request as hreq } from './http.mjs';
const N = +(process.argv[2] || 6);
const emb = spkModel();
const dir = path.join(LAB, 'out/anchor');
fs.mkdirSync(dir, { recursive: true });
export const ANCHOR = {
  zh: '你好，很高兴认识你。今天我们随便聊聊吧，最近过得怎么样？',
  ja: 'こんにちは、はじめまして。今日は気軽にお話ししましょう。最近はどうですか？',
  ko: '안녕하세요, 만나서 반가워요. 오늘은 편하게 이야기해요. 요즘 어떻게 지내세요?',
  en: "Hi, it's nice to meet you. Let's just have a relaxed chat today. How have you been lately?",
};
const codec = a =>
  execFileSync(
    path.join(LAB, 'rt/llama-cuda/qwen-codec.exe'),
    [
      '--model',
      M('qtts/qwen-tokenizer-12hz-Q8_0.gguf'),
      '--talker',
      M('qtts/qwen-talker-0.6b-base-Q8_0.gguf'),
      '-i',
      a,
    ],
    { cwd: path.join(LAB, 'rt/llama-cuda'), stdio: 'pipe' },
  );
const reg = async (srv, name, spk, rvq, ref_text) => {
  const r = await hreq(srv.base + '/v1/audio/voices', {
    method: 'POST',
    body: JSON.stringify({
      name,
      ref_text,
      spk_b64: fs.readFileSync(spk).toString('base64'),
      rvq_b64: fs.readFileSync(rvq).toString('base64'),
    }),
  });
  if (!r.ok) throw new Error(await r.text());
};
const srv = await ttsServer({ backend: 'cuda' });
const asr = await audioServer({
  backend: 'cpu',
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
const hear = async (f32, l) => (await transcribe(asr, 'asr', wavPcm16(f32, 24000), { language: l })).text;
const to16 = f32 => {
  const n = Math.floor((f32.length * 2) / 3);
  return Float32Array.from({ length: n }, (_, i) => {
    const x = i * 1.5,
      k = x | 0;
    return f32[k] * (1 - x + k) + (f32[k + 1] ?? 0) * (x - k);
  });
};
const refs = [];
for (const l in SETS)
  for (const g of ['FEMALE', 'MALE']) {
    const u = fleurs(SETS[l], 400).filter(u => u.gender?.trim() === g && u.dur > 7 && u.dur < 13)[1];
    const name = (l + g[0]).toLowerCase();
    const f = path.join(dir, name + '.wav');
    const a = decodeAudio(u.file, 24000);
    fs.writeFileSync(f, wavPcm16(a, 24000));
    codec(f);
    await regVoice(srv, name + '-x', fs.readFileSync(f), '');
    refs.push({ l, name, f, emb: emb(decodeAudio(f)) });
  }
const t0 = Date.now();
const pick = {};
for (const r of refs)
  for (const tl of (process.argv[3] || 'zh,ja,ko,en').split(','))
    if (tl !== r.l) {
      let best;
      const s = [];
      for (let k = 0; k < N; k++) {
        const g = await say(srv, ANCHOR[tl], QL[tl], r.name + '-x', { seed: 100 + k, max_new_tokens: 200 });
        const f16 = to16(g.f32);
        const c = cos(emb(f16), r.emb);
        const a = U(ANCHOR[tl], tl),
          cer = editDistance(a, U(await hear(g.f32, tl), tl)) / a.length;
        s.push(+c.toFixed(2));
        if (cer < 0.12 && (!best || c > best.c)) best = { c, g };
      }
      if (!best) {
        console.log('no clean anchor', r.name, tl);
        continue;
      }
      const f = path.join(dir, `${r.name}-${tl}.wav`);
      fs.writeFileSync(f, wavPcm16(best.g.f32, 24000));
      codec(f);
      const spk = r.f.replace('.wav', '.spk');
      await reg(srv, `${r.name}-${tl}`, spk, f.replace('.wav', '.rvq'), ANCHOR[tl]);
      (pick[tl] ??= []).push(best.c);
      if (refs.indexOf(r) < 2) console.log(r.name, tl, 'candidates', s.join());
    }
console.log(
  'enrol s per voice-language',
  ((Date.now() - t0) / 1000 / 24).toFixed(1),
  'picked sim',
  Object.entries(pick)
    .map(([k, v]) => k + ' ' + mean(v).toFixed(3))
    .join(' '),
);
for (const tl of (process.argv[3] || 'zh,ja,ko,en').split(',')) {
  const texts = [
    ...fleurs(SETS[tl], 400)
      .filter(u => u.dur > 4 && u.dur < 9 && !/[0-9()]/.test(u.raw))
      .slice(0, 2)
      .map(u => u.raw),
    ...CONV[tl],
  ];
  let e = 0,
    t = 0;
  const ttfa = [],
    rtf = [],
    sim = [],
    top = [],
    bad = [],
    ratio = [];
  for (const r of refs)
    if (tl !== r.l)
      for (const [i, x] of texts.entries()) {
        const L = U(x, tl).length;
        let g;
        try {
          g = await say(srv, x, QL[tl], `${r.name}-${tl}`, {
            max_new_tokens: Math.ceil(25 + L * (tl === 'en' ? 9 : 5)),
          });
        } catch (er) {
          console.log('ERR', r.name, tl, er.message.slice(0, 100), 'exit', srv.proc.exitCode);
          continue;
        }
        const f = path.join(dir, `out_${r.name}_to_${tl}_${i}.wav`);
        fs.writeFileSync(f, wavPcm16(g.f32, 24000));
        ttfa.push(g.ttfa);
        rtf.push(g.total / 1000 / g.dur);
        const v = emb(to16(g.f32));
        if (g.dur > 2.5) {
          sim.push(cos(v, r.emb));
          top.push(+refs.every(o => o === r || cos(v, o.emb) < cos(v, r.emb)));
        }
        const h = await hear(g.f32, tl),
          a = U(x, tl),
          b = U(h, tl),
          d = editDistance(a, b);
        e += d;
        t += a.length;
        if (d / a.length > 0.25) bad.push(`${r.name} ${g.dur.toFixed(1)}s ${x.slice(0, 40)} => ${h.slice(0, 60)}`);
      }
  console.log(
    JSON.stringify({
      mode: 'anchor-icl',
      to: tl,
      n: ttfa.length,
      cer: +((100 * e) / t).toFixed(1),
      sim: +mean(sim).toFixed(3),
      idTop1: +mean(top).toFixed(2),
      ttfa50: quant(ttfa, 0.5) | 0,
      ttfa95: quant(ttfa, 0.95) | 0,
      rtf: +mean(rtf).toFixed(3),
    }),
  );
  bad.slice(0, 3).forEach(b => console.log('     BAD', b));
}
await srv.stop();
await asr.stop();
process.exit();
