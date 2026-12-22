import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignee, cloudDemand, duties, type Member } from '../../src/net/plan.ts';
import { caps } from '../../src/net/wire.ts';
const browser = (id: string, lang: 'en' | 'zh' | 'ja'): Member => ({
  id,
  name: id,
  hears: [lang],
  connected: true,
  voiceShare: 'all',
  caps: caps({ power: 1, paid: true, fallback: true, localFirst: true, hear: true, translate: true, speak: true }),
});
const pc = (): Member => ({
  ...browser('pc', 'en'),
  caps: caps({ localFirst: true, hear: true, translate: true, speak: true, power: 3 }),
});
test('web cloud leaves working computers in charge, even with captions only', () => {
  const a = browser('a', 'zh'),
    b = browser('b', 'en'),
    d = pc();
  for (const audio of [true, false]) {
    d.caps.speak = audio;
    const members = [a, b, d];
    assert.deepEqual(cloudDemand(members, a.id), { full: false, mic: false });
    assert.deepEqual(assignee(a, b, members), { id: d.id, audio });
    assert.deepEqual(assignee(b, a, members), { id: d.id, audio });
    assert.deepEqual(duties(b.id, a, members), []);
  }
  d.connected = false;
  assert.deepEqual(cloudDemand([a, b, d], a.id), { full: true, mic: true });
  const same = [a, browser('c', 'zh')];
  assert.deepEqual(cloudDemand(same, a.id, true), { full: true, mic: true });
  d.connected = true;
  assert.deepEqual(cloudDemand([...same, d], a.id, true), { full: false, mic: false });
  assert.deepEqual(cloudDemand([a], a.id, true), { full: false, mic: false });
  assert.deepEqual(cloudDemand([a, browser('c', 'zh')], a.id), { full: false, mic: false });
});
test('partial language coverage cannot move covered routes to a paid listener', () => {
  const a = browser('a', 'zh'),
    b = browser('b', 'en'),
    d = pc();
  d.caps.writes = ['en'];
  const all = [a, b, d];
  assert.deepEqual(cloudDemand(all, a.id), { full: true, mic: false });
  assert.deepEqual(cloudDemand(all, b.id), { full: true, mic: true });
  assert.equal(assignee(a, b, all)?.id, d.id);
  assert.equal(assignee(b, a, all)?.id, a.id);
  d.caps.localFirst = undefined;
  assert.equal(assignee(a, b, all)?.id, b.id);
});
test('offline, unsupported targets and peers without consent do not invent a free path', () => {
  const a = browser('a', 'zh'),
    b = browser('b', 'en'),
    d = pc();
  d.caps.writes = ['ja'];
  assert.equal(cloudDemand([a, b, d], a.id).full, true);
  b.caps = caps({});
  assert.equal(assignee(b, a, [a, b]), undefined);
  assert.equal(cloudDemand([a], a.id).full, false);
});
