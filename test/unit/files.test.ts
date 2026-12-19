// Files between people (net/files.ts), the drop on the server (server/drop.ts), the bundle of diagnostics (shared/zip.ts) and how long diagnostics
// are kept (renderer/diag.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { generateSecretKey } from '../../src/net/crypto.ts';
import { checkMessage, signMessage, wire } from '../../src/net/groupchat.ts';
import { cleanName, fileTag, hashBytes, MAX_FILE, readFileRef, seal, unseal } from '../../src/net/files.ts';
import { crc32, zip } from '../../src/shared/zip.ts';
import { Drop, PIECE } from '../../server/drop.ts';

const H = 'a'.repeat(64);

test('what arrives about a file is checked and made safe to show', () => {
  assert.equal(readFileRef({ h: 'x', n: 'a', s: 1 }), undefined);
  assert.equal(readFileRef({ h: H, n: 'a', s: MAX_FILE + 1 }), undefined);
  assert.equal(readFileRef({ h: H, n: 'a', s: -1 }), undefined);
  const f = readFileRef({ h: H, n: '..\\..\\Windows\\evil\u202e.exe', s: 10, m: 'text/plain', u: 'short', k: 'x' })!;
  assert.equal(f.n.includes('\\'), false);
  assert.equal(f.n.includes('\u202e'), false);
  assert.equal(f.u, undefined, 'a server place without a proper key is left out');
  assert.equal(cleanName('  '), 'file');
  assert.equal(cleanName('a/b:c'), 'a_b_c');
  // the signed form does not depend on the order the fields came in
  assert.equal(fileTag({ s: 3, n: 'x', h: H } as any), fileTag({ h: H, n: 'x', s: 3 }));
});

test('a file in a group message is part of what its author signed', () => {
  const secret = 'g'.repeat(20),
    sk = generateSecretKey(),
    f = readFileRef({ h: H, n: 'notes.pdf', s: 1234, m: 'application/pdf' })!,
    m = signMessage(secret, sk, '', Date.now(), 'abcdefgh', undefined, f),
    w = JSON.parse(JSON.stringify(wire(m)));
  assert.deepEqual(checkMessage(secret, w)?.f, f, 'a file alone, without words, is a message');
  assert.equal(checkMessage(secret, { ...w, f: { ...f, n: 'other.pdf' } }), undefined, 'a changed name is refused');
  assert.equal(checkMessage(secret, { ...w, f: { ...f, h: 'b'.repeat(64) } }), undefined, 'another file is refused');
  const { f: _gone, ...without } = w;
  assert.equal(checkMessage(secret, without), undefined, 'versions before 0.6.1 cannot check it and leave it out');
  // a message with a file that waits on the server: its key is signed with it
  const g = readFileRef({ ...f, u: 'A'.repeat(24), k: 'c'.repeat(64) })!,
    m2 = signMessage(secret, sk, 'here', Date.now(), undefined, undefined, g);
  assert.equal(checkMessage(secret, JSON.parse(JSON.stringify(wire(m2))))?.f?.u, g.u);
});

test('sealed for the server and opened with the key from the message', async () => {
  const b = new Uint8Array(100_000).map((_, i) => i % 251),
    { data, key } = await seal(b);
  assert.equal(data.length, b.length + 28);
  assert.deepEqual(await unseal(data, key), b);
  await assert.rejects(unseal(data, 'd'.repeat(64)));
  const bad = data.slice();
  bad[50] ^= 1;
  await assert.rejects(unseal(bad, key), 'a changed byte is noticed');
});

