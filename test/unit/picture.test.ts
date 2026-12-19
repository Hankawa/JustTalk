// Pictures explained (server/cloud/picture.ts): who may ask, the fund's limits before anything is spent; look, research and explain; what is kept, for
// whom and for how long: public knowledge shared by every picture of a meme, nothing of private pictures, never the conversation. The provider is a
// stand-in that answers each step; nothing leaves the test.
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
function service(answer: (body: any) => any, limits = { day: 1, month: 5, personDay: 0.05 }, clock?: { t: number }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-pic-')),
    calls: any[] = [];
  const s = new PictureService({
    key: 'test-key-0123456789',
    file: path.join(dir, 'p.db'),
    limits,
    ...(clock ? { now: () => clock.t } : {}),
    fetch: (async (_u: string, init: any) => {
      const b = JSON.parse(init.body);
      calls.push(b);
      const a = answer(b),
        message = a?.__pages
          ? {
              content: JSON.stringify(a.body),
              server_tool_calls: [
                {
                  calls: [
                    { action: { type: 'search' }, sources: a.__pages.map((url: string) => ({ url, title: 't' })) },
                  ],
                },
              ],
            }
          : { content: JSON.stringify(a) };
      return new Response(
        JSON.stringify({ choices: [{ message }], usage: { prompt_tokens: 1500, completion_tokens: 300 } }),
      );
    }) as any,
  });
  return { s, calls };
}
function ask(
  sk: Uint8Array,
  h: string,
  o: { img?: string; ctx?: { w: string; t: string }[]; p?: string; lang?: string; at?: number } = {},
) {
  const ev = finalizeEvent(
    {
      kind: KIND,
      created_at: Math.floor((o.at ?? Date.now()) / 1000),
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
  const { at: _, ...rest } = o;
  return { ev, ...rest };
}
/** which step a request is */
const step = (b: any) =>
  Array.isArray(b.messages[0].content)
    ? 'look'
    : b.tools
      ? 'research'
      : /Is the picture one of these/.test(b.messages[0].content)
        ? 'match'
        : /Explain a picture/.test(b.messages[0].content)
          ? 'explain'
          : 'here';
const LOOK = {
  public: true,
  text: [],
  scene: 'A person from behind in a wide stance, black top, white suspenders',
  clues: ['white suspenders over a black top', 'wide-legged stance'],
  associations: ['white suspenders: signature outfit of a viral idol dance clip'],
  candidates: [{ name: 'suspenders dance meme', why: 'outfit' }],
  queries: ['背带裤 梗'],
};
const FOUND = {
  found: true,
  certain: true,
  name: '鸡你太美',
  aliases: ['只因你太美', 'Ji Ni Tai Mei'],
  kind: 'meme',
  what: 'A meme from an idol self-introduction clip.',
  origin: 'A talent show, 2018.',
  why_funny: 'A misheard lyric.',
  use: 'Teasing someone who shows off.',
  uncertain: [],
};
const EXPLAIN = {
  title: '鸡你太美',
  text: [],
  what: '一张经典梗图',
  joke: '空耳',
  origin: '选秀节目',
  use: '调侃',
  here: '可能是在调侃',
};
/** a stand-in that knows the meme; `sites`: the pages its search returns */
const provider =
  (o: { sites?: string[]; pub?: boolean; look?: object } = {}) =>
  (b: any) => {
    const k = step(b);
    if (k === 'look') return { ...LOOK, ...o.look, public: o.pub ?? true };
    if (k === 'research')
      return { __pages: o.sites ?? ['https://baike.example.cn/a', 'https://wiki.example.org/b'], body: FOUND };
    if (k === 'match')
      return {
        match: /鸡你太美/.test(b.messages[0].content) ? b.messages[0].content.match(/"id":"([0-9a-f]+)"/)?.[1] : null,
      };
    if (k === 'explain') return EXPLAIN;
    return { here: '可能是在说：又要加班了' };
  };
const H = 'a'.repeat(64);

test('a meme is looked at, researched on the web and explained; the next one who has it pays only for what it means in their talk', async () => {
  const { s, calls } = service(provider());
  const a = generateSecretKey(),
    b = generateSecretKey();
  assert.deepEqual(await s.ask(ask(a, H)), { ok: false, e: 'need-image' });
  const first = whole(await s.ask(ask(a, H, { img: 'AAAA', ctx: [{ w: 'A', t: 'server down again' }], p: 'A' })));
  assert.ok(first.ok && first.kept && first.seen.title === '鸡你太美' && first.here?.includes('可能'));
  assert.deepEqual(calls.map(step), ['look', 'research', 'explain']);
  assert.deepEqual(first.seen.sources, [
    { site: 'baike.example.cn', url: 'https://baike.example.cn/a' },
    { site: 'wiki.example.org', url: 'https://wiki.example.org/b' },
  ]);
  // the conversation goes to the explanation only: never to the look, never to a search
  assert.ok(!/server down/.test(JSON.stringify(calls[0])) && !/server down/.test(JSON.stringify(calls[1])));
  assert.match(JSON.stringify(calls[2]), /letters instead of names/);
  // the same picture again: nothing new to pay without a conversation, words only with one
  assert.ok(whole(await s.ask(ask(b, H))).kept);
  assert.equal(calls.length, 3);
  const ctx = whole(await s.ask(ask(b, H, { ctx: [{ w: 'B', t: '老板又改需求了' }], p: 'B' })));
  assert.equal(ctx.here, '可能是在说：又要加班了');
  assert.deepEqual(calls.slice(3).map(step), ['here']);
  // what was said is kept nowhere
  const db = fs.readFileSync((s as any).o.file);
  assert.ok(!db.includes(Buffer.from('老板')) && !db.includes(Buffer.from('server down')));
  s.close();
});
test('another picture of the same meme finds the knowledge again: no second research', async () => {
  const { s, calls } = service(provider());
  const a = generateSecretKey();
  await s.ask(ask(a, H, { img: 'AAAA' }));
  calls.length = 0;
  // a crop of it with the same clues and no name: found by its signs, the model confirms
  const r = whole(await s.ask(ask(a, 'b'.repeat(64), { img: 'BBBB' })));
  assert.ok(r.ok && r.seen.title === '鸡你太美');
  assert.deepEqual(calls.map(step), ['look', 'match', 'explain'], 'a match instead of a research');
  s.close();
});
test('what one site says is used for this picture but not kept as knowledge', async () => {
  const { s, calls } = service(provider({ sites: ['https://one.example.com/a', 'https://one.example.com/b'] }));
  const a = generateSecretKey();
  assert.ok(whole(await s.ask(ask(a, H, { img: 'AAAA' }))).seen.title);
  calls.length = 0;
  await s.ask(ask(a, 'c'.repeat(64), { img: 'CCCC' }));
  assert.deepEqual(calls.map(step), ['look', 'research', 'explain'], 'nothing to find again: researched anew');
  assert.equal(s.report().knowledge, 0);
  s.close();
});
test('a private picture is explained, never researched, and nothing of it is kept', async () => {
  const { s, calls } = service(provider({ pub: false }));
  const a = generateSecretKey();
  const r = whole(await s.ask(ask(a, H, { img: 'AAAA' })));
  assert.ok(r.ok && !r.kept);
  assert.deepEqual(calls.map(step), ['look', 'explain']);
  assert.deepEqual(await s.ask(ask(a, H)), { ok: false, e: 'need-image' }, 'nothing kept');
  s.close();
});
test('nothing is spent beyond the limits, and a request counts once', async () => {
  const { s, calls } = service(provider({ pub: false }), { day: 1, month: 5, personDay: 0.006 });
  const a = generateSecretKey();
  const one = ask(a, 'b'.repeat(64), { img: 'AAAA' });
  assert.ok((await s.ask(one)).ok);
  assert.deepEqual(await s.ask(one), { ok: false, e: 'bad' }, 'the same signed request again');
  const n = calls.length;
  assert.deepEqual(await s.ask(ask(a, 'c'.repeat(64), { img: 'AAAA' })), { ok: false, e: 'person-day' });
  assert.equal(calls.length, n, 'refused before any call');
  s.setLimit('month', 0);
  assert.deepEqual(await s.ask(ask(generateSecretKey(), 'd'.repeat(64), { img: 'AAAA' })), { ok: false, e: 'off' });
  // the picture belongs to the signature: another picture under the same signature is refused
  const forged = { ...ask(a, 'e'.repeat(64), { img: 'AAAA' }), img: 'BBBB' };
  assert.deepEqual(await s.ask(forged), { ok: false, e: 'bad' });
  s.close();
});
test('a picture too big for one request arrives in pieces under one signature', async () => {
  const { s, calls } = service(provider({ pub: false }));
  const a = generateSecretKey(),
    img = 'QUJD'.repeat(30),
    whole1 = ask(a, 'f'.repeat(64), { img }),
    piece = (i: number) => ({ ...whole1, img: img.slice(i * 40, (i + 1) * 40), i, n: 3 });
  assert.deepEqual(await s.ask(piece(2)), { ok: true, more: true });
  assert.deepEqual(await s.ask(piece(0)), { ok: true, more: true });
  const r = whole(await s.ask(piece(1)));
  assert.ok(r.ok && r.seen.what);
  assert.match(JSON.stringify(calls[0]), new RegExp(img));
  // pieces of another picture under the same signature do not check out
  const other = ask(a, '9'.repeat(64), { img });
  await s.ask({ ...other, img: 'XXXX', i: 0, n: 2 });
  assert.deepEqual(await s.ask({ ...other, img: img.slice(4), i: 1, n: 2 }), { ok: false, e: 'bad' });
  s.close();
});
test('a picture whose look names the meme by one of its aliases takes the knowledge straight away', async () => {
  let look: object = {};
  const { s, calls } = service(b => provider({ look })(b));
  const a = generateSecretKey();
  await s.ask(ask(a, H, { img: 'AAAA' }));
  look = {
    candidates: [{ name: '只因你太美', why: 'the outfit' }],
    clues: ['something else entirely'],
    associations: [],
  };
  calls.length = 0;
  const r = whole(await s.ask(ask(a, 'd'.repeat(64), { img: 'DDDD' })));
  assert.equal(r.seen.title, '鸡你太美');
  assert.deepEqual(calls.map(step), ['look', 'explain'], 'no match call, no research');
  s.close();
});
test('what research did not find is looked for again after a day, and says so meanwhile', async () => {
  const clock = { t: Date.now() };
  let found = false;
  const { s, calls } = service(
    b =>
      step(b) === 'research'
        ? { __pages: ['https://a.example/x', 'https://b.example/y'], body: found ? FOUND : { found: false } }
        : provider()(b),
    undefined,
    clock,
  );
  const a = generateSecretKey();
  const miss = whole(await s.ask(ask(a, H, { img: 'AAAA' })));
  assert.ok(miss.ok && miss.seen.unfound && !miss.seen.sources);
  assert.deepEqual(calls.map(step), ['look', 'research', 'explain']);
  // the same day: the kept explanation, nothing paid
  calls.length = 0;
  assert.ok(whole(await s.ask(ask(a, H))).seen.unfound);
  assert.equal(calls.length, 0);
  // a day later: research again, no picture needed
  clock.t += 864e5 + 1;
  found = true;
  const hit = whole(await s.ask(ask(a, H, { at: clock.t })));
  assert.equal(hit.seen.title, '鸡你太美');
  assert.ok(!hit.seen.unfound && hit.seen.sources?.length === 2);
  assert.deepEqual(calls.map(step), ['research', 'explain']);
  s.close();
});
test('explanations kept before research existed are made again', async () => {
  const { s, calls } = service(provider());
  const old = { text: [], what: 'a man in suspenders', joke: '', origin: '', use: '' };
  (s as any).db
    .prepare('INSERT INTO kept VALUES (?, ?, ?, ?, ?, 0)')
    .run(H, 'zh', JSON.stringify(old), Date.now(), Date.now());
  const a = generateSecretKey();
  assert.deepEqual(await s.ask(ask(a, H)), { ok: false, e: 'need-image' }, 'the old explanation is not served');
  const r = whole(await s.ask(ask(a, H, { img: 'AAAA' })));
  assert.equal(r.seen.title, '鸡你太美');
  assert.ok(!('v' in r.seen), 'the mark stays on the server');
  assert.deepEqual(calls.map(step), ['look', 'research', 'explain']);
  s.close();
});
test('what research only thinks likely is explained as probable, and not kept for other pictures', async () => {
  const { s, calls } = service(b =>
    step(b) === 'research'
      ? { __pages: ['https://a.example/x', 'https://b.example/y'], body: { ...FOUND, certain: false } }
      : provider()(b),
  );
  const r = whole(await s.ask(ask(generateSecretKey(), H, { img: 'AAAA' })));
  assert.ok(r.ok && r.seen.sources?.length === 2 && !r.seen.unfound);
  assert.match(JSON.stringify(calls.find(b => step(b) === 'explain')), /identity_confirmed\\":false/);
  assert.equal(s.report().knowledge, 0);
  s.close();
});
