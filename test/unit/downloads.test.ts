import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { start } from '../../server/main.ts';

test('the desktop program can be downloaded, resumed and checked', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-dl-')),
    root = path.join(base, 'web'),
    dir = path.join(base, 'download'),
    exe = Buffer.alloc(300_000, 7);
  exe.write('MZ installer', 0);
  fs.mkdirSync(root);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'JustChat-Setup-9.9.9.exe'), exe);
  fs.writeFileSync(
    path.join(dir, 'latest.yml'),
    "version: 9.9.9\nfiles:\n  - url: JustChat-Setup-9.9.9.exe\npath: JustChat-Setup-9.9.9.exe\nreleaseDate: '2026-12-17T10:00:00.000Z'\n",
  );
  fs.writeFileSync(path.join(dir, '..', 'secret-env'), 'TURN_SECRET=x');
  const s = await start({ port: 0, host: '127.0.0.1', root, downloads: dir }),
    u = `http://127.0.0.1:${s.port}`;
  try {
    let r = await fetch(u + '/download', { redirect: 'manual' });
    assert.equal(r.status, 301);
    r = await fetch(u + '/download/', { headers: { 'accept-language': 'zh-CN,zh;q=0.9' } });
    const page = await r.text();
    assert.match(page, /下载 Windows 版/);
    assert.match(page, /JustChat 9\.9\.9/);
    assert.ok(page.includes(createHash('sha256').update(exe).digest('hex')), 'the checksum is shown');
    r = await fetch(u + '/download/', { headers: { 'accept-language': 'fr-FR' } });
    assert.match(await r.text(), /Download for Windows/, 'other languages get English');

    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe');
    assert.equal(r.status, 200);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(exe));
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    const tag = r.headers.get('etag')!;

    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=100000-' } });
    assert.equal(r.status, 206, 'a broken download goes on where it stopped');
    assert.equal(r.headers.get('content-range'), `bytes 100000-299999/300000`);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(exe.subarray(100000)));
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=0-1' } });
    assert.equal(await r.text(), 'MZ');
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=-2' } });
    assert.equal(Buffer.from(await r.arrayBuffer()).length, 2);
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=400000-' } });
    assert.equal(r.status, 416);
    // several ranges in one answer: how an installed program fetches only what changed (it falls back to the whole 150 MB otherwise)
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=0-1,100-104,299998-' } });
    assert.equal(r.status, 206);
    const ct = r.headers.get('content-type')!,
      b = /^multipart\/byteranges; boundary=(\S+)$/.exec(ct)?.[1];
    assert.ok(b, ct);
    const body = Buffer.from(await r.arrayBuffer());
    assert.equal(+r.headers.get('content-length')!, body.length);
    const parts = body
      .toString('latin1')
      .split(`--${b}`)
      .slice(1, -1)
      .map(p => {
        const [h, d] = p.split('\r\n\r\n');
        return { range: /content-range: bytes (\S+)/.exec(h)![1], d: Buffer.from(d.slice(0, -2), 'latin1') };
      });
    assert.deepEqual(
      parts.map(p => p.range),
      ['0-1/300000', '100-104/300000', '299998-299999/300000'],
    );
    assert.ok(
      parts[0].d.equals(exe.subarray(0, 2)) &&
        parts[1].d.equals(exe.subarray(100, 105)) &&
        parts[2].d.equals(exe.subarray(299998)),
    );
    assert.ok(body.toString('latin1').endsWith(`--${b}--\r\n`));
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=0-1,x' } });
    assert.equal(r.status, 200, 'a range we do not understand: the whole file');
    await r.arrayBuffer();
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { headers: { 'if-none-match': tag } });
    assert.equal(r.status, 304);
    r = await fetch(u + '/download/JustChat-Setup-9.9.9.exe', { method: 'HEAD' });
    assert.equal(r.headers.get('content-length'), '300000');

    r = await fetch(u + '/download/latest.yml');
    assert.equal(r.headers.get('cache-control'), 'no-cache', 'what is current is always asked for again');

    // with the installer on R2: the feed names it there, /download/direct/ is the same feed from this server, the page's button goes to R2
    fs.writeFileSync(path.join(dir, 'latest-direct.yml'), fs.readFileSync(path.join(dir, 'latest.yml')));
    fs.writeFileSync(
      path.join(dir, 'latest.yml'),
      "version: 9.9.9\nfiles:\n  - url: https://models.justchat.party/download/JustChat-Setup-9.9.9.exe\npath: JustChat-Setup-9.9.9.exe\nreleaseDate: '2026-12-17T10:00:00.000Z'\n",
    );
    r = await fetch(u + '/download/direct/latest.yml');
    assert.match(await r.text(), /url: JustChat-Setup-9\.9\.9\.exe/, 'the direct feed keeps everything here');
    r = await fetch(u + '/download/direct/JustChat-Setup-9.9.9.exe', { headers: { range: 'bytes=0-1' } });
    assert.equal(await r.text(), 'MZ');
    r = await fetch(u + '/download/', { headers: { 'accept-language': 'en' } });
    const p2 = await r.text();
    assert.ok(
      p2.includes('href="https://models.justchat.party/download/get.html#JustChat-Setup-9.9.9.exe"'),
      'the button leads to R2',
    );
    assert.ok(p2.includes('href="/download/direct/JustChat-Setup-9.9.9.exe"'), 'and the other address stays here');
    r = await fetch(u + '/download/direct/..%2Fsecret-env');
    assert.equal(r.status, 404);
    for (const bad of [
      '/download/..%2Fsecret-env',
      '/download/.hidden',
      '/download/%2e%2e/secret-env',
      '/download/nothing.exe',
    ])
      assert.equal((await fetch(u + bad)).status, 404, bad);
  } finally {
    await s.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the operator sees counts, never keys or addresses', async () => {
  const { Usage } = await import('../../server/usage.ts'),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-usage-')),
    u = new Usage(dir, 'localhost');
  try {
    const a = 'a'.repeat(64),
      b = 'b'.repeat(64);
    u.seen(a, 'web');
    u.seen(a, 'web');
    u.seen(b, 'desktop');
    u.place('room1');
    u.count('visits', 3);
    const r: any = u.report({ connections: 2, mail: 0, push: 0, dataDir: dir });
    assert.equal(r.people.today, 2);
    assert.equal(r.people.ever, 2);
    assert.equal(r.people.desktop, 1);
    assert.equal(r.days.at(-1).visits, 3);
    assert.equal(r.days.at(-1).places, 1);
    assert.equal(r.days.at(-1).new, 2);
    u.close();
    const raw = fs.readFileSync(path.join(dir, 'usage.db')).toString('latin1');
    assert.ok(!raw.includes(a) && !raw.includes(b), 'identities are kept only as keyed hashes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a restart keeps the day’s people; minutes are minutes; programs under test and pages on one’s own computer are not people', async () => {
  const { default: WebSocket } = await import('ws'),
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-usage-')),
    root = path.join(base, 'web'),
    data = path.join(base, 'data'),
    token = 't'.repeat(24);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  const stats = async (port: number) =>
    (
      await (
        await fetch(`http://127.0.0.1:${port}/admin/stats`, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token },
        })
      ).json()
    ).usage;
  const { finalizeEvent, getPublicKey, generateSecretKey } = await import('nostr-tools/pure'),
    { KIND } = await import('../../src/net/signal.ts');
  const hello = (port: number, pk: string, o: { origin?: string; q?: string; say?: Uint8Array } = {}) =>
    new Promise<void>((ok, no) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/relay${o.q ?? ''}`, o.origin ? { origin: o.origin } : {});
      ws.on('open', () => {
        ws.send(JSON.stringify(['REQ', 's', { kinds: [1059], '#p': [pk] }]));
        if (o.say)
          ws.send(
            JSON.stringify([
              'EVENT',
              finalizeEvent(
                { kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['p', 'a'.repeat(64)]], content: 'x' },
                o.say,
              ),
            ]),
          );
        setTimeout(() => (ws.close(), ok()), 150);
      });
      ws.on('error', no);
    });
  const post = (port: number, p: string, body: unknown, origin?: string) =>
    fetch(`http://127.0.0.1:${port}${p}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) },
      body: JSON.stringify(body),
    });
  try {
    let s = await start({ port: 0, host: '127.0.0.1', root, usageDir: data, adminToken: token });
    await hello(s.port, 'a'.repeat(64)); // a desktop program
    const bsk = generateSecretKey(),
      csk = generateSecretKey();
    await hello(s.port, getPublicKey(bsk), { origin: 'https://justchat.party', say: bsk }); // the page, which sends something
    await hello(s.port, getPublicKey(csk), { q: '?uncounted', say: csk }); // a program under test
    await hello(s.port, 'd'.repeat(64), { origin: 'http://localhost:5173' }); // a page on a computer of one's own
    await hello(s.port, 'e'.repeat(64), { origin: 'http://127.0.0.1:8080' });
    await post(s.port, '/api/stat', { min: 7, helped: 2, served: 0, people: 2, langs: ['zh', 'nl'] });
    await post(s.port, '/api/stat', { min: 5, people: 2, uncounted: true });
    await post(s.port, '/api/stat', { min: 9, people: 2 }, 'http://localhost:5173');
    await post(s.port, '/api/rate', { r: 3, uncounted: true });
    let u = await stats(s.port);
    assert.equal(u.people.today, 2, 'the desktop program and the page; not the tests');
    assert.equal(u.people.web, 1);
    assert.equal(u.people.said, 1, 'only the page sent something; the test is not counted');
    assert.equal(u.days.at(-1)['active.said'], 1);
    const day = () => u.days.at(-1);
    assert.equal(day().call, 1);
    assert.equal(day()['call.min'], 7, 'minutes, not one more call');
    assert.equal(day()['call.helped.min'], 2);
    assert.equal(day()['call.served.min'] ?? 0, 0);
    assert.equal(day()['lang.nl'], 1, 'a language of 0.6.0 is counted');
    assert.equal(day()['rate.3'] ?? 0, 0);
    assert.equal(day().uncounted, 3, 'connections left out');
    assert.ok(u.since, 'when the present rules began');
    await s.close();
    // a new release restarts the service: the day goes on
    s = await start({ port: 0, host: '127.0.0.1', root, usageDir: data, adminToken: token });
    await hello(s.port, 'a'.repeat(64));
    await hello(s.port, 'f'.repeat(64), { origin: 'https://justchat.party' });
    u = await stats(s.port);
    assert.equal(u.people.today, 3);
    assert.equal(day().active, 3, 'not 2 of after the restart');
    assert.equal(day().new, 3);
    await s.close();
    // the tests' own servers count everything (test/e2e/browser.mjs)
    s = await start({ port: 0, host: '127.0.0.1', root, usageDir: data, adminToken: token, countTests: true });
    await hello(s.port, 'c'.repeat(64), { q: '?uncounted' });
    await post(s.port, '/api/rate', { r: 1, uncounted: true }, 'http://localhost:5173');
    u = await stats(s.port);
    assert.equal(u.people.today, 4);
    assert.equal(day()['rate.1'], 1);
    await s.close();
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
