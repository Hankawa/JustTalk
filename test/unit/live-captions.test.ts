// Invented utterances. No text or model calls outside this test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { Interpreter, type Line, type Ai } from '../../src/net/interpreter.ts';
import type { Member } from '../../src/net/plan.ts';
import type { Lang } from '../../src/shared/langs.ts';
import { Tail, defaultOverlay } from '../../src/shared/overlay.ts';
function person(id: string, lang: Lang, local = true): Member {
  return {
    id,
    name: id,
    connected: true,
    voiceShare: 'none',
    hears: [lang],
    caps: { power: local ? 3 : 0, hear: local, translate: local, speak: local },
  };
}
const a = person('A', 'en'),
  b = person('B', 'zh'),
  part = { uid: 1, seq: 0, text: 'We can', lang: 'en' as const };
function setup(me: Member, other: Member, preview: Ai['preview'] = async s => 'draft ' + s) {
  const lines: Line[] = [],
    net: any[] = [],
    voices: string[] = [],
    receipts: string[] = [];
  const x = new Interpreter(
    me.id,
    {
      preview,
      translate: async s => 'final ' + s,
      speak: async r => {
        voices.push(r.text);
        return { seconds: 1 };
      },
      cancelSpeak() {},
    },
    {
      lines: l => lines.push(l),
      play() {},
      original() {},
      backlog: () => 0,
      send: (id, m) => {
        net.push({ id, m });
        return true;
      },
      sendAudio() {},
      delivered: id => receipts.push(id),
    },
  );
  x.update(me);
  x.update(other);
  return { x, lines, net, voices, receipts, last: () => lines.at(-1)! };
}
test('one revisable caption, overlay follows, only the final translation is spoken', async () => {
  const { x, last, voices, net } = setup(b, a);
  x.partial('A', part);
  await tick();
  const key = last().key;
  assert.equal(last().preview?.text, 'draft We can');
  assert.equal(last().out, undefined);
  assert(last().live);
  const o = new Tail().update([last()], { ...defaultOverlay, mode: 'target' }, Date.now(), () => ({
    name: 'A',
    hue: 0,
  }));
  assert.equal(o.rows[0]?.main, 'draft We can');
  x.partial('A', { ...part, text: 'We cannot go' });
  assert(!last().preview);
  x.draft('A', { s: 'A', u: 1, q: 0, sl: 'en', lang: 'zh', src: part.text, text: '可以' });
  assert(!last().preview);
  await tick();
  assert.equal(last().preview?.text, 'draft We cannot go');
  assert.equal(last().key, key);
  assert.deepEqual([voices, net], [[], []]);
  x.piece('A', { ...part, text: 'We cannot go.', sec: 2, mood: 0 });
  await tick();
  assert(!last().preview);
  assert.equal(last().out, 'final We cannot go.');
  assert.deepEqual(voices, ['final We cannot go.']);
  x.stop();
});
test('slow work coalesces; revised ASR, drops, finals and language changes invalidate queued output', async () => {
  for (const op of ['drop', 'language', 'final', 'leave', 'reset']) {
    let resolve!: (s: string) => void;
    const inputs: string[] = [];
    const { x, lines } = setup(b, a, s => {
      inputs.push(s);
      return new Promise(r => (resolve = r));
    });
    for (const text of ['We can', 'We could', 'I am here']) x.partial('A', { ...part, text });
    resolve('wrong');
    await tick();
    assert.deepEqual(inputs, ['We can', 'I am here']);
    if (op === 'drop') x.drop('A', 1, 0);
    if (op === 'language') x.update(person('B', 'fr'));
    if (op === 'final') x.piece('A', { ...part, sec: 3, mood: 0 });
    if (op === 'leave') {
      x.leave('A');
      x.update(a);
    }
    if (op === 'reset') x.reset('A');
    resolve('late');
    await tick();
    assert(!lines.some(l => l.preview), op);
    x.stop();
  }
});
test('browser accepts only matching live previews from its assigned computer, never as delivery', async () => {
  const web = person('B', 'zh', false),
    from = setup(a, web),
    to = setup(web, a);
  from.x.partial('A', part);
  await tick();
  const { id, m } = from.net[0];
  assert.equal(id, 'B');
  assert.equal(m.t, 'draft');
  to.x.draft('A', m);
  assert(!to.lines.length);
  to.x.partial('A', part);
  to.x.draft('A', { ...m, src: 'Different' });
  to.x.draft('A', { ...m, lang: 'fr' });
  to.x.draft('other', m);
  assert(!to.last().preview);
  to.x.draft('A', m);
  assert.equal(to.last().preview?.text, m.text);
  assert(!to.receipts.length && !from.receipts.length);
  to.x.remote({ ...m, text: 'final' }, 'A');
  to.x.draft('A', m);
  assert(!to.last().preview);
  assert.equal(to.last().out, 'final');
  assert.deepEqual(to.receipts, ['A']);
  from.x.stop();
  to.x.stop();
});
test('no paid speculation, no same-language work, no duplicates', async () => {
  let n = 0;
  const { x } = setup({ ...b, caps: { ...b.caps, paid: true } }, a, async () => String(++n));
  x.partial('A', part);
  x.update(b);
  x.partial('A', { ...part, lang: 'zh', text: '你好' });
  await tick();
  assert.equal(n, 0);
  x.partial('A', part);
  x.partial('A', part);
  await tick();
  assert.equal(n, 1);
  x.stop();
});
