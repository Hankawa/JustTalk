import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { deflateSync, gunzipSync, gzipSync } from 'node:zlib';
import {
  CardError,
  getChunk,
  inspect,
  makeIdentityCard,
  makeNameCard,
  merge,
  openIdentityCard,
  pack,
  putChunk,
} from '../../src/shared/card.ts';
/** The smallest real PNG: one pixel. */
const png = (() => {
  const base = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      Buffer.from('0000000049454e44ae426082', 'hex'),
    ]),
    ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return putChunk(putChunk(base, 'IHDR', ihdr), 'IDAT', deflateSync(Buffer.from([0, 255, 128, 0])));
})();
const SK = 'ab'.repeat(32),
  db = {
    sk: SK,
    name: '小林',
    friends: [{ pk: 'f1', name: 'A', state: 'friend' }],
    settings: { ui: 'zh', mic: 'x' },
    dms: { f1: [{ id: '1', at: 1, text: '秘密的话' }] },
    bounds: { width: 3 },
  };
/** as Node writes it */ const hex = (b: Uint8Array) => Buffer.from(b);
const code = (c: string) => (e: any) => e instanceof CardError && e.code === c;
test('an identity travels inside a picture and comes back whole', async () => {
  const card = await makeIdentityCard(png, { db: pack(db, true) }, 'correct horse');
  assert.equal(inspect(card).kind, 'identity');
  assert.ok(getChunk(card, 'IDAT'));
  const back = await openIdentityCard(card, 'correct horse');
  assert.deepEqual(back.db, { sk: SK, name: '小林', friends: db.friends, dms: db.dms, settings: { ui: 'zh' } });
  assert.equal(pack(db, false).dms, undefined);
});
test('nothing can be read or changed without the password', async () => {
  const card = await makeIdentityCard(png, { db: pack(db, true) }, 'correct horse'),
    text = hex(card).toString('latin1');
  for (const s of [SK, Buffer.from(SK, 'hex').toString('latin1'), Buffer.from('小林').toString('latin1'), 'friends'])
    assert.ok(!text.includes(s));
  await assert.rejects(openIdentityCard(card, 'correct horsE'), code('password'));
  const raw = Buffer.from(getChunk(card, 'jtIc')!);
  raw[raw.length - 3] ^= 1;
  await assert.rejects(openIdentityCard(putChunk(png, 'jtIc', raw), 'correct horse'), code('password'));
  await assert.rejects(makeIdentityCard(png, { db }, 'short'), code('weak'));
});
test('two cards of the same person with the same password have nothing in common', async () => {
  const [a, b] = await Promise.all([0, 1].map(() => makeIdentityCard(png, { db: pack(db, true) }, 'correct horse')));
  const tail = (c: Uint8Array) => hex(getChunk(c, 'jtIc')!).subarray(-200).toString('hex');
  assert.notEqual(tail(a), tail(b));
});
test('other pictures, broken files and cards from the future are told apart', async () => {
  assert.throws(() => inspect(png), code('not-a-card'));
  assert.throws(() => inspect(Buffer.from('not a picture at all, just text')), code('not-a-card'));
  const card = await makeIdentityCard(png, { db }, 'correct horse');
  assert.throws(() => inspect(card.subarray(0, card.length - 400)), code('not-a-card')); // cut short: the chunk is gone
  const hurt = Buffer.from(card);
  hurt[hurt.length - 60] ^= 255;
  assert.throws(() => inspect(hurt), code('damaged'));
  const raw = hex(getChunk(card, 'jtIc')!).toString('latin1').replace('{"v":1', '{"v":9');
  assert.throws(() => inspect(putChunk(png, 'jtIc', Buffer.from(raw, 'latin1'))), code('newer'));
  const greedy = hex(getChunk(card, 'jtIc')!).toString('latin1').replace('"n":131072', '"n":1073741824');
  assert.throws(() => inspect(putChunk(png, 'jtIc', Buffer.from(greedy, 'latin1'))), code('damaged'));
});
test('a name card holds the friend code and no secret', () => {
  const c = makeNameCard(png, 'jt1abc', '小林');
  assert.deepEqual(inspect(c), { kind: 'name', code: 'jt1abc', name: '小林' });
});
test('an old card never takes anything away from the same person', () => {
  const here = {
      sk: SK,
      name: '新名字',
      profileAt: 20,
      friends: [
        { pk: 'f1', name: 'A', state: 'friend', note: '阿A' },
        { pk: 'f2', name: 'B', state: 'friend' },
      ],
      groups: [{ secret: 'g', name: '新群名', metaAt: 9, members: [{ pk: 'f1' }] }],
      dms: { f1: [{ id: '2', at: 2, text: 'b' }] },
      settings: { mic: 'm1', theme: 'dark' },
      learned: { n: 50 },
      voice: { id: 'new' },
    },
    card = {
      sk: SK,
      name: '旧名字',
      profileAt: 10,
      friends: [
        { pk: 'f1', name: 'A', state: 'out', note: '旧备注' },
        { pk: 'f3', name: 'C', state: 'friend' },
      ],
      groups: [
        { secret: 'g', name: '旧群名', metaAt: 3, members: [{ pk: 'f3' }] },
        { secret: 'h', name: 'H', members: [] },
      ],
      dms: {
        f1: [
          { id: '1', at: 1, text: 'a' },
          { id: '2', at: 2, text: 'b', out: 'x' },
        ],
      },
      learned: { n: 5 },
      voice: { id: 'old' },
      settings: { theme: 'light' },
    };
  const m = merge(here, card, true);
  assert.equal(m.name, '新名字');
  assert.deepEqual(m.friends.map((f: any) => f.pk).sort(), ['f1', 'f2', 'f3']);
  assert.equal(m.friends.find((f: any) => f.pk === 'f1').note, '阿A');
  assert.equal(m.friends.find((f: any) => f.pk === 'f1').state, 'friend');
  assert.equal(m.groups.find((g: any) => g.secret === 'g').name, '新群名');
  assert.equal(m.groups.find((g: any) => g.secret === 'g').members.length, 2);
  assert.deepEqual(
    m.dms.f1.map((x: any) => [x.id, x.out]),
    [
      ['1', undefined],
      ['2', 'x'],
    ],
  );
  assert.equal(m.voice.id, 'new');
  assert.equal(m.settings.theme, 'dark');
  const same = (x: unknown) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(same(merge(same(m), card, true)), same(m)); // doing it twice changes nothing
});
test('on a new computer the card brings the person, the computer keeps its devices', () => {
  const m = merge(
    {
      bounds: { width: 5 },
      settings: { mic: 'local mic', theme: 'light' },
      modelsDir: 'D:/m',
      sk: 'cd'.repeat(32),
      friends: [{ pk: 'z' }],
    },
    { sk: SK, name: 'x', friends: [], settings: { theme: 'dark' } },
    false,
  );
  assert.equal(m.sk, SK);
  assert.deepEqual(m.friends, []);
  assert.deepEqual(m.settings, { theme: 'dark', mic: 'local mic' });
  assert.equal(m.modelsDir, 'D:/m');
  assert.equal(m.onboarded, true);
});
test('cards written by 0.2.2 can be read, and 0.2.2 can read ours', async () => {
  // 0.2.2 used the functions of Node: the same steps, written down once more and independently
  const pw = 'correct horse',
    key = (k: any) => scryptSync(pw, Buffer.from(k.salt, 'base64'), 32, { N: k.n, r: k.r, p: k.p, maxmem: 1 << 30 });
  const kdf = { n: 1 << 17, r: 8, p: 1, salt: randomBytes(16).toString('base64') },
    iv = randomBytes(12),
    head = Buffer.from(JSON.stringify({ v: 1, at: 5, kdf, iv: iv.toString('base64') }) + '\n'),
    c = createCipheriv('aes-256-gcm', key(kdf), iv);
  c.setAAD(head);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify({ db: pack(db, true) }))), c.final()]),
    old = putChunk(png, 'jtIc', Buffer.concat([head, c.getAuthTag(), body]));
  assert.equal((await openIdentityCard(old, pw)).db.sk, SK);
  const raw = hex(getChunk(await makeIdentityCard(png, { db: pack(db, true) }, pw), 'jtIc')!),
    i = raw.indexOf(10),
    h = JSON.parse(raw.toString('utf8', 0, i)),
    d = createDecipheriv('aes-256-gcm', key(h.kdf), Buffer.from(h.iv, 'base64'));
  d.setAAD(raw.subarray(0, i + 1));
  d.setAuthTag(raw.subarray(i + 1, i + 17));
  const back = JSON.parse(gunzipSync(Buffer.concat([d.update(raw.subarray(i + 17)), d.final()])).toString());
  assert.equal(back.db.name, '小林');
});
// ---- voices never travel in a card or a sign-in link (0.7.2) ------------------------------------------------------------------
const VOICE = { v: 2, id: 'mine', spk: 'x' },
  LEARNED = { n: 40, w: 3, hold: [{ spk: 'somebody else at the table' }] };
