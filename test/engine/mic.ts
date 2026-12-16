// Does microphone processing (noise suppression, echo cancellation, automatic gain) cost recognition accuracy? Recordings made by .lab/mic.mjs through the real client.
import fs from 'node:fs';
import path from 'node:path';
import { LAB, load24, makeEngine } from './harness.ts';
import { units, edit } from '../../bench/score.mjs';
const SRC = ['mdzh/A1012_S0004_0_G0020', 'mdzh/A1012_S0004_0_G0019', 'mdja/A0022_S0003_0_G0029'];
const e = makeEngine('auto', 'mic') as any;
await e.start(['hear']);
let busy = 0;
for (const k of ['hear', 'fast', 'accurate'])
  if (typeof e[k] === 'function') {
    const f = e[k].bind(e);
    e[k] = async (...a: any[]) => {
      busy++;
      try {
        return await f(...a);
      } finally {
        busy--;
      }
    };
  }
const tick = () => new Promise(r => setImmediate(r));
for (const [i, s] of SRC.entries()) {
  const l = i < 2 ? 'zh' : 'ja',
    refs = fs
      .readFileSync(path.join(LAB, 'data/conv', s + '.txt'), 'utf8')
      .replace(/^\uFEFF/, '')
      .split('\n')
      .map(x => x.match(/^\[([\d.]+),([\d.]+)\]\s+(\S+)\s+(\S+)\s*(.*)/))
      .filter(Boolean)
      .filter(m => m![3] !== '0' && +m![2] < 148)
      .map(m => m![5].replace(/\[[^\]]*\]/g, ''));
  const ref = units(refs.join(' '), l);
  for (const tag of ['src', 'off', 'on']) {
    let x: Float32Array;
    if (tag === 'src') x = load24(path.join(LAB, `mic/src${i}.wav`)).slice(0, 24000 * 149);
    else {
      const b = fs.readFileSync(path.join(LAB, `mic/${i}-${tag}.raw`)),
        v = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      x = Float32Array.from(v, q => q / 32768).slice(0, 24000 * 149);
    }
    const out: string[] = [],
      on = (p: any) => out.push(p.text);
    e.on('piece', on);
    e.openStream(tag, { expressive: false, langs: [l] });
    for (let k = 0; k < x.length; k += 480) {
      e.pushAudio(tag, x.slice(k, k + 480));
      do await tick();
      while (busy);
    }
    await e.flushStream(tag);
    for (let k = 0; k < 10; k++) await tick();
    e.closeStream(tag);
    e.off('piece', on);
    console.log(
      path.basename(s),
      { src: 'file directly     ', off: 'mic, processing off', on: 'mic, processing on ' }[tag],
      `error ${((100 * edit(ref, units(out.join(' '), l))) / ref.length).toFixed(1)}%  pieces ${out.length}`,
    );
    fs.writeFileSync(path.join(LAB, `mic/${i}-${tag}.txt`), out.join('\n'));
  }
}
await e.stop();
process.exit(0);
