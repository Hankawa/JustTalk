// Invented utterances, no real speech.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { Interpreter, type Line } from '../../src/net/interpreter.ts';
import { ClauseHistory, continuousHead } from '../../src/net/continuation.ts';

test('a rewritten opening needs fresh agreement, not a punctuation change or a bare link', () => {
  const h = new ClauseHistory();
  const next = (words: string, text: string) => {
    const r = { from: 'en' as const, to: 'zh' as const, src: 'The shop is closed, so ' + words, text };
    return continuousHead(h.observe(r), r);
  };
  assert.equal(next('we', '商店关门了，所以'), undefined);
  assert.equal(next('we could', '商店关门了，所以我们可以'), undefined);
  assert.equal(next('we could go', '店铺打烊了，所以我们可以去'), undefined);
  assert.equal(next('we could go home', '店铺打烊了，所以我们可以回家'), undefined);
  assert.equal(next('we could go home now', '店铺打烊了，所以现在可以回家'), '店铺打烊了，');
});
import type { Member } from '../../src/net/plan.ts';
const p = { uid: 2, seq: 0, lang: 'en' as const, text: 'The lights went out, so I' },
  part = { ...p, text: p.text + ' lit a candle' },
  final = { ...part, sec: 4, mood: 0 };
const head = '灯都灭了，',
  tail = '所以我点了蜡烛。';
