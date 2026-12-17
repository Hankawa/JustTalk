// What the paid service would cost in ordinary situations, at list prices. How much people say and how long their sentences are comes from real dialogue;
// prompts, token estimates and prices are the ones the gateway uses. No provider is called.
//   node --experimental-strip-types bench/cost.ts
import fs from 'node:fs';
import path from 'node:path';
import { prompt } from '../server/cloud/chat.ts';
import { cost, PRICES, tokens } from '../server/cloud/prices.ts';

const dir = '.lab/data/conv/mdzh',
  said: { sec: number; text: string }[] = [];
let length = 0;
for (const f of fs.readdirSync(dir).filter(f => /^A.*txt$/.test(f))) {
  let end = 0;
  for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    const m = l.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+\S+\s*(.*)/);
    if (!m || m[3] === '0') continue;
    const text = m[4].replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;
    said.push({ sec: +m[2] - +m[1], text });
    end = Math.max(end, +m[2]);
  }
  length += end;
}
const sum = (f: (s: { sec: number; text: string }) => number) => said.reduce((n, s) => n + f(s), 0),
  speech = sum(s => s.sec),
  minutes = length / 60,
  per = said.length / minutes;
console.log(
  minutes.toFixed(0) + ' min of real two-person talk:',
  ((speech / length) * 100).toFixed(0) + ' % speech,',
  per.toFixed(1) + ' sentences a minute,',
  (speech / said.length).toFixed(1) + ' s and',
  (sum(s => s.text.length) / said.length).toFixed(0) + ' characters each',
);

// measured with test/e2e/cloud.mjs: pauses in and after a sentence are sent too, and some sentences are translated once before they are final
const SENT = 1.3,
  TWICE = 1.5;
/** dollars for one average sentence */
function sentence(ear: string, mind: string, mouth: string) {
  const notes = ['Friends who play VRChat on weekends.'],
    terms: [string, string][] = [['小鱼', 'Xiaoyu']];
  return {
    hear: sum(s => cost(ear, s.sec * SENT * PRICES[ear].perSec!, tokens(s.text))) / said.length,
    write:
      sum(s => {
        const before = { who: 'A', text: s.text },
          q = prompt({ text: s.text, to: 'en', context: [before, before], terms, notes });
        return TWICE * cost(mind, tokens(q.system + q.user) + 20, tokens(s.text) * 1.1);
      }) / said.length,
    speak: sum(s => cost(mouth, tokens(s.text) * 1.1 + 20, s.sec * 1.05 * PRICES[mouth].perSec!)) / said.length,
  };
}
const STACKS: [string, string, string, string][] = [
  ['Alibaba Beijing', 'qwen-audio-3.1-asr-flash-streaming', 'qwen3.8-flash', 'qwen-audio-3.1-tts-flash'],
  ['Alibaba Singapore', 'qwen-audio-3.1-asr-flash-streaming:sg', 'qwen3.8-flash:sg', 'qwen-audio-3.1-tts-flash:sg'],
  ['Soniox and a small model', 'stt-rt-v6', 'gpt-6-luna', 'tts-rt-v2'],
];
/** `talk`: how lively, compared with the recordings; `dubs`: how many listeners need each sentence in another language. Everybody's own client asks for
 *  the voice, so two listeners of one language are two voices. */
const SCENES = [
  { name: 'two browsers, 10 minutes', min: 10, talk: 1, dubs: 1 },
  { name: 'two browsers, 2 hours', min: 120, talk: 1, dubs: 1 },
  { name: 'two browsers, 2 hours, half as lively', min: 120, talk: 0.5, dubs: 1 },
  { name: 'four browsers, four languages, 1 hour', min: 60, talk: 1.15, dubs: 3 },
  { name: 'eight browsers, three languages, 2 hours', min: 120, talk: 1.25, dubs: 5.25 },
];
for (const [name, ear, mind, mouth] of STACKS) {
  const s = sentence(ear, mind, mouth),
    all = s.hear + s.write + s.speak,
    pct = (x: number) => ((100 * x) / all).toFixed(0) + ' %';
  console.log('');
  console.log(
    name + ':',
    '$' + ((all * said.length) / (speech / 60)).toFixed(4),
    'per minute of speech (hearing',
    pct(s.hear) + ', translating',
    pct(s.write) + ', speaking',
    pct(s.speak) + ')',
  );
  for (const c of SCENES) {
    const usd = per * c.min * c.talk * (s.hear + c.dubs * (s.write + s.speak));
    console.log('  ' + c.name.padEnd(44), '$' + usd.toFixed(usd < 0.1 ? 3 : 2));
  }
}