test('a card carries the identity, friends, groups and settings, but no voice and nothing learned', async () => {
  const full = {
    ...db,
    voice: VOICE,
    learned: LEARNED,
    voiceGone: 7,
    groups: [{ secret: 'g', name: 'G', members: [] }],
  };
  for (const talks of [true, false]) {
    const p = pack(full, talks);
    assert.equal(p.voice, undefined);
    assert.equal(p.learned, undefined);
    assert.equal(p.voiceGone, 7);
    assert.deepEqual(p.groups, full.groups);
    assert.deepEqual(p.friends, full.friends);
    assert.deepEqual(p.settings, { ui: 'zh' });
  }
  assert.equal(full.voice, VOICE); // what is here stays here
  const back = await openIdentityCard(
    await makeIdentityCard(png, { db: pack(full, true) }, 'correct horse'),
    'correct horse',
  );
  assert.ok(!('voice' in back.db) && !('learned' in back.db));
});
test('a card made before 0.7.2 still opens, without the voice it carried', async () => {
  const old = await makeIdentityCard(
    png,
    { db: { ...pack(db, true), voice: VOICE, learned: LEARNED } },
    'correct horse',
  );
  const back = await openIdentityCard(old, 'correct horse');
  assert.equal(back.db.sk, SK);
  assert.equal(back.db.name, '小林');
  assert.deepEqual(back.db.friends, db.friends);
  assert.ok(!('voice' in back.db) && !('learned' in back.db));
});
test('restoring a card never revives a deleted voice, and a voice made afterwards stays', () => {
  const card = { sk: SK, name: '小林', voice: VOICE, learned: LEARNED, settings: {} }; // as an old card would hold it
  // the person deleted their voice here
  const deleted = merge({ sk: SK, name: '小林', voiceGone: 100, settings: {} }, card, true);
  assert.equal(deleted.voice, undefined);
  assert.equal(deleted.learned, undefined);
  assert.equal(deleted.voiceGone, 100);
  // and recorded a new one afterwards
  const again = merge(
    { sk: SK, voice: { ...VOICE, id: 'new' }, learned: { n: 2 }, voiceGone: 100, settings: {} },
    card,
    true,
  );
  assert.equal(again.voice.id, 'new');
  assert.equal(again.learned.n, 2);
  // the deletion travels with a later card: the newest one counts
  assert.equal(merge({ sk: SK, voiceGone: 50, settings: {} }, { ...card, voiceGone: 100 }, true).voiceGone, 100);
  assert.equal(merge({ sk: SK, voiceGone: 150, settings: {} }, { ...card, voiceGone: 100 }, true).voiceGone, 150);
  // on a new computer, or replacing somebody else: neither the card's voice nor the other identity's stays
  const fresh = merge({ settings: {} }, { ...card, voiceGone: 100 }, false);
  assert.ok(!('voice' in fresh) && !('learned' in fresh));
  assert.equal(fresh.voiceGone, 100);
  const other = merge({ sk: 'cd'.repeat(32), voice: VOICE, learned: LEARNED, voiceGone: 9, settings: {} }, card, false);
  assert.ok(!('voice' in other) && !('learned' in other) && !('voiceGone' in other));
});