function setup(remote = false, beforeAudio?: () => Promise<void>, draftText?: (s: string) => string) {
  const me = remote ? 'a' : 'b',
    voices: string[] = [],
    played: number[] = [],
    sent: number[] = [],
    lines: Line[] = [];
  let complete = head + tail;
  const a: Member = {
      id: 'a',
      connected: true,
      name: 'a',
      voiceShare: 'none',
      caps: { hear: true, translate: true, speak: true, power: 3 },
      hears: ['en'],
    },
    b: Member = {
      ...a,
      id: 'b',
      hears: ['zh'],
      caps: remote ? { hear: false, translate: false, speak: false, power: 0 } : a.caps,
    };
  const t = new Interpreter(
    me,
    {
      preview: async s => draftText?.(s) ?? head + (s === p.text ? '所以我' : '所以我点了'),
      translate: async () => complete,
      speakLocal: async (r, cb) => {
        voices.push(r.text);
        if (beforeAudio) await beforeAudio();
        cb(new Int16Array([1]));
        return { seconds: 1 };
      },
      speak: async (r, cb) => {
        voices.push(r.text);
        if (beforeAudio) await beforeAudio();
        cb(new Int16Array([2]));
        return { seconds: 1 };
      },
      cancelSpeak() {},
    },
    {
      lines: l => lines.push(l),
      send() {
        return true;
      },
      sendAudio: (_o, _h, x) => sent.push(x?.[0] ?? 0),
      play: (_w, _k, x) => played.push(x?.[0] ?? 0),
      backlog: () => 0,
      original() {},
    },
  );
  t.update(a);
  t.update(b);
  return {
    t,
    b,
    voices,
    played,
    sent,
    lines,
    change: (s: string) => (complete = s),
    async draft() {
      t.partial('a', p);
      await tick();
      t.partial('a', part);
      await tick();
    },
    async finish() {
      t.piece('a', final);
      await tick();
      t.stop();
    },
  };
}
test('sentence: old synthesis cannot finish a new session clip with the same number', async () => {
  for (const remote of [false, true]) {
    let resume!: () => void;
    const f = setup(
      remote,
      () =>
        new Promise<void>(r => {
          resume = r;
        }),
    );
    f.t.streaming = false;
    await f.draft();
    assert.deepEqual(f.voices, []);
    f.t.piece('a', final);
    await tick();
    const who = remote ? 'b' : 'a',
      m = f.t.members.get(who)!;
    f.t.leave(who);
    f.t.update(m);
    resume();
    await tick();
    assert.deepEqual(remote ? f.sent : f.played, []);
    f.t.stop();
  }
});
test('streamed first clause only once, complete final caption; sentence mode still previews', async () => {
  for (const on of [true, false]) {
    const f = setup();
    f.t.streaming = on;
    await f.draft();
    assert(f.lines.at(-1)?.preview);
    assert.deepEqual(f.voices, on ? [head] : []);
    await f.finish();
    assert.equal(f.lines.at(-1)?.out, head + tail);
    assert.deepEqual(f.voices, on ? [head, tail] : [head + tail]);
    assert.deepEqual(f.played, on ? [1, 0, 2, 0] : [2, 0]);
  }
});
test('a final sentence break does not replay a spoken clause, but a question still needs correction', async () => {
  for (const mark of ['。', '？', '']) {
    const f = setup();
    await f.draft();
    const final = head.slice(0, -1) + mark + (mark ? tail : '');
    f.change(final);
    await f.finish();
    assert.deepEqual(f.voices, mark === '？' ? [head, final] : mark ? [head, tail] : [head]);
    assert.equal(f.lines.at(-1)?.out, final);
  }
});
test('browser opts in; older peers receive normal audio and remote speech never loops back', async () => {
  for (const on of [true, false]) {
    const f = setup(true);
    if (on) f.t.streamPeers.add('b');
    await f.draft();
    await f.finish();
    assert.deepEqual(f.sent, on ? [1, 2, 0] : [2, 0]);
    assert.deepEqual(f.played, []);
  }
});
test('no guessing on conflict, local original-only, or a changed language', async () => {
  const f = setup();
  await f.draft();
  f.change('灯还亮着。');
  await f.finish();
  assert.deepEqual(f.voices, [head, '灯还亮着。']);
  const g = setup();
  g.t.plain.add('a');
  await g.draft();
  await g.finish();
  assert.deepEqual(g.voices, []);
  const h = setup();
  await h.draft();
  h.t.update({ ...h.b, hears: ['en'] });
  await h.finish();
  assert.deepEqual(h.voices, [head]);
});
test('a late packet cannot start a second voice after final, reset or mode change', async () => {
  for (const action of ['final', 'reset', 'mode', 'rewrite']) {
    let release!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const f = setup(false, () => gate);
    await f.draft();
    if (action === 'final') f.t.piece('a', final);
    if (action === 'reset') f.t.reset('a');
    if (action === 'mode') f.t.streaming = false;
    if (action === 'rewrite') f.t.partial('a', { ...part, text: 'Actually it was daylight' });
    release();
    await tick();
    await f.finish();
    assert.deepEqual(f.played, [2, 0], action);
  }
});
test('a newly joined browser gets the entire line, not the other listener’s tail', async () => {
  const f = setup(true);
  f.t.streamPeers.add('b');
  await f.draft();
  f.t.update({ ...f.b, id: 'c' });
  await f.finish();
  assert.deepEqual(f.voices, [head, tail, head + tail]);
  assert.deepEqual(f.sent, [1, 2, 0, 2, 0]);
});
test('do not commit unstable register endings, punctuation-only changes or half a Korean word', () => {
  for (const to of ['ja', 'ko'] as const) {
    const r = {
      from: 'en' as const,
      to,
      src: 'The lights went out. We',
      text: to === 'ja' ? '明かりが消えた。私たち' : '불이 꺼졌어요. 우리는',
    };
    assert.equal(continuousHead(r, { ...r, src: r.src + ' left' }), undefined);
  }
  const r = { from: 'en' as const, to: 'ko' as const, src: p.text, text: '전등이 꺼져서 나는' };
  assert.equal(continuousHead(r, { ...r, src: r.src + '.' }), undefined);
  assert.equal(continuousHead(r, { ...r, src: part.text, text: '전등이 꺼져서는 나는' }), undefined);
});
test('two stable events before final, one shared stream, late listener gets both events', async () => {
  const first = '雨已经停了。',
    second = '大门也打开了。',
    last = '我们进去了。';
  const f = setup(true, undefined, s => first + (s.includes('opened') ? second + '我们' : '大门'));
  f.t.streamPeers.add('b');
  const parts = [
    'The rain stopped. The gate',
    'The rain stopped. The gate finally',
    'The rain stopped. The gate finally opened. We',
    'The rain stopped. The gate finally opened. We went',
  ];
  for (const text of parts) {
    f.t.partial('a', { ...p, text });
    await tick();
  }
  assert.deepEqual(f.voices, [first, second]);
  f.t.update({ ...f.b, id: 'c' });
  f.t.streamPeers.add('c');
  f.change(first + second + last);
  f.t.piece('a', { ...final, text: parts[3] + ' inside.' });
  await tick();
  f.t.stop();
  assert.deepEqual(f.voices, [first, second, last, first + second + last]);
  assert.deepEqual(f.sent, [1, 1, 2, 0, 2, 0]);
});
test('wait on number, changed answer, negation, unfinished boundary', () => {
  for (const src of [
    'It costs 3, not',
    'I am not ready, so',
    'Unless it rains, we',
    'Is it ready? We',
    'Maybe later.',
  ]) {
    const r = { from: 'en' as const, to: 'zh' as const, src, text: head + '所以我' };
    assert.equal(continuousHead(r, { ...r, src: src + ' can', text: head + '所以我能' }), undefined);
  }
});
