// ASR comparison: accuracy, language auto-detection and latency on FLEURS dev (real human speech).
import fs from 'node:fs';
import path from 'node:path';
import { audioServer, transcribe, fleurs, units, editDistance, quant, mean, M, LAB, gpuMem, rssMB } from './lib.mjs';
const backend = process.argv[2] || 'vulkan',
  N = +(process.argv[3] || 25),
  only = process.argv[4];
const LANGS = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
const MODELS = {
  'cohere2-nano-q8': { family: 'cohere_asr2', path: M('asr/cohere-transcribe-2.0-nano-q8_0.gguf') },
  'sensevoice-q8': {
    family: 'sense_asr',
    path: M('asr/sensevoice-small-q8.gguf'),
    default_request_options: { audio_chunk_mode: 'none', keep_tags: 'true' },
  },
  'qwen3-asr-0.6b-q8': { family: 'qwen3_asr', path: M('asr/qwen3-asr-0.6b-q8_0.gguf') },
  'nemotron-3.5-0.6b-q8': { family: 'nemotron_asr', path: M('asr/nemotron-3.5-asr-streaming-0.6b-q8_0.gguf') },
};
const out = [];
for (const [id, m] of Object.entries(MODELS)) {
  if (only && !id.includes(only)) continue;
  const g0 = gpuMem();
  let srv;
  try {
    srv = await audioServer({ backend, models: [{ id, task: 'asr', mode: 'offline', ...m }] });
    const warm = fs.readFileSync(fleurs('en_us', 1)[0].file);
    for (let i = 0; i < 2; i++) await transcribe(srv, id, warm);
    for (const [lang, set] of Object.entries(LANGS)) {
      let err = 0,
        tot = 0;
      const ms = [],
        rtf = [],
        detected = {};
      let sample;
      for (const u of fleurs(set, N)) {
        const r = await transcribe(srv, id, fs.readFileSync(u.file));
        const ref = units(u.raw, lang),
          hyp = units(r.text.replace(/<\|[^|]*\|>/g, ''), lang);
        err += editDistance(ref, hyp);
        tot += ref.length;
        ms.push(r.ms);
        rtf.push(r.ms / 1000 / u.dur);
        const d = r.language || r.detected_language || '?';
        detected[d] = (detected[d] || 0) + 1;
        sample ??= { ref: u.raw, hyp: r.text, keys: Object.keys(r) };
      }
      const row = {
        model: id,
        backend,
        lang,
        err: +((100 * err) / tot).toFixed(1),
        p50: Math.round(quant(ms, 0.5)),
        p95: Math.round(quant(ms, 0.95)),
        rtf: +mean(rtf).toFixed(3),
        detected,
      };
      out.push({ ...row, sample });
      console.log(JSON.stringify(row));
      console.log('   REF', sample.ref.slice(0, 90), '\n   HYP', sample.hyp.slice(0, 90), sample.keys.join());
    }
    console.log('   mem: gpu +', gpuMem() - g0, 'MB rss', rssMB(srv.proc.pid), 'MB');
  } catch (e) {
    console.log(id, 'ERROR', e.message);
  } finally {
    await srv?.stop();
  }
}
fs.mkdirSync(path.join(LAB, 'out'), { recursive: true });
fs.writeFileSync(path.join(LAB, 'out', `asr-${backend}${only ? '-' + only : ''}.json`), JSON.stringify(out, null, 1));
