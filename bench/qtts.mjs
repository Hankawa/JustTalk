// Qwen3-TTS (qwentts.cpp) cross-lingual cloning: ICL vs x-vector, per backend/quant. Adds reading-based CER for Japanese.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
  waitHttp,
} from './lib.mjs';
import { request as hreq } from './http.mjs';
const require = createRequire(import.meta.url);
const sherpa = require('sherpa-onnx-node');
const kuromoji = require('kuromoji');
const tok = await new Promise((r, j) =>
  kuromoji
    .builder({ dicPath: path.join(path.dirname(require.resolve('kuromoji/package.json')), 'dict') })
    .build((e, t) => (e ? j(e) : r(t))),
);
export const reading = s =>
  tok
    .tokenize(s.normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu, ''))
    .map(t => (t.reading && t.reading !== '*' ? t.reading : t.surface_form))
    .join('')
    .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/ヅ/g, 'ズ')
    .replace(/ヲ/g, 'オ');
export const U = (s, l) => (l === 'ja' ? [...reading(s)] : units(s, l));
export const SETS = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
export const QL = { zh: 'Chinese', ja: 'Japanese', ko: 'Korean', en: 'English' };
export const CONV = {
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
export async function ttsServer({ backend, talker = 'Q8_0', port = 18070, args = [] }) {
  const dir = path.join(LAB, 'rt', 'llama-' + backend);
  const log = fs.openSync(path.join(LAB, `tts-${port}.log`), 'w');
  const dev = { cuda: 'CUDA0', vulkan: 'Vulkan0', cpu: 'CPU' }[backend];
  const p = spawn(
    path.join(dir, 'tts-server.exe'),
    [
      '--model',
      M(`qtts/qwen-talker-0.6b-base-${talker}.gguf`),
      '--codec',
      M('qtts/qwen-tokenizer-12hz-Q8_0.gguf'),
      '--port',
      String(port),
      '--device',
      dev,
      ...args,
    ],
    { cwd: dir, stdio: ['ignore', log, log], windowsHide: true },
  );
  p.on('exit', (c, s) => {
    if (!p.killedByUs) console.log('!! tts exited code', c, s);
  });
  await waitHttp(`http://127.0.0.1:${port}/health`, p);
  return {
    proc: p,
    base: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise(r => {
        p.killedByUs = true;
        p.once('exit', r);
        p.kill();
      }),
  };
}
export async function regVoice(srv, name, wav24, ref_text) {
  const t = performance.now();
  const r = await hreq(srv.base + '/v1/audio/voices', {
    method: 'POST',
    body: JSON.stringify({ name, ref_text: ref_text || undefined, wav_b64: wav24.toString('base64') }),
  });
  if (!r.ok) throw new Error(await r.text());
  return performance.now() - t;
}
export async function say(srv, input, language, voice, o = {}) {
  const t0 = performance.now();
  const r = await hreq(srv.base + '/v1/audio/speech', {
    method: 'POST',
    body: JSON.stringify({ input, language, voice, response_format: 'pcm', seed: 7, ...o }),
  });
  if (!r.ok) throw new Error(await r.text());
  let ttfa = 0;
  const parts = [];
  const gaps = [];
  let n = 0,
    worst = 0;
  for await (const c of r.body) {
    const t = performance.now() - t0;
    if (!ttfa) ttfa = t;
    else worst = Math.max(worst, t - ttfa - n / 48);
    parts.push(Buffer.from(c));
    n += c.length;
  }
  const b = Buffer.concat(parts);
  const i16 = new Int16Array(b.buffer, b.byteOffset, b.length >> 1);
  return {
    f32: Float32Array.from(i16, v => v / 32768),
    ttfa,
    total: performance.now() - t0,
    dur: i16.length / 24000,
    underrun: worst,
  };
}
export function spkModel() {
  const x = new sherpa.SpeakerEmbeddingExtractor({
    model: path.join(LAB, 'models/spk/spk.onnx'),
    numThreads: 4,
    provider: 'cpu',
  });
  return f32 => {
    const s = x.createStream();
    s.acceptWaveform({ samples: f32, sampleRate: 16000 });
    s.inputFinished();
    return x.compute(s, false);
  };
}
export const cos = (a, b) => {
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
if (process.argv[1].endsWith('qtts.mjs')) {
  const [, , backend = 'cuda', talker = 'Q8_0', modes = 'icl,xvec', NT = '4'] = process.argv;
  const emb = spkModel();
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
  const g0 = gpuMem();
  const srv = await ttsServer({ backend, talker });
  const refs = [];
  for (const l in SETS)
    for (const g of ['FEMALE', 'MALE']) {
      const u = fleurs(SETS[l], 400).filter(u => u.gender?.trim() === g && u.dur > 7 && u.dur < 13)[1];
      if (!u) continue;
      const wav = wavPcm16(decodeAudio(u.file, 24000), 24000);
      const r = { l, g, u, emb: emb(decodeAudio(u.file)), name: `${l}${g[0]}`.toLowerCase() };
      r.ms = await regVoice(srv, r.name + '-icl', wav, u.raw);
      await regVoice(srv, r.name + '-xvec', wav, '');
      refs.push(r);
    }
  console.log(backend, talker, 'voice enrol ms', refs.map(r => r.ms | 0).join());
  await say(srv, 'warm up please', 'English', refs[0].name + '-xvec');
  fs.mkdirSync(path.join(LAB, 'out/qtts'), { recursive: true });
  const out = [];
  for (const mode of modes.split(','))
    for (const tl in SETS) {
      const texts = [
        ...fleurs(SETS[tl], 400)
          .filter(u => u.dur > 4 && u.dur < 9 && !/[0-9()]/.test(u.raw))
          .slice(0, 2)
          .map(u => u.raw),
        ...CONV[tl],
      ].slice(0, +NT);
      let e = 0,
        t = 0;
      const ttfa = [],
        rtf = [],
        sim = [],
        top = [],
        und = [];
      const bad = [];
      for (const r of refs)
        if (r.l !== tl)
          for (const [i, x] of texts.entries()) {
            const g = await say(srv, x, QL[tl], `${r.name}-${mode}`);
            const wav = wavPcm16(g.f32, 24000);
            const f = path.join(LAB, 'out/qtts', `${mode}_${r.name}_to_${tl}_${i}.wav`);
            fs.writeFileSync(f, wav);
            ttfa.push(g.ttfa);
            rtf.push(g.total / 1000 / g.dur);
            und.push(g.underrun);
            const v = emb(decodeAudio(f));
            if (g.dur > 2.5) {
              sim.push(cos(v, r.emb));
              top.push(+refs.every(o => o === r || cos(v, o.emb) < cos(v, r.emb)));
            }
            const h = (await transcribe(asr, 'asr', wav, { language: tl })).text;
            const a = U(x, tl),
              b = U(h, tl),
              d = editDistance(a, b);
            e += d;
            t += a.length;
            if (d / a.length > 0.25) bad.push(`${r.name} ${g.dur.toFixed(1)}s ${x.slice(0, 40)} => ${h.slice(0, 60)}`);
          }
      const row = {
        mode,
        backend,
        talker,
        to: tl,
        n: ttfa.length,
        cer: +((100 * e) / t).toFixed(1),
        sim: +mean(sim).toFixed(3),
        idTop1: +mean(top).toFixed(2),
        ttfa50: quant(ttfa, 0.5) | 0,
        ttfa95: quant(ttfa, 0.95) | 0,
        rtf: +mean(rtf).toFixed(3),
        stall95: quant(und, 0.95) | 0,
      };
      out.push(row);
      console.log(JSON.stringify(row));
      bad.slice(0, 3).forEach(b => console.log('     BAD', b));
    }
  console.log('gpu+', gpuMem() - g0, 'rss', rssMB(srv.proc.pid));
  fs.writeFileSync(path.join(LAB, 'out', `qtts-${backend}-${talker}.json`), JSON.stringify(out, null, 1));
  await srv.stop();
  await asr.stop();
  process.exit();
}
