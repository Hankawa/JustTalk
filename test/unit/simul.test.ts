// Simultaneous interpretation (net/simul.ts) against a stand-in translator and voice server. Invented sentences, no real speech.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Simul,
  units,
  lcp,
  isFunc,
  boundNext,
  syllables,
  simulPair,
  simulVariant,
  V21,
  type SimulStart,
} from '../../src/core/simul.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
// Chinese source, English target: every source character becomes one word, so prefixes translate consistently
const WORD: Record<string, string> = {
  我: 'I',
  们: 'all',
  明: 'tomorrow',
  天: 'day',
  下: 'in the',
  午: 'afternoon',
  三: 'three',
  点: "o'clock",
  在: 'at',
  车: 'the',
  站: 'station',
  见: 'will',
  面: 'meet',
};
const en = (zh: string) =>
  [...zh]
    .map(c => WORD[c])
    .filter(Boolean)
    .join(' ');
function rig(o: { endless?: boolean } = {}) {
  const log: { op: string; text?: string; final?: boolean; stop?: boolean }[] = [],
    played: { pcm: number; rate: number }[] = [];
  let pushed = 0,
    firstPush = 0,
    opened = 0;
  const sessions = new Map<string, { words: string[]; final: boolean; allow: number; stop: boolean; step: number }>();
  const ai = {
    prefix: async (text: string, to: string, forced: string) => {
      await sleep(5);
      const src = text.replace(/……$/, '');
      const out = en(src) + (text.endsWith('……') ? '...' : '.');
      return out.startsWith(forced.trim()) ? out : forced + out;
    },
    paced: async (r: { id: string; text: string }, onAudio: (p: Int16Array) => void) => {
      opened++;
      log.push({ op: 'open', text: r.text, id: r.id } as any);
      const s = { words: r.text.trim().split(/\s+/), final: false, allow: 8, stop: false, step: 0 };
      sessions.set(r.id, s);
      let spoken = 0,
        quiet = 0;
      // 10 ms per 80 ms frame: much faster than real time, so only the allowance keeps it near the listener
      for (;;) {
        if (s.stop) break;
        if (s.step >= s.allow) {
          await sleep(5);
          continue;
        }
        const frame = new Int16Array(1920);
        const say = spoken < s.words.length * 3;
        if (say) {
          for (let i = 0; i < frame.length; i++) frame[i] = Math.round(Math.sin(i / 7) * 6000);
          spoken++;
        } else if (s.final) quiet++;
        onAudio(frame);
        s.step++;
        if (s.final && !say && quiet > (o.endless ? 1e9 : 3)) break; // a voice that ends by itself (end of speech)
        if (s.step > 900) break;
        await sleep(10);
      }
      sessions.delete(r.id);
    },
    feed: async (id: string, f: { text?: string; final?: boolean; allow?: number; stop?: boolean }) => {
      const s = sessions.get(id);
      if (!s) return undefined;
      if (f.text) {
        s.words.push(...f.text.trim().split(/\s+/));
        log.push({ op: 'text', text: f.text, id } as any);
      }
      if (f.final) {
        s.final = true;
        log.push({ op: 'final', final: true });
      }
      if (f.stop) {
        s.stop = true;
        log.push({ op: 'stop', stop: true });
      }
      if (f.allow !== undefined) s.allow = f.allow;
      return { step: s.step, nxt: s.words.length + 2, eos: s.final ? s.words.length * 3 : -1 };
    },
  };
  const io = {
    play: (_who: string, _clip: string, pcm: Int16Array | null, _line: string, rate: number) => {
      if (!pcm) return;
      if (!firstPush) firstPush = performance.now();
      pushed += pcm.length / 24000;
      played.push({ pcm: pcm.length, rate });
    },
    backlog: () => (firstPush ? Math.max(0, pushed - (performance.now() - firstPush) / 1000) : 0),
  };
  const sim = new Simul(ai, io);
  const start = (seq = 0): SimulStart => ({
    key: `a:1:${seq}>en`,
    who: 'a',
    line: `a:1:${seq}`,
    order: 1000 + seq,
    from: 'zh',
    to: 'en',
    t0: performance.now(),
  });
  return { sim, log, played, start, opened: () => opened };
}