test('a ZIP that ordinary tools can open: stored and deflated entries, UTF-8 names', async () => {
  const text = new TextEncoder().encode('line\n'.repeat(5000)),
    raw = new Uint8Array(3000).map((_, i) => (i * 7919) % 256),
    z = await zip([
      { name: 'logs/call.log', data: text },
      { name: 'calls/语音.webm', data: raw, store: true },
    ]);
  assert.ok(z.length < text.length, 'text is compressed');
  // read it back the way an unzip tool does: from the central directory
  const v = new DataView(z.buffer, z.byteOffset),
    end = z.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 2);
  let c = v.getUint32(end + 16, true);
  const got: Record<string, Uint8Array> = {};
  for (let i = 0; i < 2; i++) {
    assert.equal(v.getUint32(c, true), 0x02014b50);
    const method = v.getUint16(c + 10, true),
      crc = v.getUint32(c + 16, true),
      size = v.getUint32(c + 20, true),
      n = v.getUint16(c + 28, true),
      at = v.getUint32(c + 42, true),
      name = new TextDecoder().decode(z.subarray(c + 46, c + 46 + n)),
      ln = v.getUint16(at + 26, true),
      body = z.subarray(at + 30 + ln, at + 30 + ln + size),
      data = method === 8 ? new Uint8Array(zlib.inflateRawSync(body)) : body;
    assert.equal(crc32(data), crc, name);
    got[name] = data;
    c += 46 + n;
  }
  assert.deepEqual(got['logs/call.log'], text);
  assert.deepEqual(got['calls/语音.webm'], raw);
});

test('the drop keeps sealed files in pieces, hands them out once complete, and never more than its cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-drop-')),
    d = new Drop(dir, 3 * PIECE);
  try {
    assert.ok('error' in d.create(10, 'a'), 'too small to be sealed');
    assert.ok('error' in d.create(101 * 1024 * 1024, 'a'), 'too large');
    const r = d.create(PIECE + 100, 'a');
    assert.ok(!('error' in r));
    const { id, w } = r as { id: string; w: string };
    const body = Buffer.alloc(PIECE + 100, 7);
    assert.equal(d.put(id, 1, 'wrong', body.subarray(PIECE)), 'unknown', 'only whoever made it writes it');
    assert.equal(d.put(id, 1, w, body.subarray(PIECE, PIECE + 99)), 'piece', 'pieces have their exact size');
    assert.equal(d.put(id, 1, w, body.subarray(PIECE)), 'ok', 'in any order');
    const res = { code: 0, out: [] as Buffer[] };
    const fake = (into: typeof res) =>
      ({
        writeHead(c: number) {
          into.code = c;
        },
        end() {},
        write(b: Buffer) {
          into.out.push(b);
          return true;
        },
        on() {
          return this;
        },
        once() {
          return this;
        },
        emit() {
          return true;
        },
      }) as any;
    const early = { code: 0, out: [] };
    d.serve(id, fake(early));
    assert.equal(early.code, 404, 'nothing before it is complete');
    assert.equal(d.put(id, 0, w, body.subarray(0, PIECE)), 'done');
    assert.equal(fs.readFileSync(path.join(dir, id)).equals(body), true);
    // more than the cap: the oldest goes
    const b = d.create(2 * PIECE + 50, 'b') as { id: string; w: string };
    d.put(b.id, 0, b.w, Buffer.alloc(PIECE));
    d.put(b.id, 1, b.w, Buffer.alloc(PIECE));
    d.put(b.id, 2, b.w, Buffer.alloc(50));
    d.sweep();
    assert.equal(fs.existsSync(path.join(dir, id)), false, 'the older one went');
    assert.equal(fs.existsSync(path.join(dir, b.id)), true);
    // and after 14 days everything goes
    d.sweep(Date.now() + 15 * 864e5);
    assert.equal(d.size, 0);
  } finally {
    d.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a hash names exactly these bytes', () => {
  assert.equal(hashBytes(new Uint8Array([1, 2, 3])).length, 64);
  assert.notEqual(hashBytes(new Uint8Array([1, 2, 3])), hashBytes(new Uint8Array([1, 2, 4])));
});

