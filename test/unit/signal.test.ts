import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Signal } from '../../src/net/signal.ts';
import {
  friendCode,
  generateSecretKey,
  getPublicKey,
  parseFriendCode,
  parseInvite,
  roomInvite,
  token,
} from '../../src/net/crypto.ts';
// @ts-expect-error plain JS module
import { startRelay } from '../../relay/server.mjs';
const until = async (f: () => boolean, ms = 4000) => {
  const t = Date.now();
  while (!f()) {
    if (Date.now() - t > ms) throw new Error('timeout');
    await new Promise(r => setTimeout(r, 15));
  }
};
test('friend codes round-trip and reject typos', () => {
  const pk = getPublicKey(generateSecretKey()),
    c = friendCode(pk);
  assert.equal(parseFriendCode(c), pk);
  assert.equal(parseFriendCode(` ${c.slice(0, 20)}-${c.slice(20).toUpperCase()} `), pk);
  const i = 30,
    bad = c.slice(0, i) + (c[i] === 'a' ? 'b' : 'a') + c.slice(i + 1);
  assert.equal(parseFriendCode(bad), undefined);
});
test('room invites round-trip', () => {
  const s = token(20);
  assert.deepEqual(parseInvite(roomInvite(s, '周末 chat')), { secret: s, name: '周末 chat' });
  assert.deepEqual(parseInvite(s), { secret: s, name: '' });
  assert.equal(parseInvite('hello world'), undefined);
});
test('direct and room messages are private, deduplicated and survive a relay restart', async () => {
  let r1 = await startRelay({ port: 0, host: '127.0.0.1' });
  const r2 = await startRelay({ port: 0, host: '127.0.0.1' });
  const urls = [`ws://127.0.0.1:${r1.port}`, `ws://127.0.0.1:${r2.port}`];
  const mk = () => new Signal(generateSecretKey(), urls);
  const a = mk(),
    b = mk(),
    c = mk();
  const got: Record<string, any[]> = { a: [], b: [], c: [] };
  a.onMessage = m => got.a.push(m);
  b.onMessage = m => got.b.push(m);
  c.onMessage = m => got.c.push(m);
  await until(() => [a, b, c].every(x => x.states().every(s => s.up)));
  await new Promise(r => setTimeout(r, 120));
  a.send(b.pk, { hi: 1 });
  await until(() => got.b.length === 1);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(got.b.length, 1, 'two relays, one delivery');
  assert.equal(got.b[0].from, a.pk);
  assert.equal(got.c.length, 0);
  const s = token(20);
  a.enter(s);
  b.enter(s);
  await new Promise(r => setTimeout(r, 80));
  a.broadcast(s, { t: 'hello' });
  await until(() => got.b.length === 2);
  assert.equal(got.b[1].room, s);
  assert.equal(got.c.length, 0, 'outsiders receive nothing');
  const port = r1.port;
  await r1.close();
  await until(() => !a.states()[0].up);
  b.send(a.pk, { via: 2 });
  await until(() => got.a.length === 1);
  r1 = await startRelay({ port, host: '127.0.0.1' });
  await until(() => [a, b].every(x => x.states().every(y => y.up)), 8000);
  for (const x of [a, b, c]) x.close();
  await r1.close();
  await r2.close();
});
test('relay refuses forged and foreign events', async () => {
  const r = await startRelay({ port: 0, host: '127.0.0.1' });
  const ws = new WebSocket(`ws://127.0.0.1:${r.port}`),
    got: any[] = [];
  await new Promise(q => {
    ws.onopen = q;
  });
  ws.onmessage = m => got.push(JSON.parse(String(m.data)));
  const { finalizeEvent } = await import('../../src/net/crypto.ts');
  const e: any = {
    ...finalizeEvent(
      { kind: 25050, created_at: Math.floor(Date.now() / 1000), tags: [['p', 'x']], content: 'a' },
      generateSecretKey(),
    ),
  };
  ws.send(JSON.stringify(['EVENT', { ...JSON.parse(JSON.stringify(e)), content: 'tampered' }]));
  ws.send(JSON.stringify(['EVENT', { ...e, kind: 1 }]));
  await until(() => got.length === 2);
  assert.ok(got.every(g => g[0] === 'OK' && g[2] === false));
  ws.close();
  await r.close();
});
