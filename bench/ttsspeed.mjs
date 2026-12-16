// Real-time capability of the chosen TTS per backend / quantisation (voice = target-language anchor, ~3.5 s text).
import { wavPcm16, decodeAudio, quant, mean, LAB, rssMB } from './lib.mjs';
import { ttsServer, regVoice, say, CONV, QL } from './qtts.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { waitHttp, M } from './lib.mjs';
const A = path.join(LAB, 'out/anchor');
const ANCHOR_EN = "Hi, it's nice to meet you. Let's just have a relaxed chat today. How have you been lately?";
for (const [backend, dev, talker] of [
  ['cuda', 'CUDA0', 'Q8_0'],
  ['cuda', 'CUDA0', 'Q4_K_M'],
  ['vulkan', 'Vulkan0', 'Q8_0'],
  ['vulkan', 'Vulkan0', 'Q4_K_M'],
  ['vulkan', 'Vulkan1', 'Q4_K_M'],
  ['cpu', 'CPU', 'Q8_0'],
  ['cpu', 'CPU', 'Q4_K_M'],
]) {
  const dir = path.join(LAB, 'rt/llama-' + backend);
  const p = spawn(
    path.join(dir, 'tts-server.exe'),
    [
      '--model',
      M(`qtts/qwen-talker-0.6b-base-${talker}.gguf`),
      '--codec',
      M('qtts/qwen-tokenizer-12hz-Q8_0.gguf'),
      '--port',
      '18071',
      '--device',
      dev,
    ],
    { cwd: dir, stdio: 'ignore', windowsHide: true },
  );
  const srv = { base: 'http://127.0.0.1:18071' };
  try {
    await waitHttp(srv.base + '/health', p);
    const en = await regVoice(srv, 'a', fs.readFileSync(path.join(A, 'zhf-en.wav')), ANCHOR_EN);
    await say(srv, 'Warm up.', 'English', 'a');
    const tf = [],
      rtf = [],
      st = [];
    for (let k = 0; k < 2; k++)
      for (const x of CONV.en) {
        const g = await say(srv, x, 'English', 'a', { max_new_tokens: 120, seed: k });
        tf.push(g.ttfa);
        rtf.push(g.total / 1000 / g.dur);
        st.push(g.underrun);
      }
    console.log(
      dev,
      talker,
      'enrol',
      en | 0,
      'ms | ttfa p50',
      quant(tf, 0.5) | 0,
      'max',
      Math.max(...tf) | 0,
      '| rtf',
      mean(rtf).toFixed(2),
      '| stall max',
      Math.max(...st) | 0,
      'ms | rss',
      rssMB(p.pid),
    );
  } catch (e) {
    console.log(dev, talker, 'ERR', e.message, p.exitCode);
  }
  await new Promise(r => {
    if (p.exitCode !== null) return r();
    p.once('exit', r);
    p.kill();
  });
}
process.exit();