test('the voice starts while the sentence is still spoken, from what two translations agree on', async () => {
  const r = rig(),
    src = '我们明天下午三点在车站见面';
  for (let i = 4; i <= src.length; i++) {
    r.sim.partial(r.start(), src.slice(0, i));
    await sleep(60);
  }
  // spoken before the end of the sentence
  assert.equal(r.opened(), 1, JSON.stringify(r.log));
  const done = r.sim.finish(
    r.start(),
    src + '。',
    Promise.resolve('We will meet at the station at three tomorrow afternoon.'),
  );
  assert.equal(await done, true);
  const said = r.log
    .filter(x => x.text)
    .map(x => x.text)
    .join(' ');
  for (const w of ['tomorrow', 'afternoon', 'station', 'meet']) assert.ok(said.includes(w), said);
  assert.ok(r.log.some(x => x.final));
  assert.ok(r.played.length > 0 && r.played.every(x => x.rate === 1));
});

test('a sentence that ends before its voice started is spoken from the ordinary translation', async () => {
  const r = rig();
  const ok = await r.sim.finish(r.start(), '我们见面。', Promise.resolve('Let us meet.'));
  assert.equal(ok, true);
  assert.equal(r.log[0].op, 'open');
  assert.equal(r.log[0].text, 'Let us meet.');
});

test('a voice that does not end by itself is stopped at a silence once its text was read', async () => {
  const r = rig({ endless: true });
  const ok = await r.sim.finish(
    r.start(),
    '我们明天见面。',
    Promise.resolve('We will meet tomorrow, all of us, at the station.'),
  );
  assert.equal(ok, true);
  assert.ok(r.log.some(x => x.stop));
});

test('a dropped sentence stops its voice and resolves', async () => {
  const r = rig({ endless: true }),
    src = '我们明天下午三点在车站';
  for (let i = 4; i <= src.length; i++) {
    r.sim.partial(r.start(), src.slice(0, i));
    await sleep(60);
  }
  const done = r.sim.finish(r.start(), src, new Promise<string>(() => {}));
  await sleep(200);
  r.sim.cancel(k => k.startsWith('a:1:0>'));
  assert.equal(typeof (await done), 'boolean');
  await sleep(150);
  assert.ok(r.log.some(x => x.stop) || r.opened() === 0);
});

test('sentences of one person are voiced in their order, one at a time', async () => {
  const r = rig();
  const second = r.sim.finish(r.start(1), '车站见面。', Promise.resolve('Meet at the station.'));
  const first = r.sim.finish(r.start(0), '我们明天见面。', Promise.resolve('We meet tomorrow.'));
  await Promise.all([first, second]);
  const opens = r.log.filter(x => x.op === 'open').map(x => x.text);
  assert.deepEqual(opens, ['We meet tomorrow.', 'Meet at the station.']);
});

test('text helpers follow the lab', () => {
  assert.deepEqual(units('Come on, let us go.', 'en'), ['Come ', 'on, ', 'let ', 'us ', 'go.']);
  assert.equal(units('我们明天见面，好吗？', 'zh').join(''), '我们明天见面，好吗？');
  assert.ok(units('我们明天见面，好吗？', 'zh').every(u => !/^[，？]/.test(u)));
  assert.equal(lcp(['a ', 'b ', 'c'], ['a', 'b,', 'd']), 2);
  assert.ok(isFunc('the ', 'en') && !isFunc('station ', 'en') && isFunc('我们', 'zh'));
  assert.ok(boundNext('了', 'zh') && boundNext('は', 'ja') && !boundNext('駅', 'ja'));
  assert.equal(syllables('station', 'en'), 2);
  assert.equal(syllables('我们见面', 'zh'), 4);
  assert.ok(simulPair('zh', 'en') && simulPair('ja', 'zh') && !simulPair('zh', 'zh') && !simulPair('ko', 'zh'));
  assert.equal(simulVariant('zh'), 'zhen');
  assert.equal(simulVariant('ja'), 'ml');
  assert.equal(simulVariant('ko'), undefined);
});

