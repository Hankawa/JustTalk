// Pictures explained by a vision model (server/cloud/picture.ts, 0.6.7): who may ask, the fund's limits before anything is spent, what is kept and
// for whom, and that the conversation is never kept. The provider here is a stand-in; nothing leaves the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';
import { KIND, PictureService } from '../../server/cloud/picture.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** the answers of these tests are whole ones, not `more` */
const whole = (r: any) => r as { ok: boolean; seen: any; kept: boolean; here?: string; e?: string };
function service(answer: (body: any) => any, limits = { day: 1, month: 5, personDay: 0.05 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-pic-')),
    calls: any[] = [];
  const s = new PictureService({
    key: 'test-key-0123456789',
    file: path.join(dir, 'p.db'),
    limits,
    fetch: (async (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      calls.push(b);
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(answer(b)) } }],
          usage: { prompt_tokens: 1500, completion_tokens: 300 },
        }),
      );
    }) as any,
  });
  return { s, calls };
}
function ask(
  sk: Uint8Array,
  h: string,
  o: { img?: string; ctx?: { w: string; t: string }[]; p?: string; lang?: string } = {},
) {
  const ev = finalizeEvent(
    {
      kind: KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['h', h],
        ['l', o.lang ?? 'zh'],
        ['x', sha((o.img ?? '') + JSON.stringify(o.ctx ?? []) + (o.p ?? ''))],
        ['n', Math.random().toString(36).slice(2)],
      ],
      content: '',
    },
    sk,
  );
  return { ev, ...o };
}
const MEME = {
  public: true,
  text: [{ o: 'This is fine', t: '这很好' }],
  what: '着火的房间里一只狗在喝咖啡',
  joke: '明明糟透了还装没事',
  origin: '网络漫画',
  use: '自嘲',
  here: '可能是在说：项目一团糟，但只能苦笑',
};
const H = 'a'.repeat(64);

test('a public picture is explained once; the next one who has it pays only for what it means in their conversation', async () => {
  const { s, calls } = service(b => (Array.isArray(b.messages[0].content) ? MEME : { here: '可能是在说：又要加班了' }));
  const a = generateSecretKey(),
    b = generateSecretKey();
  const first = whole(await s.ask(ask(a, H, { img: 'AAAA', ctx: [{ w: 'A', t: 'server down again' }], p: 'A' })));
  assert.ok(first.ok && first.seen.what && first.kept && first.here?.includes('可能'));
  assert.equal(calls.length, 1);
  assert.match(JSON.stringify(calls[0]), /letters instead of names/);
  // without the picture: the server knows it already
  const again = whole(await s.ask(ask(b, H)));
  assert.ok(again.ok && again.kept && !again.here);
  assert.equal(calls.length, 1, 'no call for a known picture without a conversation');
  const ctx = whole(await s.ask(ask(b, H, { ctx: [{ w: 'B', t: '老板又改需求了' }], p: 'B' })));
  assert.ok(ctx.ok && ctx.here === '可能是在说：又要加班了');
  assert.equal(calls.length, 2);
  assert.equal(typeof calls[1].messages[0].content, 'string', 'the second call carries words only, no picture');
  // what was said is not kept anywhere: only the explanation of the picture
  const db = fs.readFileSync((s as any).o.file);
  assert.ok(!db.includes(Buffer.from('老板')) && !db.includes(Buffer.from('server down')));
  s.close();
});
test('a private picture is not kept, and the server asks for a picture it does not know', async () => {
  const { s, calls } = service(() => ({ ...MEME, public: false }));
  const a = generateSecretKey();
  assert.deepEqual(await s.ask(ask(a, H)), { ok: false, e: 'need-image' });
  const r = whole(await s.ask(ask(a, H, { img: 'AAAA' })));
  assert.ok(r.ok && !r.kept);
  assert.deepEqual(await s.ask(ask(a, H)), { ok: false, e: 'need-image' }, 'nothing kept');
  assert.equal(calls.length, 1);
  s.close();
});
test('nothing is spent beyond the limits, and a request counts once', async () => {
  const { s, calls } = service(() => MEME, { day: 1, month: 5, personDay: 0.0033 });
  const a = generateSecretKey();
  const one = ask(a, 'b'.repeat(64), { img: 'AAAA' });
  assert.ok((await s.ask(one)).ok);
  assert.deepEqual(await s.ask(one), { ok: false, e: 'bad' }, 'the same signed request again');
  const r = await s.ask(ask(a, 'c'.repeat(64), { img: 'AAAA' }));
  assert.deepEqual(r, { ok: false, e: 'person-day' });
  assert.equal(calls.length, 1);
  s.setLimit('month', 0);
  assert.deepEqual(await s.ask(ask(generateSecretKey(), 'd'.repeat(64), { img: 'AAAA' })), { ok: false, e: 'off' });
  // the picture belongs to the signature: another picture under the same signature is refused
  const forged = { ...ask(a, 'e'.repeat(64), { img: 'AAAA' }), img: 'BBBB' };
  assert.deepEqual(await s.ask(forged), { ok: false, e: 'bad' });
  s.close();
});
test('a picture too big for one request arrives in pieces under one signature', async () => {
  const { s, calls } = service(() => MEME);
  const a = generateSecretKey(),
    img = 'QUJD'.repeat(30),
    whole1 = ask(a, 'f'.repeat(64), { img }),
    piece = (i: number) => ({ ...whole1, img: img.slice(i * 40, (i + 1) * 40), i, n: 3 });
  assert.deepEqual(await s.ask(piece(2)), { ok: true, more: true });
  assert.deepEqual(await s.ask(piece(0)), { ok: true, more: true });
  const r = whole(await s.ask(piece(1)));
  assert.ok(r.ok && r.seen.what);
  assert.equal(calls.length, 1);
  assert.match(JSON.stringify(calls[0]), new RegExp(img));
  // pieces of another picture under the same signature do not check out
  const other = ask(a, '9'.repeat(64), { img });
  await s.ask({ ...other, img: 'XXXX', i: 0, n: 2 });
  assert.deepEqual(await s.ask({ ...other, img: img.slice(4), i: 1, n: 2 }), { ok: false, e: 'bad' });
  s.close();
});
