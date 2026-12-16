// Recognisers on spontaneous conversation instead of read sentences.  node bench/casual.mjs <vulkan|cpu> [model,model] [set,set]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { audioServer, transcribe, LAB, M, quant, gpuMem, waitHttp } from './lib.mjs';
import { tally } from './score.mjs';
const backend = process.argv[2] || 'vulkan',
  only = process.argv[3]?.split(','),
  sets = process.argv[4]?.split(','),
  opt = JSON.parse(process.env.OPT ?? '{}');
const ROWS = fs
  .readFileSync(path.join(LAB, 'conv/set.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map(x => JSON.parse(x))
  .filter(r => !sets || sets.includes(r.set));
const wav = r => fs.readFileSync(path.join(LAB, 'conv/wav', r.id + '.wav'));
const A = (family, p, req) => async () => {
  const s = await audioServer({
    backend,
    models: [
      { id: 'm', task: 'asr', mode: 'offline', family, path: M(p), ...(req ? { default_request_options: req } : {}) },
    ],
  });
  return { run: async r => (await transcribe(s, 'm', wav(r))).text, stop: s.stop };
};
export async function llama(model, mm, { port = 18095, args = [] } = {}) {
  const dir = path.join(LAB, 'rt', 'llama-' + backend),
    log = fs.openSync(path.join(LAB, `llama-${port}.log`), 'w');
  const p = spawn(
    path.join(dir, 'llama-server.exe'),
    [
      '-m',
      M(model),
      '--mmproj',
      M(mm),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-c',
      '1024',
      '-np',
      '1',
      '-t',
      '8',
      '--no-webui',
      ...(backend === 'cpu' ? ['-ngl', '0', '--device', 'none', '--no-mmproj-offload'] : ['-ngl', '99']),
      ...args,
    ],
    { cwd: dir, stdio: ['ignore', log, log], windowsHide: true },
  );
  await waitHttp(`http://127.0.0.1:${port}/health`, p);
  return {
    base: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise(r => {
        p.once('exit', r);
        p.kill();
      }),
  };
}
export async function qwen(base, buf, { context = '', lang, extra = {} } = {}) {
  const j = await (
    await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        messages: [
          { role: 'system', content: context },
          {
            role: 'user',
            content: [{ type: 'input_audio', input_audio: { data: buf.toString('base64'), format: 'wav' } }],
          },
          ...(lang ? [{ role: 'assistant', content: `language ${lang}<asr_text>` }] : []),
        ],
        temperature: 0,
        max_tokens: 256,
        cache_prompt: false,
        ...extra,
      }),
    })
  ).json();
  if (j.error) throw new Error(JSON.stringify(j.error));
  return j;
}
const Q = (a, b) => async () => {
  const s = await llama(a, b);
  return {
    run: async r => {
      const m = (await qwen(s.base, wav(r), opt)).choices[0].message;
      return (m.content ?? '').replace(/^language \w+<asr_text>/, '');
    },
    stop: s.stop,
  };
};
const MODELS = {
  cohere: A('cohere_asr2', 'asr/cohere-transcribe-2.0-nano-q8_0.gguf'),
  sense: A('sense_asr', 'asr/sensevoice-small-q8.gguf', { audio_chunk_mode: 'none' }),
  cohereL: A('cohere_asr2', 'asr2/cohere2-q8.gguf'),
  funnano: A('fun_asr_nano', 'asr2/funnano-q8.gguf'),
  q06: Q('asr2/q06.gguf', 'asr2/q06-mm.gguf'),
  q17: Q('asr2/q17.gguf', 'asr2/q17-mm.gguf'),
  q17q4: Q('asr2/q17-Q4_K_M.gguf', 'asr2/q17-mm.gguf'),
  q17q5: Q('asr2/q17-Q5_K_M.gguf', 'asr2/q17-mm.gguf'),
  q06q4: Q('asr2/q06-Q4_K_M.gguf', 'asr2/q06-mm.gguf'),
};
if (process.argv[1].endsWith('casual.mjs'))
  for (const id of only ?? Object.keys(MODELS)) {
    const g0 = gpuMem();
    let s;
    try {
      s = await MODELS[id]();
      for (let i = 0; i < 3; i++) await s.run(ROWS[i]);
      const rows = [];
      for (const r of ROWS) {
        const t = performance.now();
        let hyp = '';
        try {
          hyp = await s.run(r);
        } catch (e) {
          if (!rows.length) throw e;
          hyp = '';
        }
        rows.push({ id: r.id, set: r.set, lang: r.lang, ref: r.text, hyp, ms: performance.now() - t, dur: r.dur });
      }
      console.log(`\n${id} (${backend}) gpu +${gpuMem() - g0} MB`);
      for (const k of [...new Set(rows.map(r => r.set))]) {
        const v = rows.filter(r => r.set === k),
          t = tally(v);
        console.log(
          `  ${k.padEnd(9)} err ${String(t.err).padStart(5)}%  meaning lost ${String(t.bad).padStart(3)}%  perfect ${String(t.clean).padStart(3)}%  p50 ${Math.round(
            quant(
              v.map(r => r.ms),
              0.5,
            ),
          )} p95 ${Math.round(
            quant(
              v.map(r => r.ms),
              0.95,
            ),
          )} ms`,
        );
      }
      fs.mkdirSync(path.join(LAB, 'conv/out'), { recursive: true });
      fs.writeFileSync(
        path.join(LAB, `conv/out/${id}${process.env.TAG ?? ''}-${backend}.json`),
        JSON.stringify(rows, null, 1),
      );
    } catch (e) {
      console.log(id, 'ERROR', e.message);
    } finally {
      await s?.stop();
    }
  }
