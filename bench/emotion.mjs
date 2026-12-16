// Does expression survive translation? Compares four ways of conditioning the cloned voice on the CURRENT utterance.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { audioServer, transcribe, editDistance, mean, M, LAB, wavPcm16, decodeAudio } from './lib.mjs';
import { ttsServer, regVoice, say, spkModel, cos, U, QL } from './qtts.mjs';
import { request } from './http.mjs';
import { prosody, corr } from './prosody.mjs';
const D = path.join(LAB, 'data/ravdess/wav'),
  O = path.join(LAB, 'out/emotion');
fs.mkdirSync(O, { recursive: true });
const all = fs.readdirSync(D).filter(f => f.includes('_speech_'));
const emb = spkModel();
const srv = await ttsServer({ backend: 'vulkan' });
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
    {
      id: 'sv',
      family: 'sense_asr',
      task: 'asr',
      mode: 'offline',
      path: M('asr/sensevoice-small-q8.gguf'),
      default_request_options: { audio_chunk_mode: 'none', keep_tags: 'true' },
    },
  ],
});
const codec = a =>
  execFileSync(
    path.join(LAB, 'rt/llama-vulkan/qwen-codec.exe'),
    [
      '--model',
      M('qtts/qwen-tokenizer-12hz-Q8_0.gguf'),
      '--talker',
      M('qtts/qwen-talker-0.6b-base-Q8_0.gguf'),
      '-i',
      a,
    ],
    { cwd: path.join(LAB, 'rt/llama-vulkan'), stdio: 'pipe' },
  );
const reg = async (name, spk, rvq, ref_text) => {
  const r = await request(srv.base + '/v1/audio/voices', {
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
const tag = async wav =>
  ((await transcribe(asr, 'sv', wav)).text.match(
    /<\|(HAPPY|SAD|ANGRY|NEUTRAL|FEARFUL|SURPRISED|DISGUSTED|EMO_UNKNOWN)\|>/,
  ) || [])[1];
const TX = {
  'Dogs-are-sitting-by-the-door': {
    en: 'Dogs are sitting by the door.',
    zh: '狗狗们正坐在门口呢。',
    ja: '犬たちがドアのそばに座っているよ。',
  },
  'Kids-are-talking-by-the-door': {
    en: 'Kids are talking by the door.',
    zh: '孩子们正在门口说话呢。',
    ja: '子供たちがドアのそばで話しているよ。',
  },
};
const ANCHOR = {
  zh: '你好，很高兴认识你。今天我们随便聊聊吧，最近过得怎么样？',
  ja: 'こんにちは、はじめまして。今日は気軽にお話ししましょう。最近はどうですか？',
};
const EMO = ['happy', 'sad', 'angry', 'fearful'];
const res = {};
const srcTag = {};
const actors = [...new Set(all.map(f => f.match(/repetition_(\d+)_/)[1]))].slice(0, 6);
for (const a of actors) {
  const pick = (e, i) => all.find(f => f.includes(`speech_${e}_${i}`) && f.includes(`repetition_${a}_`));
  const nf = pick('neutral', 'normal');
  if (!nf) continue;
  const get = f => {
    const x = decodeAudio(path.join(D, f), 24000);
    let s = 0,
      e = x.length;
    while (s < e && Math.abs(x[s]) < 0.01) s++;
    while (e > s && Math.abs(x[e - 1]) < 0.01) e--;
    return x.slice(Math.max(0, s - 2400), e + 2400);
  };
  const neu = get(nf);
  const nw = path.join(O, a + '-neutral.wav');
  fs.writeFileSync(nw, wavPcm16(neu, 24000));
  codec(nw);
  const n16 = decodeAudio(nw),
    ne = emb(n16),
    np = prosody(n16);
  await regVoice(srv, 'n', fs.readFileSync(nw), '');
  for (const l of ['zh', 'ja']) {
    let best;
    for (let k = 0; k < 3; k++) {
      const g = await say(srv, ANCHOR[l], QL[l], 'n', { seed: 100 + k, max_new_tokens: 160 });
      const f = path.join(O, `${a}-anchor-${l}-${k}.wav`);
      fs.writeFileSync(f, wavPcm16(g.f32, 24000));
      const c = cos(emb(decodeAudio(f)), ne);
      if (!best || c > best.c) best = { c, f };
    }
    codec(best.f);
    const rvq = best.f.replace('.wav', '.rvq');
    await reg('static', nw.replace('.wav', '.spk'), rvq, ANCHOR[l]);
    for (const e of ['neutral', ...EMO]) {
      const f = e === 'neutral' ? nf : pick(e, 'strong');
      if (!f) continue;
      const st = Object.keys(TX).find(k => f.includes(k));
      const cw = path.join(O, `${a}-${e}.wav`);
      fs.writeFileSync(cw, wavPcm16(get(f), 24000));
      if (!fs.existsSync(cw.replace('.wav', '.spk'))) codec(cw);
      const s16 = decodeAudio(cw),
        sp = prosody(s16);
      srcTag[`${a}${e}`] ??= await tag(wavPcm16(s16, 16000));
      await reg('dyn', cw.replace('.wav', '.spk'), rvq, ANCHOR[l]);
      await regVoice(srv, 'xcur', fs.readFileSync(cw), '');
      await regVoice(srv, 'iclcur', fs.readFileSync(cw), TX[st].en);
      for (const m of ['static', 'dyn', 'xcur', 'iclcur']) {
        const g = await say(srv, TX[st][l], QL[l], m, { max_new_tokens: 100 });
        const of = path.join(O, `${a}-${e}-${l}-${m}.wav`);
        fs.writeFileSync(of, wavPcm16(g.f32, 24000));
        const o16 = decodeAudio(of),
          op = prosody(o16);
        const h = (await transcribe(asr, 'asr', wavPcm16(o16, 16000), { language: l })).text;
        const A = U(TX[st][l], l);
        (res[m] ??= []).push({
          a,
          e,
          l,
          sp,
          op,
          np,
          cer: editDistance(A, U(h, l)) / A.length,
          sim: cos(emb(o16), ne),
          tag: await tag(wavPcm16(o16, 16000)),
          src: srcTag[`${a}${e}`],
        });
      }
    }
  }
}
console.log(
  'source tags',
  JSON.stringify(
    Object.entries(srcTag).reduce((o, [k, v]) => {
      const e = k.replace(/\d+/, '');
      (o[e] ??= []).push(v);
      return o;
    }, {}),
  ),
);
const want = { happy: 'HAPPY', sad: 'SAD', angry: 'ANGRY', fearful: 'FEARFUL', neutral: 'NEUTRAL' };
for (const [m, r] of Object.entries(res)) {
  const rel = k =>
    corr(
      r.map(x => x.sp[k] - x.np[k]),
      r.map(x => x.op[k] - mean(r.filter(y => y.a === x.a && y.e === 'neutral' && y.l === x.l).map(y => y.op[k]))),
    );
  console.log(
    m.padEnd(7),
    'n',
    r.length,
    '| f0 r',
    rel('f0').toFixed(2),
    'range r',
    rel('range').toFixed(2),
    'loud r',
    rel('db').toFixed(2),
    'dur r',
    rel('dur').toFixed(2),
    '| tag match',
    mean(r.map(x => +(x.tag === want[x.e]))).toFixed(2),
    '| cer',
    (100 * mean(r.map(x => x.cer))).toFixed(1),
    '| sim',
    mean(r.map(x => x.sim)).toFixed(3),
  );
}
fs.writeFileSync(path.join(LAB, 'out/emotion.json'), JSON.stringify(res));
await srv.stop();
await asr.stop();
process.exit();