test('diagnostics keep themselves: sound for two days, text for seven, and never more than the cap', async () => {
  // a store like the desktop's diag/ folder, in memory
  const files = new Map<string, { b: Uint8Array; at: number }>(),
    enc = (d: string | Uint8Array) => (typeof d === 'string' ? new TextEncoder().encode(d) : d);
  (globalThis as any).window = {
    jt: {
      blobs: {
        async put(_a: string, n: string, d: string | Uint8Array, append?: boolean) {
          const was = append ? (files.get(n)?.b ?? new Uint8Array()) : new Uint8Array(),
            x = enc(d),
            b = new Uint8Array(was.length + x.length);
          b.set(was);
          b.set(x, was.length);
          files.set(n, { b, at: Date.now() });
        },
        async list(a: string) {
          return a === 'diag' ? [...files].map(([name, v]) => ({ name, size: v.b.length, at: v.at })) : [];
        },
        async read(_a: string, n: string) {
          return files.get(n)?.b;
        },
        async drop(_a: string, names?: string[]) {
          for (const n of names ?? [...files.keys()]) files.delete(n);
        },
      },
    },
  };
  const { Diag, DIAG_CAP, AUDIO_DAYS, TEXT_DAYS } = await import('../../src/renderer/diag.ts');
  const day = 864e5,
    now = Date.now(),
    put = (n: string, size: number, daysAgo: number) =>
      files.set(n, { b: new Uint8Array(size), at: now - daysAgo * day });
  put('c1.lines.jsonl', 100, TEXT_DAYS + 0.5);
  put('c1.mic-1.webm', 100, AUDIO_DAYS + 0.5);
  put('c2.lines.jsonl', 100, AUDIO_DAYS + 0.5);
  put('c2.mic-1.webm', 100, AUDIO_DAYS - 0.5);
  const d = new Diag();
  await d.sweep(now);
  assert.deepEqual([...files.keys()].sort(), ['c2.lines.jsonl', 'c2.mic-1.webm']);
  // over the cap: the newest stay, up to the cap
  files.clear();
  const big = Math.ceil(DIAG_CAP / 3);
  put('c3.mic-1.webm', big, 0.3);
  put('c4.mic-1.webm', big, 0.2);
  put('c5.mic-1.webm', big, 0.1);
  put('c6.lines.jsonl', 1000, 0);
  await d.sweep(now);
  assert.deepEqual([...files.keys()].sort(), ['c4.mic-1.webm', 'c5.mic-1.webm', 'c6.lines.jsonl']);
  const total = [...files.values()].reduce((s, x) => s + x.b.length, 0);
  assert.ok(total <= DIAG_CAP);
  // the same events as a research recording, each with its time; a report of one call in parts the server takes
  files.clear();
  d.begin({ app: 'test' });
  const line = { key: 'p:1:1', who: 'p'.repeat(64), uid: 1, seq: 1, at: now, text: 'hola', live: false, sec: 1 };
  d.event({ ev: 'line', ...line });
  d.event({ ev: 'asr', stream: 'p'.repeat(64), uid: 1, seq: 1, text: 'hola', asrMs: 120 });
  d.event({ ev: 'tr', s: 'p'.repeat(64), u: 1, q: 1, lang: 'en', text: 'hello', ms: 80 });
  const id = d.end({})!;
  await d.summary();
  const ev = new TextDecoder()
    .decode(files.get(`${id}.events.jsonl`)!.b)
    .trim()
    .split('\n')
    .map(l => JSON.parse(l));
  assert.deepEqual(
    ev.map(e => e.ev),
    ['line', 'asr', 'tr', 'end'],
  );
  assert.ok(
    ev.every(e => typeof e.now === 'number' && typeof e.at === 'number'),
    'every event has its time',
  );
  assert.equal(ev[0].at, now, 'a line keeps its own time, when it was said');
  const { PART_BYTES } = await import('../../src/renderer/diag.ts');
  files.set(`${id}.me-1.webm`, { b: new Uint8Array(PART_BYTES - 1000), at: now });
  files.set(`${id}.pppppppp-1.webm`, { b: new Uint8Array(5000), at: now });
  const parts = await d.bundle({ app: 'test' }, { id, since: now - 6e4, end: now });
  assert.equal(parts.length, 2, 'a long call is sent whole, in parts');
  const first = new TextDecoder('latin1').decode(parts[0]);
  assert.ok(first.includes('about.json') && first.includes('.events.jsonl') && first.includes('.meta.json'));
  assert.ok(parts.every(p => p.length <= PART_BYTES + 4096));
  d.on = false;
  files.clear();
  d.begin({});
  assert.equal(d.active, false);
  assert.equal(files.size, 0);
});

