// The operator's counts of 0.6.4 (server/usage.ts, activity.ts): one call from all its reports, identities across devices, groups without
// members, tests left out, the developer left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { start } from '../../server/main.ts';
import { KIND } from '../../src/net/signal.ts';
import { callReport } from '../../server/activity.ts';

const token = 't'.repeat(24);
async function server(o: Record<string, unknown> = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-usage2-')),
    root = path.join(base, 'web');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  const s = await start({
    port: 0,
    host: '127.0.0.1',
    root,
    usageDir: path.join(base, 'data'),
    adminToken: token,
    ...o,
  });
  const at = (p: string) => `http://127.0.0.1:${s.port}${p}`;
  return {
    s,
    base,
    stats: async () =>
      (
        await (
          await fetch(at('/admin/stats'), { method: 'POST', headers: { authorization: 'Bearer ' + token } })
        ).json()
      ).usage,
    post: (body: unknown, p = '/api/stat') =>
      fetch(at(p), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    /** a program connecting as `sk`, saying `q` in its address, then sending `say` relay messages */
    hello: (sk: Uint8Array, o2: { origin?: string; q?: string; send?: boolean; facts?: unknown[] } = {}) =>
      new Promise<void>((ok, no) => {
        const ws = new WebSocket(`ws://127.0.0.1:${s.port}/relay${o2.q ?? ''}`, o2.origin ? { origin: o2.origin } : {});
        ws.on('open', () => {
          ws.send(JSON.stringify(['REQ', 's', { kinds: [1059], '#p': [getPublicKey(sk)] }]));
          for (const f of o2.facts ?? []) ws.send(JSON.stringify(['JT', f]));
          if (o2.send)
            ws.send(
              JSON.stringify([
                'EVENT',
                finalizeEvent(
                  {
                    kind: KIND,
                    created_at: Math.floor(Date.now() / 1000),
                    tags: [['p', 'a'.repeat(64)]],
                    content: 'x',
                  },
                  sk,
                ),
              ]),
            );
          setTimeout(() => (ws.close(), ok()), 150);
        });
        ws.on('error', no);
      }),
    done: async () => {
      await s.close();
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}
const call = (o: Record<string, unknown>) => ({
  call: 'c'.repeat(24),
  from: Date.now() - 10 * 60e3,
  to: Date.now() - 60e3,
  min: 9,
  people: 2,
  langs: ['zh', 'en'],
  v: '0.6.4',
  ...o,
});

// the statistics count today's calls (UTC) and these calls lie up to three hours back: just after midnight UTC they would fall on yesterday
test(
  'the reports of everybody in a call are one call: its time once, everybody’s minutes added',
  {
    skip:
      new Date().getUTCHours() < 4 && 'within four hours after midnight UTC, calls a few hours back fall on yesterday',
  },
  async () => {
    const x = await server();
    try {
      const t = Date.now();
      await x.post(
        call({
          from: t - 20 * 60e3,
          to: t - 5 * 60e3,
          min: 15,
          people: 3,
          pairs: { 'en>zh': 30 },
          lines: 30,
          failed: 3,
          lat: [5, 10, 3, 0, 0, 1],
          local: 15,
          gpu: 15,
        }),
      );
      await x.post(
        call({
          from: t - 18 * 60e3,
          to: t - 4 * 60e3,
          min: 14,
          people: 3,
          langs: ['ja'],
          pairs: { 'zh>ja': 20 },
          helped: 14,
          weak: 14,
          text: 2,
        }),
      );
      await x.post(call({ from: t - 19 * 60e3, to: t - 5 * 60e3, min: 13, people: 3, web: true, cloud: 13 }));
      // the same room an hour later is another call; another room at the same time too
      await x.post(call({ from: t - 3 * 3600e3, to: t - 2.5 * 3600e3, min: 30 }));
      await x.post(call({ call: 'd'.repeat(24), from: t - 20 * 60e3, to: t - 10 * 60e3, min: 10, own: true }));
      await x.post({ min: 5, people: 2 }); // a program before 0.6.4: a report of its own
      const u = await x.stats(),
        c = u.calls;
      assert.equal(c.n, 3, 'three calls, not six reports');
      assert.equal(c.reports, 5);
      assert.equal(c.minutes, 16 + 30 + 10, 'the first call lasted from its first to its last report');
      assert.equal(c.sum.n.min, 15 + 14 + 13 + 30 + 10, 'participant-minutes');
      assert.equal(c.people['3'], 1);
      assert.equal(c.mixed, 3);
      assert.deepEqual(c.sum.pairs, { 'en>zh': 30, 'zh>ja': 20 });
      assert.equal(c.sum.n.failed, 3);
      assert.equal(c.sum.n.weak, 14);
      assert.deepEqual(c.sum.lat, [5, 10, 3, 0, 0, 1]);
      assert.equal(c.independent, 2, 'one call had the developer in it');
      assert.equal(c.features.text, 1);
      assert.equal(c.peak.people, 5, 'three in one call and two in another at the same time');
      assert.equal(u.days.at(-1).call, 1, 'the old report stays one report, apart');
      assert.equal(u.days.at(-1)['v.0.6.4.failed'], 3, 'by version');
    } finally {
      await x.done();
    }
  },
);

test('a report is checked: no call without minutes, no language we do not have, times within reason', () => {
  assert.equal(callReport({ call: 'c'.repeat(24), min: 0 }), undefined);
  assert.equal(callReport({ call: 'not hex', min: 5 }), undefined);
  const r = callReport({
    call: 'c'.repeat(24),
    min: 5,
    from: 0,
    to: 9e15,
    langs: ['zh', 'xx'],
    pairs: { 'zh>xx': 3, 'en>en': 1 },
  })!;
  assert.deepEqual(r.langs, ['zh']);
  assert.deepEqual(r.pairs, {});
  assert.ok(r.to <= Date.now() && r.from >= r.to - 12 * 3600e3);
});

test('groups and friendships: counted without anybody in them; the developer’s groups apart', async () => {
  const x = await server();
  try {
    await x.post({ k: 'group', g: 'a'.repeat(24), n: 4, ln: 2, made: true });
    await x.post({ k: 'group', g: 'a'.repeat(24), n: 5, ln: 2 }); // another member, the same day
    await x.post({ k: 'group', g: 'b'.repeat(24), n: 12, own: true });
    await x.post({ k: 'friend' });
    const u = await x.stats();
    assert.equal(u.groups.made, 1);
    assert.equal(u.groups.today, 2);
    assert.equal(u.groups.independent, 1);
    assert.deepEqual(u.groups.size, { '3-5': 1, '11-30': 1 });
    assert.equal(u.days.at(-1).friend, 1);
    assert.equal(u.days.at(-1)['groups.active'], 2);
  } finally {
    await x.done();
  }
});

test('an identity on the web and the desktop is one, used on both; a call counts listeners; the developer is not counted', async () => {
  const dev = generateSecretKey(),
    x = await server({ feedback: getPublicKey(dev) });
  try {
    const a = generateSecretKey(),
      b = generateSecretKey(),
      t = generateSecretKey();
    await x.hello(a, { origin: 'https://justchat.party', q: '?v=0.6.4&via=link' });
    await x.hello(a, { q: '?v=0.6.4' }); // the same identity in the desktop program
    await x.hello(b, { q: '?v=0.6.4', facts: [{ call: 1 }, { dl: 'ok' }] }); // only listens in a call
    await x.hello(t, { q: '?v=0.6.4&uncounted', facts: [{ call: 1 }] });
    await x.hello(dev, { q: '?v=0.6.4', send: true, facts: [{ call: 1 }] });
    const u = await x.stats(),
      p = u.people;
    assert.equal(p.today, 2, 'a and b; not the test, not the developer');
    assert.equal(p.both, 1);
    assert.equal(p.called, 1, 'b listened in a call');
    assert.equal(p.took, 1, 'taking part includes listening');
    assert.equal(p.cohort.link, 0, 'nobody is new after the rules began on the same day');
    assert.deepEqual(p.versions, { '0.6.4': 2 });
    assert.equal(u.days.at(-1)['dl.ok'], 1);
    assert.equal(u.days.at(-1)['active.call'], 1);
    assert.equal(u.days.at(-1).uncounted, 1);
  } finally {
    await x.done();
  }
});

test('coming back: a bit for each of the first days, from the day the rules began', async () => {
  const { Usage } = await import('../../server/usage.ts'),
    { DatabaseSync } = await import('node:sqlite'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-ret-')),
    day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  try {
    let u = new Usage(dir, 'localhost');
    u.close();
    // the rules began 60 days ago; four identities first came 50 days ago, two came back the next day, one in the second week, one after a month
    const db = new DatabaseSync(path.join(dir, 'usage.db'));
    db.prepare("UPDATE meta SET v = ? WHERE k = 'rules2'").run(day(60) + 'T00:00:00.000Z');
    const add = db.prepare(
      'INSERT INTO who (h, first, last, days, kind, kinds, first_kind, early, said1, call1) VALUES (?, ?, ?, 1, ?, 1, ?, ?, ?, ?)',
    );
    add.run('a', day(50), day(20), 'web', 'web', 1 + 2 + 2 ** 30, day(50), null);
    add.run('b', day(50), day(49), 'web', 'web', 1 + 2, null, day(50));
    add.run('c', day(50), day(42), 'web', 'web', 1 + 2 ** 8, null, null);
    add.run('d', day(50), day(50), 'web', 'web', 1, null, null);
    db.close();
    u = new Usage(dir, 'localhost');
    const r: any = u.report({ connections: 0, mail: 0, push: 0, dataDir: dir }),
      ret = r.people.retention;
    assert.deepEqual(ret.d1, { n: 4, back: 2 });
    assert.deepEqual(ret.d7, { n: 4, back: 1 });
    assert.deepEqual(ret.d30, { n: 4, back: 1 });
    assert.deepEqual(ret['d1.took'], { n: 2, back: 2 }, 'only those who took part on their first day');
    assert.equal(r.people.cohort.onlyOpened, 2);
    u.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
