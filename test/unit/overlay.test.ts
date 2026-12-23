import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tail, defaultOverlay } from '../../src/shared/overlay.ts';
import type { Line } from '../../src/net/interpreter.ts';
const line: Line = { key: '1', uid: 1, seq: 1, sec: 1, text: 'hi', live: true, at: 100, who: 'a' };
const person = (id: string) => (id === 'blocked' ? undefined : { name: id, hue: 90 });
test('pin actual playback alongside the latest draft without reviving the old row afterwards', () => {
  const t = new Tail();
  const lines = ['a', 'b', 'c'].map((key, i) => ({ ...line, key, text: key, at: i ? 9000 : 100 }));
  const read = (keys: string[]) => t.update(lines, defaultOverlay, 9500, person, new Set(keys)).rows.map(r => r.main);
  assert.deepEqual(read(['a']), ['a', 'c']);
  assert.deepEqual(read([]), ['b', 'c']);
  lines[0].who = 'blocked';
  assert.deepEqual(read(['a']), ['b', 'c']);
});
test('partial and translation replace one another, playback does not extend reading time', () => {
  const t = new Tail(),
    p = defaultOverlay;
  const a = t.update([line], p, 100, person);
  assert.equal(a.rows[0].main, 'hi');
  const l = { ...line, live: false, out: '你好' };
  const b = t.update([l], p, 700, person);
  assert.deepEqual(b.rows, [{ name: 'a', hue: 90, main: '你好', sub: 'hi' }]);
  assert.ok(b.wake > a.wake);
  assert.equal(t.update([{ ...l, state: 'speaking' }], p, 900, person).wake, b.wake);
  assert.equal(t.update([l], p, b.wake, person).rows.length, 0);
  assert.equal(new Tail().update([line], p, 90000, person).rows.length, 0);
});
test('target waits for a translation, original never shows it, respect blocks, withdrawals and the two newest speakers', () => {
  const t = new Tail(),
    p = defaultOverlay;
  assert.equal(t.update([line], { ...p, mode: 'target' }, 110, person).rows.length, 0);
  const lines = ['a', 'b', 'c', 'blocked', 'gone'].map(who => ({
    ...line,
    key: who,
    who,
    out: '你好',
    gone: who === 'gone',
  }));
  assert.deepEqual(
    t.update(lines, p, 150, person).rows.map(x => x.name),
    ['b', 'c'],
  );
  assert.deepEqual(t.update(lines.slice(0, 1), { ...p, mode: 'source', names: false }, 200, person).rows, [
    { name: '', hue: 90, main: 'hi', sub: '' },
  ]);
  assert.equal(t.update([], p, 300, person).rows.length, 0);
});
