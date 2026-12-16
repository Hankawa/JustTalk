// Larger cross-lingual cloners as reference points (same protocol as qtts.mjs).
import {
  audioServer,
  transcribe,
  fleurs,
  editDistance,
  quant,
  mean,
  M,
  wavPcm16,
  decodeAudio,
  gpuMem,
  LAB,
} from './lib.mjs';
import { U, SETS, CONV, spkModel, cos } from './qtts.mjs';
import { request } from './http.mjs';
import fs from 'node:fs';
import path from 'node:path';
const MODELS = {
  cosyvoice3: {
    rate: 24000,
    cfg: { family: 'cosyvoice3', task: 'clon', mode: 'offline', path: M('tts/cosyvoice3-q8_0.gguf') },
    body: (t, l, r) => ({ input: t, voice_ref: r.path, options: { template_name: 'cross_lingual' } }),
  },
  voxcpm2: {
    stream: true,
    rate: 48000,
    cfg: { family: 'voxcpm2', task: 'tts', mode: 'streaming', path: M('tts/voxcpm2-q8_0.gguf') },
    body: (t, l, r) => ({ input: t, voice_ref: r.path, options: { retry_badcase: 'false' } }),
  },
};
const id = process.argv[2],
  m = MODELS[id];
const emb = spkModel();
const g0 = gpuMem();
const srv = await audioServer({ backend: 'cuda', models: [{ id, ...m.cfg }] });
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
const speak = async b => {
  const t0 = performance.now();
  const r = await request(srv.base + '/v1/audio/speech', {
    method: 'POST',
    body: JSON.stringify({
      model: id,
      seed: 7,
      ...(m.stream ? { response_format: 'pcm', stream_format: 'audio' } : {}),
      ...b,
    }),
  });
  if (!r.ok) throw new Error((await r.text()).slice(0, 400));
  let tf = 0;
  const p = [];
  for await (const c of r.body) {
    tf ||= performance.now() - t0;
    p.push(c);
  }
  return { b: Buffer.concat(p), tf, total: performance.now() - t0 };
};
const refs = [];
for (const l in SETS)
  for (const g of ['FEMALE', 'MALE']) {
    const u = fleurs(SETS[l], 400).filter(u => u.gender?.trim() === g && u.dur > 7 && u.dur < 13)[1];
    refs.push({ l, name: (l + g[0]).toLowerCase(), path: u.file.replaceAll('\\', '/'), emb: emb(decodeAudio(u.file)) });
  }
fs.mkdirSync(path.join(LAB, 'out/big'), { recursive: true });
await speak(m.body('warm up', 'en', refs[0]));
for (const tl in SETS) {
  const texts = [
    ...fleurs(SETS[tl], 400)
      .filter(u => u.dur > 4 && u.dur < 9 && !/[0-9()]/.test(u.raw))
      .slice(0, 1)
      .map(u => u.raw),
    ...CONV[tl].slice(0, 2),
  ];
  let e = 0,
    t = 0;
  const tf = [],
    rtf = [],
    sim = [],
    top = [],
    bad = [];
  for (const r of refs)
    if (r.l !== tl)
      for (const [i, x] of texts.entries()) {
        const g = await speak(m.body(x, tl, r));
        const f = path.join(LAB, 'out/big', `${id}_${r.name}_${tl}_${i}.wav`);
        if (g.b.toString('latin1', 0, 4) === 'RIFF') fs.writeFileSync(f, g.b);
        else {
          const i16 = new Int16Array(g.b.buffer.slice(g.b.byteOffset, g.b.byteOffset + (g.b.length & ~1)));
          fs.writeFileSync(
            f,
            wavPcm16(
              Float32Array.from(i16, v => v / 32768),
              m.rate,
            ),
          );
        }
        const a16 = decodeAudio(f),
          d = a16.length / 16000;
        tf.push(g.tf);
        rtf.push(g.total / 1000 / d);
        const v = emb(a16);
        if (d > 2.5) {
          sim.push(cos(v, r.emb));
          top.push(+refs.every(o => o === r || cos(v, o.emb) < cos(v, r.emb)));
        }
        const h = (await transcribe(asr, 'asr', wavPcm16(a16, 16000), { language: tl })).text,
          a = U(x, tl),
          b = U(h, tl),
          dd = editDistance(a, b);
        e += dd;
        t += a.length;
        if (dd / a.length > 0.25) bad.push(`${r.name} ${d.toFixed(1)}s ${x.slice(0, 36)} => ${h.slice(0, 60)}`);
      }
  console.log(
    JSON.stringify({
      model: id,
      to: tl,
      n: tf.length,
      cer: +((100 * e) / t).toFixed(1),
      sim: +mean(sim).toFixed(3),
      idTop1: +mean(top).toFixed(2),
      ttfa50: quant(tf, 0.5) | 0,
      ttfa95: quant(tf, 0.95) | 0,
      rtf: +mean(rtf).toFixed(3),
    }),
  );
  bad.slice(0, 2).forEach(b => console.log('     BAD', b));
}
console.log('gpu+', gpuMem() - g0);
await srv.stop();
await asr.stop();
process.exit();
