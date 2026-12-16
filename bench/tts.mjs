// Cross-lingual voice cloning comparison. Reference = real human (FLEURS); text = parallel sentence in another language.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  audioServer,
  transcribe,
  fleurs,
  units,
  editDistance,
  quant,
  mean,
  M,
  LAB,
  gpuMem,
  rssMB,
  wavPcm16,
  decodeAudio,
} from './lib.mjs';
const sherpa = createRequire(import.meta.url)('sherpa-onnx-node');
const backend = process.argv[2] || 'vulkan',
  PER = +(process.argv[3] || 3),
  only = process.argv[4];
const SETS = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
const QL = { zh: 'Chinese', ja: 'Japanese', ko: 'Korean', en: 'English' };
export const TTS = {
  zonos3: {
    rate: 44100,
    cfg: { family: 'zonos3', task: 'clon', path: M('zonos3/backbone-ptq.gguf') },
    body: (t, l, ref) => ({ input: t, language: l, voice_ref: ref.path }),
  },
  'zonos3-emb': {
    rate: 44100,
    pre: true,
    cfg: { family: 'zonos3', task: 'clon', path: M('zonos3/backbone-ptq.gguf') },
    body: (t, l, ref) => ({ input: t, language: l, options: { speaker_embedding_file: ref.npy } }),
  },
  'qwen3tts-0.6b-icl': {
    rate: 24000,
    cfg: { family: 'qwen3_tts', task: 'clon', path: M('tts/qwen3-tts-12hz-0.6b-base-q8_0.gguf') },
    body: (t, l, ref) => ({ input: t, language: QL[l], voice_ref: ref.path, reference_text: ref.text }),
  },
  'qwen3tts-0.6b-xvec': {
    rate: 24000,
    cfg: { family: 'qwen3_tts', task: 'clon', path: M('tts/qwen3-tts-12hz-0.6b-base-q8_0.gguf') },
    body: (t, l, ref) => ({ input: t, language: QL[l], voice_ref: ref.path, options: { x_vector_only_mode: 'true' } }),
  },
  'moss-nano': {
    rate: 48000,
    ch: 2,
    cfg: {
      family: 'moss_tts_nano',
      task: 'clon',
      path: M('tts/moss-tts-nano-100m-q8_0.gguf'),
      session_options: { 'moss_tts_nano.weight_type': 'f16' },
    },
    body: (t, l, ref) => ({ input: t, voice_ref: ref.path, reference_text: ref.text }),
  },
  'm5-50m': {
    rate: 24000,
    cfg: { family: 'm5_tts', task: 'clon', path: M('tts/m5-tts-50m-voiceclone-q8_0.gguf') },
    body: (t, l, ref) => ({ input: t, language: l, voice_ref: ref.path, reference_text: ref.text }),
  },
};
export async function speak(srv, id, body, seed = 7) {
  const t0 = performance.now();
  const r = await fetch(srv.base + '/v1/audio/speech', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: id, response_format: 'pcm', stream_format: 'sse', seed, ...body }),
  });
  if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 500));
  let buf = '',
    ttfa = 0,
    meta;
  const parts = [];
  const dec = new TextDecoder();
  for await (const c of r.body) {
    buf += dec.decode(c, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, '');
      buf = buf.slice(i + 2);
      if (line === '[DONE]' || !line.startsWith('{')) continue;
      const e = JSON.parse(line);
      if (e.error || e.type === 'error') throw new Error(line.slice(0, 400));
      if (e.audio || e.delta) {
        if (!ttfa) {
          ttfa = performance.now() - t0;
          meta = e;
        }
        parts.push(Buffer.from(e.audio || e.delta, 'base64'));
      } else meta = { ...meta, ...e };
    }
  }
  return { pcm: Buffer.concat(parts), ttfa, total: performance.now() - t0, meta, chunks: parts.length };
}
if (process.argv[1].endsWith('tts.mjs')) {
  const spk = new sherpa.SpeakerEmbeddingExtractor({
    model: path.join(LAB, 'models/spk/spk.onnx'),
    numThreads: 4,
    provider: 'cpu',
  });
  const emb = f32 => {
    const s = spk.createStream();
    s.acceptWaveform({ samples: f32, sampleRate: 16000 });
    s.inputFinished();
    return spk.compute(s, false);
  };
  const cos = (a, b) => {
    let d = 0,
      x = 0,
      y = 0;
    for (let i = 0; i < a.length; i++) {
      d += a[i] * b[i];
      x += a[i] ** 2;
      y += b[i] ** 2;
    }
    return d / Math.sqrt(x * y);
  };
  const asr = await audioServer({
    backend: 'vulkan',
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
  const all = Object.fromEntries(Object.entries(SETS).map(([l, s]) => [l, fleurs(s, 400)]));
  const refs = {};
  const gens = {};
  for (const l in SETS)
    refs[l] = [...['FEMALE', 'MALE'].map(g => all[l].filter(u => u.gender?.trim() === g && u.dur > 7 && u.dur < 13)[1])]
      .filter(Boolean)
      .slice(0, PER)
      .map(u => ({ ...u, path: u.file.replaceAll('\\', '/'), text: u.raw, f32: decodeAudio(u.file) }));
  const base = { same: [], diff: [] };
  const list = Object.values(refs).flat();
  for (const r of list) {
    r.emb = emb(r.f32);
    const h = r.f32.length >> 1;
    base.same.push(cos(emb(r.f32.slice(0, h)), emb(r.f32.slice(h))));
  }
  for (const a of list) for (const b of list) if (a !== b) base.diff.push(cos(a.emb, b.emb));
  console.log(
    'baseline: same speaker halves',
    mean(base.same).toFixed(3),
    '| different speakers',
    mean(base.diff).toFixed(3),
    'max',
    Math.max(...base.diff).toFixed(3),
    '| refs',
    list.length,
  );
  const texts = Object.fromEntries(
    Object.keys(SETS).map(l => [
      l,
      all[l]
        .filter(u => u.dur > 4 && u.dur < 9 && !/[0-9()]/.test(u.raw))
        .slice(0, 3)
        .map(u => u.raw),
    ]),
  );
  const out = [];
  fs.mkdirSync(path.join(LAB, 'out/tts'), { recursive: true });
  for (const [id, m] of Object.entries(TTS)) {
    if (only && !only.split(',').some(o => id.includes(o))) continue;
    const g0 = gpuMem();
    let srv;
    try {
      srv = await audioServer({ backend, models: [{ id, mode: 'streaming', ...m.cfg }] });
      if (m.pre)
        for (const r of list) {
          const t = performance.now();
          const x = await (
            await fetch(srv.base + '/v1/tasks/run', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                model: id,
                request: { voice_ref: r.path, options: { encode_reference_only: 'true' } },
              }),
            })
          ).json();
          r.npy = path.join(LAB, 'out/tts', path.basename(r.file) + '.npy').replaceAll('\\', '/');
          const a = x.artifacts?.[0];
          if (!a) throw new Error(JSON.stringify(x).slice(0, 400));
          fs.writeFileSync(r.npy, Buffer.from(a.payload, 'base64'));
          console.log('   encode', (performance.now() - t) | 0, 'ms', a.id, a.payload.length);
        }
      for (let i = 0; i < 2; i++) await speak(srv, id, m.body(texts.en[0], 'en', refs.zh[0]));
      for (const tl in SETS) {
        const ttfa = [],
          rtf = [],
          sim = [],
          rank = [];
        let err = 0,
          tot = 0,
          ex;
        for (const sl in SETS) {
          if (sl === tl) continue;
          for (const ref of refs[sl])
            for (const text of texts[tl].slice(0, 2)) {
              const g = await speak(srv, id, m.body(text, tl, ref));
              const rate = g.meta.sample_rate || m.rate,
                ch = m.ch || 1;
              const i16 = new Int16Array(g.pcm.buffer.slice(g.pcm.byteOffset, g.pcm.byteOffset + (g.pcm.length & ~1)));
              const mono = new Float32Array((i16.length / ch) | 0);
              for (let i = 0; i < mono.length; i++) mono[i] = i16[i * ch] / 32768;
              const wav = wavPcm16(mono, rate);
              const f = path.join(
                LAB,
                'out/tts',
                `${id}_${sl}${ref.gender.trim()[0]}_to_${tl}_${texts[tl].indexOf(text)}.wav`,
              );
              fs.writeFileSync(f, wav);
              ex ??= { rate, ch, chunks: g.chunks };
              const d = mono.length / rate;
              ttfa.push(g.ttfa);
              rtf.push(g.total / 1000 / d);
              const e = emb(decodeAudio(f));
              sim.push(cos(e, ref.emb));
              rank.push(list.every(o => o === ref || cos(e, o.emb) < cos(e, ref.emb)) ? 1 : 0);
              const h = units((await transcribe(asr, 'asr', wav, { language: tl })).text, tl),
                rr = units(text, tl);
              err += editDistance(rr, h);
              tot += rr.length;
            }
        }
        const row = {
          model: id,
          backend,
          to: tl,
          n: sim.length,
          cer: +((100 * err) / tot).toFixed(1),
          sim: +mean(sim).toFixed(3),
          idTop1: +mean(rank).toFixed(2),
          ttfa50: Math.round(quant(ttfa, 0.5)),
          ttfa95: Math.round(quant(ttfa, 0.95)),
          rtf: +mean(rtf).toFixed(3),
          ...ex,
        };
        out.push(row);
        console.log(JSON.stringify(row));
      }
      console.log('   mem gpu+', gpuMem() - g0, 'rss', rssMB(srv.proc.pid));
    } catch (e) {
      console.log(id, 'ERROR', e.message.slice(0, 600));
    } finally {
      await srv?.stop();
    }
  }
  fs.writeFileSync(
    path.join(LAB, 'out', `tts-${backend}${only ? '-' + only.replaceAll(',', '_') : ''}.json`),
    JSON.stringify({ base: { same: mean(base.same), diff: mean(base.diff) }, out }, null, 1),
  );
  await asr.stop();
}