test('a rating after a call is only a count of the day, and only one of three', async () => {
  const { rateStat } = await import('../../server/main.ts'),
    got: string[] = [];
  for (const b of [{ r: 3 }, { r: 1, web: true }, { r: 4 }, { r: '2' }, null, { r: 2, who: 'x'.repeat(64) }])
    rateStat(b, k => got.push(k));
  assert.deepEqual(got, ['rate.3', 'rate.1', 'rate.web.1', 'rate.2']);
});

test('somebody who says no in a call: what was kept of them in it goes, voice, the voices made of their words, lines, and nothing else', async () => {
  const files = (globalThis as any).window.jt.blobs,
    { Diag } = await import('../../src/renderer/diag.ts'),
    d = new Diag(),
    A = 'a'.repeat(64),
    B = 'b'.repeat(64);
  await files.drop('diag');
  d.on = true;
  d.begin({});
  await d.summary(); // what begin() writes is on its way
  const id = (await files.list('diag')).find((x: any) => x.name.endsWith('.meta.json')).name.split('.')[0];
  d.event({ ev: 'line', key: 'x1', who: A, text: 'a' });
  d.event({ ev: 'line', key: 'x2', who: B, text: 'b' });
  d.event({ ev: 'rx', from: B, k: `${A}:1:1`, text: 'a' });
  d.event({ ev: 'tr', s: B, u: 1, q: 1, text: 'b' });
  for (const n of [
    `${id}.aaaaaaaa-1.webm`,
    `${id}.bbbbbbbb-1.webm`,
    `${id}.heard-1.webm`,
    `${id}.tts-aaaaaaaa-en.ogg`,
    `${id}.me-1.webm`,
  ])
    await files.put('diag', n, new Uint8Array(10));
  d.refuse(A);
  d.event({ ev: 'line', key: 'x3', who: A, text: 'after' });
  await d.summary();
  const names = (await files.list('diag')).map((x: any) => x.name).sort(),
    kept = new TextDecoder()
      .decode(await files.read('diag', `${id}.events.jsonl`))
      .trim()
      .split('\n')
      .map(l => JSON.parse(l).key ?? JSON.parse(l).ev);
  assert.deepEqual(
    names.filter((n: string) => n.endsWith('.webm') || n.endsWith('.ogg')),
    [`${id}.bbbbbbbb-1.webm`, `${id}.me-1.webm`],
  );
  assert.deepEqual(kept, ['x2', 'tr']);
  d.end();
});

test('Ogg pages as players read them: the CRC of RFC 3533 and lacing for long packets', async () => {
  const { oggCrc, oggPage, opusHead } = await import('../../src/shared/ogg.ts');
  assert.equal(oggCrc(new TextEncoder().encode('123456789')), 0x89a1897f);
  const head = opusHead(7, 24000);
  assert.equal(new TextDecoder().decode(head.subarray(0, 4)), 'OggS');
  assert.equal(head[5], 2, 'the first page begins the stream');
  const p = oggPage([new Uint8Array(300), new Uint8Array(10)], { serial: 7, seq: 2, granule: 960, last: true });
  assert.deepEqual([...p.subarray(26, 30)], [3, 255, 45, 10]);
  assert.equal(p[5], 4);
  // the stored CRC is that of the page with its CRC field as zero
  const copy = p.slice();
  copy.fill(0, 22, 26);
  assert.equal(new DataView(p.buffer).getUint32(22, true), oggCrc(copy));
});