test('two lines of one utterance: the second continues after what the first said, nothing twice', async () => {
  const r = rig(),
    chain = 'a:1>en',
    one = { ...r.start(0), chain },
    two = { ...r.start(1), chain },
    src = '我们明天下午三点在车站见面';
  // the first line's captions run past the point where the recogniser will cut it (the speaker went on)
  for (let i = 4; i <= src.length; i++) {
    r.sim.partial(one, src.slice(0, i));
    await sleep(80);
  }
  const first = r.sim.finish(one, src.slice(0, 7), Promise.resolve('We tomorrow afternoon three.'));
  for (let i = 1; i <= src.length - 7; i++) {
    r.sim.partial(two, src.slice(7, 7 + i));
    await sleep(60);
  }
  const second = r.sim.finish(two, src.slice(7), Promise.resolve('At the station we meet.'));
  await Promise.all([first, second]);
  const words = r.log
    .filter(x => x.text)
    .flatMap(x => x.text!.replace(/[.,]/g, ' ').trim().split(/\s+/))
    .filter(w => w && w !== 'the' && w !== 'in');
  assert.deepEqual(
    words.filter((w, i) => words.indexOf(w) !== i),
    [],
    'no word said twice: ' + JSON.stringify(r.log),
  );
  for (const w of ['station', 'meet']) assert.ok(words.includes(w), words.join(' '));
});

test('a long utterance: each line continues after the one before it, not after the whole monologue', async () => {
  const r = rig(),
    chain = 'a:1>en',
    lines = ['我们明天', '下午三点', '在车站', '见面'],
    asked: string[] = [],
    ai = (r.sim as any).ai,
    prefix = ai.prefix;
  ai.prefix = (text: string, ...rest: unknown[]) => (asked.push(text), prefix(text, ...rest));
  const done: Promise<boolean>[] = [];
  for (const [i, src] of lines.entries()) {
    const s = { ...r.start(i), chain };
    for (let k = 1; k <= src.length; k++) {
      r.sim.partial(s, src.slice(0, k));
      await sleep(60);
    }
    done.push(r.sim.finish(s, src, Promise.resolve(en(src) + '.')));
    await sleep(40);
  }
  await Promise.all(done);
  const last = asked.filter(x => x.includes('见'));
  assert.ok(last.length, JSON.stringify(asked));
  for (const x of last) assert.ok(!x.includes('我们') && !x.includes('下午'), 'context of the last line: ' + x);
});

test("one person's unfinished sentence does not hold up another's", async () => {
  const r = rig({ endless: true });
  r.sim.partial({ ...r.start(0), key: 'a:1:0>en', who: 'a' }, '我们');
  const b = r.sim.finish(
    { ...r.start(0), key: 'b:1:0>en', who: 'b', line: 'b:1:0' },
    '车站见面。',
    Promise.resolve('Meet at the station.'),
  );
  assert.equal(await b, true);
  assert.equal(r.log[0].text, 'Meet at the station.');
  r.sim.cancel(() => true);
});

test('a sentence that never ends still gets a voice that ends', async () => {
  const r = rig({ endless: true }),
    idle = V21.idle;
  V21.idle = 1;
  try {
    const src = '我们明天下午三点在车站';
    for (let i = 4; i <= src.length; i++) {
      r.sim.partial(r.start(), src.slice(0, i));
      await sleep(60);
    }
    // no end ever comes: the voice speaks what was committed, then ends
    for (let t = Date.now(); Date.now() - t < 8000 && !r.log.some(x => x.final);) await sleep(100);
    assert.ok(
      r.log.some(x => x.final),
      JSON.stringify(r.log),
    );
  } finally {
    V21.idle = idle;
    r.sim.cancel(() => true);
  }
});
