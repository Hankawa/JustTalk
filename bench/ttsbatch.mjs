// How many voices can one voice server make at once? The program's own tts-server and model, several sentences sent together, for different
// --max-batch values. Reports, for each case, the audio made per second of wall time (above 1 per voice means every listener is served in time)
// and how long the first sound of each sentence takes.
//   node bench/ttsbatch.mjs [--batches=1,3,6] [--loads=1,3,6,12]
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
const ROOT = path.resolve(import.meta.dirname, '..'),
  M = f => path.join(ROOT, '.lab/appmodels', f),
  arg = (n, d) => (process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d).split(',').map(Number),
  batches = arg('batches', '1,3,6'),
  loads = arg('loads', '1,3,6,12'),
  sleep = ms => new Promise(r => setTimeout(r, ms));
// about 3.5 s of speech each, in the languages of the capacity experiment
const LINES = [
  ['English', 'I think we should meet again next week and talk about it.'],
  ['Japanese', '来週また会って、そのことについて話しましょう。'],
  ['Korean', '다음 주에 다시 만나서 그 이야기를 해요.'],
  ['Russian', 'Давай встретимся на следующей неделе и обсудим это.'],
  ['Spanish', 'Creo que deberíamos vernos la próxima semana y hablarlo.'],
  ['German', 'Lass uns nächste Woche wieder treffen und darüber reden.'],
  ['French', 'On devrait se revoir la semaine prochaine pour en parler.'],
  ['Chinese', '我们下周再见面，好好聊聊这件事吧。'],
];
const port = 18300,
  token = randomBytes(8).toString('hex');
async function speak([language, input]) {
  const t0 = performance.now();
  const r = await fetch(`http://127.0.0.1:${port}/v1/audio/speech`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ input, language, response_format: 'pcm', seed: 7, max_new_tokens: 200 }),
  });
  let first = 0,
    bytes = 0;
  for await (const c of r.body) {
    if (!first) first = performance.now() - t0;
    bytes += c.length;
  }
  return { first, sec: bytes / 2 / 24000, done: performance.now() - t0 };
}
const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
for (const b of batches) {
  const p = spawn(
    path.join(ROOT, 'resources/native/llama/tts-server.exe'),
    [
      '--model',
      M('qwen-talker-0.6b-base-Q8_0.gguf'),
      '--codec',
      M('qwen-tokenizer-12hz-Q8_0.gguf'),
      '--port',
      String(port),
      '--device',
      'Vulkan0',
      '--max-batch',
      String(b),
    ],
    {
      cwd: path.join(ROOT, 'resources/native/llama'),
      env: { ...process.env, GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM: '1', JUSTTALK_TOKEN: token, LLAMA_API_KEY: token },
      stdio: 'ignore',
    },
  );
  for (let i = 0; i < 120; i++) {
    try {
      await speak(LINES[0]);
      break;
    } catch {
      await sleep(1000);
    }
  }
  await speak(LINES[1]); // warm
  for (const n of loads) {
    const t0 = performance.now(),
      r = await Promise.all(Array.from({ length: n }, (_, i) => speak(LINES[i % LINES.length]))),
      wall = (performance.now() - t0) / 1000,
      audio = r.reduce((a, x) => a + x.sec, 0);
    console.log(
      `batch ${b}, ${String(n).padStart(2)} at once: ${(audio / wall).toFixed(2)} s of voice per second, first sound median ${Math.round(med(r.map(x => x.first)))} ms, slowest ${Math.round(Math.max(...r.map(x => x.first)))} ms, all done in ${wall.toFixed(1)} s for ${audio.toFixed(1)} s of voice`,
    );
  }
  p.kill();
  await sleep(2000);
}
