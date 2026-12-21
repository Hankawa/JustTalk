// "什么意思？" (server/cloud/picture.ts): who may ask, the funds' limits before anything is spent, and what a picture may be called. Only visual
// evidence (Google Lens matches the picture check confirms) names a picture; research explains that name and never changes it; without evidence the
// answer says so. The community's Lens searches are counted, shown and kept honest by SerpApi's own counter. Texts are explained, their references
// researched without them, and nothing of them is kept. DeepSeek and SerpApi are stand-ins here; nothing leaves the test.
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
const whole = (r: any) =>
  r as {
    ok: boolean;
    seen: any;
    kept: boolean;
    here?: string;
    e?: string;
    lens?: { left: number; of: number };
    n?: string;
  };
/** which step a DeepSeek request is */
const step = (b: any) => {
  const c = b.messages.at(-1).content,
    s = typeof c === 'string' ? c : JSON.stringify(c);
  if (b.tools) return /Somebody wrote/.test(s) ? 'reference' : 'research';
  if (/Visual search returns pictures/.test(s)) return 'same';
  if (Array.isArray(c)) return 'look';
  if (/did not quite get/.test(s)) return 'meaning';
  if (/Translate the words/.test(s)) return 'words';
  if (/What is known about it/.test(s)) return 'here';
  return 'explain';
};
const LOOK = { public: true, text: [], scene: 'A pink-haired chibi peeks over a newspaper' };
const MATCHES = [
  { title: 'Doro表情包分享 - TapTap', link: 'https://www.taptap.cn/a', thumbnail: 'https://thumb.test/1' },
  { title: '不是在偷看 - OP.GG', link: 'https://op.gg/b', thumbnail: 'https://thumb.test/2' },
  { title: 'LinkedIn profiles', link: 'https://linkedin.com/c', thumbnail: 'https://thumb.test/3' },
];
const FOUND = {
  found: true,
  certain: true,
  name: 'Dorothy fan character',
  aliases: ['桃乐丝'],
  kind: 'character',
  what: 'A fan-made character from NIKKE.',
  subject_line: 'Doro is a round fan-made creature based on a NIKKE character.',
  origin: 'NIKKE fans, 2024.',
  why_funny: 'Blank stare.',
  use: 'Pretending not to watch.',
  uncertain: [],
};
type Stand = {
  look?: object;
  same?: object;
  research?: object;
  sites?: string[];
  meaning?: object;
  lens?: { used?: number; of?: number; matches?: object[] };
};
/** DeepSeek and SerpApi, standing in; `o` may change between requests */
function service(
  o: Stand = {},
  limits = { day: 1, month: 5, personDay: 0.05 },
  lens = { month: 250, personDay: 5 },
  clock?: { t: number },
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-pic-')),
    calls: any[] = [],
    serp: string[] = [];
  const s = new PictureService({
    key: 'test-key-0123456789',
    file: path.join(dir, 'p.db'),
    limits,
    lens: { key: 'serp-key-0123456789', base: 'https://serp.test', ...lens },
    // every name is a public address here: no real lookups in tests
    resolve: async () => ['93.184.216.34'],
    ...(clock ? { now: () => clock.t } : {}),
    fetch: (async (u: any, init: any) => {
      const url = String(u);
      // the matching pages say what they are (pages.ts reads them)
      if (url === 'https://www.taptap.cn/a')
        return new Response(
          '<html><head><meta property="og:title" content="Doro表情包分享"><meta name="keywords" content="Doro,看报纸,妮姬"></head></html>',
          { headers: { 'content-type': 'text/html' } },
        );
      if (/^https:\/\/(op\.gg|linkedin\.com)\//.test(url)) return new Response('no', { status: 404 });
      if (url.startsWith('https://thumb.test/'))
        return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
      if (url.startsWith('https://serp.test')) {
        const p = new URL(url).pathname;
        serp.push(p);
        if (p === '/account.json')
          return Response.json({ this_month_usage: o.lens?.used ?? 0, searches_per_month: o.lens?.of ?? 250 });
        if (p === '/image') return Response.json({ image_id: 'img-1' });
        return Response.json({ visual_matches: o.lens?.matches ?? MATCHES });
      }
      const b = JSON.parse(init.body);
      calls.push(b);
      const k = step(b);
      const a: any =
        k === 'look'
          ? { ...LOOK, ...o.look }
          : k === 'same'
            ? (o.same ?? {
                same: [1, 2],
                work: '胜利女神：妮姬',
                subject: 'Doro',
                form: 'fan creation',
                series: '',
                moment: '',
              })
            : k === 'research' || k === 'reference'
              ? { __pages: o.sites ?? ['https://baike.test/a', 'https://wiki.test/b'], body: o.research ?? FOUND }
              : k === 'words'
                ? { text: [{ o: 'NEW', t: '新' }] }
                : k === 'meaning'
                  ? (o.meaning ?? {
                      what: '他在开玩笑',
                      points: [{ t: 'touch grass', n: '去外面走走' }],
                      tone: '调侃',
                      missed: '',
                      lookup: [],
                    })
                  : k === 'here'
                    ? { here: '可能是在说：又要加班了' }
                    : // the explainer repeats the identity it was given, as a well-behaved one does
                      {
                        title: ((t: string) =>
                          JSON.parse(/\\"series\\":(\\"[^\\]*\\")/.exec(t)?.[1].replace(/\\"/g, '"') ?? '""') ||
                          JSON.parse(/\\"subject\\":(\\"[^\\]*\\")/.exec(t)?.[1].replace(/\\"/g, '"') ?? '""'))(
                          JSON.stringify(b),
                        ),
                        lead: '一个同人角色',
                        notes: [{ h: '笑点', t: '假装在看报纸' }],
                        text: [],
                        here: '可能是在偷看',
                      };
      const message = a?.__pages
        ? {
            content: JSON.stringify(a.body),
            server_tool_calls: [
              {
                calls: [{ action: { type: 'search' }, sources: a.__pages.map((url: string) => ({ url, title: 't' })) }],
              },
            ],
          }
        : { content: JSON.stringify(a) };
      return Response.json({
        choices: [{ message, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1500, completion_tokens: 300 },
      });
    }) as any,
  });
  return { s, calls, serp, steps: () => calls.map(step), file: path.join(dir, 'p.db') };
}
function ask(
  sk: Uint8Array,
  h: string,
  o: {
    img?: string;
    ctx?: { w: string; t: string }[];
    p?: string;
    lang?: string;
    at?: number;
    redo?: boolean;
    v?: number;
    /** the person says it is public and agrees to a web search (0.6.26); `sign: false` leaves it out of the signature */
    web?: boolean;
    sign?: boolean;
  } = {},
) {
  const ev = finalizeEvent(
    {
      kind: KIND,
      created_at: Math.floor((o.at ?? Date.now()) / 1000),
      tags: [
        ['h', h],
        ['l', o.lang ?? 'zh'],
        [
          'x',
          sha((o.img ?? '') + JSON.stringify(o.ctx ?? []) + (o.p ?? '') + (o.web && o.sign !== false ? '\nweb' : '')),
        ],
        ['n', Math.random().toString(36).slice(2)],
      ],
      content: '',
    },
    sk,
  );
  const { at: _, sign: __, ...rest } = o;
  return { v: 4, ...rest, ev };
}
function askText(
  sk: Uint8Array,
  text: string,
  o: { tr?: string; ctx?: { w: string; t: string }[]; p?: string; known?: { w: string; g: string }[] } = {},
) {
  const ev = finalizeEvent(
    {
      kind: KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ['h', sha(text)],
        ['l', 'zh'],
        ['x', sha(text + '\n' + (o.tr ?? '') + '\n' + JSON.stringify(o.ctx ?? []) + (o.p ?? ''))],
        ['n', Math.random().toString(36).slice(2)],
      ],
      content: '',
    },
    sk,
  );
  return { v: 4, text, ...o, ev };
}
const H = 'a'.repeat(64);

test('a sticker is named only by pictures that match it, researched under that name, and the next person needs no search', async () => {
  const t = service({ research: FOUND });
  const a = generateSecretKey(),
    b = generateSecretKey();
  assert.deepEqual(await t.s.ask(ask(a, H)), { ok: false, e: 'need-image' });
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA', ctx: [{ w: 'A', t: 'server down again' }], p: 'A' })));
  assert.ok(r.ok && r.kept);
  assert.deepEqual(t.steps(), ['look', 'same', 'research', 'explain']);
  assert.equal(r.seen.title, 'Doro', 'the name the matching pages give, not the one research prefers');
  // the pages that show the same picture come first: they are why it has this name; the unrelated look-alike is not among them
  assert.deepEqual(
    r.seen.sources.map((x: any) => x.site),
    ['taptap.cn', 'op.gg', 'baike.test', 'wiki.test'],
  );
  assert.equal(r.lens?.left, 249);
  assert.equal(t.serp.filter(p => p === '/search.json').length, 1);
  // the picture check saw the picture and the thumbnails; the conversation went nowhere but into the explanation
  const same = JSON.stringify(t.calls[1]);
  assert.ok(/data:image\/png;base64,AQID/.test(same) && !/server down/.test(same));
  assert.ok(!/server down/.test(JSON.stringify(t.calls[2])), 'never into research');
  // knowledge is kept under the name visual evidence gave; what research called it becomes an alias
  const lore = (t.s as any).db.prepare('SELECT card FROM lore').get();
  assert.equal(JSON.parse(lore.card).name, 'Doro');
  assert.ok(JSON.parse(lore.card).aliases.includes('Dorothy fan character'));
  // the next person: no picture, no search, no look; only what it may mean in their talk
  t.calls.length = 0;
  const again = whole(await t.s.ask(ask(b, H, { ctx: [{ w: 'B', t: '老板又改需求了' }], p: 'B' })));
  assert.ok(again.ok && again.kept && again.seen.title === 'Doro' && again.here?.includes('可能'));
  assert.deepEqual(t.steps(), ['here']);
  assert.equal(t.serp.filter(p => p === '/search.json').length, 1);
  const db = fs.readFileSync(t.file);
  assert.ok(!db.includes(Buffer.from('老板')) && !db.includes(Buffer.from('server down')));
  t.s.close();
});
test('a name the matches do not support, or a generic one, names nothing: the answer says it cannot tell', async () => {
  for (const same of [
    { same: [1], subject: 'Doro' },
    { same: [1, 2], subject: '表情包' },
    { same: [1, 2], subject: '', series: 'meme' },
  ]) {
    const t = service({ same, look: { text: ['NEW'] } });
    const r = whole(await t.s.ask(ask(generateSecretKey(), H, { img: 'AAAA' })));
    assert.ok(r.ok && r.seen.unknown && !r.seen.title && !r.seen.what, JSON.stringify(same));
    assert.deepEqual(r.seen.text, [{ o: 'NEW', t: '新' }], 'its words are still translated');
    assert.deepEqual(t.steps(), ['look', 'same', 'words'], 'no research, no explanation of what it is');
    assert.equal((t.s as any).db.prepare('SELECT COUNT(*) AS n FROM lore').get().n, 0, 'no knowledge');
    t.s.close();
  }
});
test('when the month\u2019s community searches are used up, pictures are not named, nothing is kept, and the words still are translated', async () => {
  const t = service({ look: { text: ['NEW'] } }, undefined, { month: 1, personDay: 5 });
  const a = generateSecretKey();
  const first = whole(await t.s.ask(ask(a, H, { img: 'AAAA' })));
  assert.equal(first.lens?.left, 0);
  t.calls.length = 0;
  const r = whole(await t.s.ask(ask(a, 'b'.repeat(64), { img: 'BBBB' })));
  assert.ok(r.ok && r.seen.unavailable === 'month' && !r.seen.title && !r.kept);
  assert.deepEqual(r.seen.text, [{ o: 'NEW', t: '新' }]);
  assert.deepEqual(t.steps(), ['look', 'words'], 'no picture check, no research, no guess');
  assert.equal(t.serp.filter(p => p === '/search.json').length, 1);
  // nothing was kept, so next month it is looked for
  assert.equal((t.s as any).db.prepare('SELECT COUNT(*) AS n FROM kept WHERE h = ?').get('b'.repeat(64)).n, 0);
  // a program before 0.6.13 shows only the fields it knows: it gets the reason as a sentence
  const old = whole(await t.s.ask({ ...ask(a, 'c'.repeat(64), { img: 'CCCC' }), v: undefined }));
  assert.match(old.seen.what, /识图次数已用完/);
  t.s.close();
});
test('one person cannot use up the community\u2019s searches, and SerpApi\u2019s own counter keeps ours honest', async () => {
  const t = service({ lens: { used: 240, of: 250 } }, undefined, { month: 250, personDay: 1 });
  const a = generateSecretKey();
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA' })));
  assert.deepEqual(r.lens, { left: 9, of: 250 }, 'SerpApi\u2019s reading, plus the search made since');
  const r2 = whole(await t.s.ask(ask(a, 'b'.repeat(64), { img: 'BBBB' })));
  assert.equal(r2.seen.unavailable, 'person');
  t.s.close();
});
test('a private picture is never searched, never named and never kept', async () => {
  const t = service({ look: { public: false, text: ['Hi'] } });
  const a = generateSecretKey();
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA' })));
  assert.ok(r.ok && r.seen.private && !r.kept);
  assert.deepEqual(t.steps(), ['look', 'words']);
  assert.equal(t.serp.length, 0);
  assert.deepEqual(await t.s.ask(ask(a, H)), { ok: false, e: 'need-image' }, 'nothing kept');
  t.s.close();
});
test('a private-looking picture is looked for on the web only when the person says it is public, and counts as public only when pages show it', async () => {
  // found: a screenshot of a public stream looks exactly like a private photo; matching pages decide
  const t = service({ look: { public: false, text: ['结婚证'] } });
  const a = generateSecretKey();
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA', web: true })));
  assert.ok(r.ok && !r.seen.private && r.seen.title, 'named from the matching pages');
  assert.ok(
    t.serp.some(x => x !== '/account.json'),
    'searched',
  );
  const again: any = await t.s.ask(ask(a, H));
  assert.ok(again.ok && !again.seen.private, 'kept like any public picture');
  t.s.close();
  // not found: said so, nothing kept, and no second offer to search
  const u = service({
    look: { public: false, text: ['Hi'] },
    same: { same: [], work: '', subject: '', form: '', series: '', moment: '' },
  });
  const r2 = whole(await u.s.ask(ask(a, H, { img: 'AAAA', web: true })));
  assert.ok(r2.ok && r2.seen.private && r2.seen.web === 'none' && !r2.seen.maybe);
  assert.deepEqual(await u.s.ask(ask(a, H)), { ok: false, e: 'need-image' }, 'nothing kept');
  u.s.close();
  // the consent is part of the signature: a request that adds it afterwards is refused
  const v = service({ look: { public: false, text: ['Hi'] } });
  const r3 = await v.s.ask(ask(a, H, { img: 'AAAA', web: true, sign: false }));
  assert.ok(!r3.ok, 'refused');
  assert.equal(v.serp.length, 0);
  v.s.close();
});
test('a wrong explanation can be made again: the identity it stood on goes, the knowledge stays', async () => {
  const o: Stand = {};
  const t = service(o);
  const a = generateSecretKey();
  await t.s.ask(ask(a, H, { img: 'AAAA' }));
  o.same = { same: [1, 2], work: 'NIKKE', subject: 'Doro', series: 'Doro看报纸' };
  t.calls.length = 0;
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA', redo: true })));
  assert.equal(r.seen.title, 'Doro看报纸');
  assert.deepEqual(t.steps(), ['same', 'research', 'explain'], 'the look stays; the search runs again');
  assert.equal(r.lens?.left, 248);
  assert.equal((t.s as any).db.prepare("SELECT COUNT(*) AS n FROM lore WHERE keys NOT LIKE '%subject:%'").get().n, 2);
  t.s.close();
});
test('a picture the search could not name is looked for again after a week', async () => {
  const clock = { t: Date.now() };
  const o: Stand = { same: { same: [], subject: '' } };
  const t = service(o, undefined, undefined, clock);
  const a = generateSecretKey();
  assert.ok(whole(await t.s.ask(ask(a, H, { img: 'AAAA' }))).seen.unknown);
  assert.ok(whole(await t.s.ask(ask(a, H))).seen.unknown, 'the same week: kept');
  clock.t += 8 * 864e5;
  o.same = undefined;
  assert.deepEqual(await t.s.ask(ask(a, H, { at: clock.t })), { ok: false, e: 'need-image' });
  assert.equal(whole(await t.s.ask(ask(a, H, { img: 'AAAA', at: clock.t }))).seen.title, 'Doro');
  t.s.close();
});
test('a message is explained in one call; a reference is researched by itself, never with the message; nothing of it is kept', async () => {
  const o: Stand = {};
  const t = service(o);
  const a = generateSecretKey();
  const r = whole(
    await t.s.ask(
      askText(a, 'go touch grass lol', { tr: '去摸草吧哈哈', ctx: [{ w: 'A', t: 'I played 12 hours' }], p: 'B' }),
    ),
  );
  assert.ok(r.ok && r.seen.kind === 'text' && r.seen.what && r.seen.points.length === 1 && r.seen.tone);
  assert.deepEqual(t.steps(), ['meaning']);
  // the knowledge this computer had about words in it goes along
  t.calls.length = 0;
  o.meaning = { what: '他在用一个梗', points: [], tone: '', lookup: ['鸡你太美'] };
  const r2 = whole(await t.s.ask(askText(a, '你这操作鸡你太美', { known: [{ w: '操作', g: 'a move in a game' }] })));
  assert.deepEqual(t.steps(), ['meaning', 'reference', 'meaning']);
  assert.ok(/a move in a game/.test(JSON.stringify(t.calls[0])));
  const research = JSON.stringify(t.calls[1]);
  assert.ok(/鸡你太美/.test(research) && !/操作/.test(research), 'the reference goes alone');
  assert.equal(r2.seen.sources.length, 2);
  // the second time the reference is known: no research
  t.calls.length = 0;
  await t.s.ask(askText(a, '鸡你太美又来了'));
  assert.deepEqual(t.steps(), ['meaning'], 'knowledge found in the text, no lookup needed');
  const db = fs.readFileSync(t.file);
  assert.ok(
    !db.includes(Buffer.from('touch grass')) &&
      !db.includes(Buffer.from('12 hours')) &&
      !db.includes(Buffer.from('这操作')),
  );
  t.s.close();
});
test('nothing is spent beyond the limits, and a request counts once', async () => {
  const t = service({ look: { public: false, text: ['Hi'] } }, { day: 1, month: 5, personDay: 0.005 });
  const a = generateSecretKey();
  const one = ask(a, 'b'.repeat(64), { img: 'AAAA' });
  assert.ok((await t.s.ask(one)).ok);
  assert.deepEqual(await t.s.ask(one), { ok: false, e: 'bad' }, 'the same signed request again');
  const n = t.calls.length;
  assert.deepEqual(await t.s.ask(ask(a, 'c'.repeat(64), { img: 'AAAA' })), { ok: false, e: 'person-day' });
  assert.equal(t.calls.length, n, 'refused before any call');
  t.s.setLimit('month', 0);
  assert.deepEqual(await t.s.ask(ask(generateSecretKey(), 'd'.repeat(64), { img: 'AAAA' })), { ok: false, e: 'off' });
  // the picture belongs to the signature: another picture under the same signature is refused
  const forged = { ...ask(a, 'e'.repeat(64), { img: 'AAAA' }), img: 'BBBB' };
  assert.deepEqual(await t.s.ask(forged), { ok: false, e: 'bad' });
  // and the words to theirs
  const text = askText(a, 'hello');
  assert.deepEqual(await t.s.ask({ ...text, text: 'something else' }), { ok: false, e: 'bad' });
  t.s.close();
});
test('a picture too big for one request arrives in pieces under one signature', async () => {
  const t = service({ look: { public: false, text: ['Hi'] } });
  const a = generateSecretKey(),
    img = 'QUJD'.repeat(30),
    whole1 = ask(a, 'f'.repeat(64), { img }),
    piece = (i: number) => ({ ...whole1, img: img.slice(i * 40, (i + 1) * 40), i, n: 3 });
  assert.deepEqual(await t.s.ask(piece(2)), { ok: true, more: true });
  assert.deepEqual(await t.s.ask(piece(0)), { ok: true, more: true });
  const r = whole(await t.s.ask(piece(1)));
  assert.ok(r.ok && r.seen.private);
  assert.match(JSON.stringify(t.calls[0]), new RegExp(img));
  const other = ask(a, '9'.repeat(64), { img });
  await t.s.ask({ ...other, img: 'XXXX', i: 0, n: 2 });
  assert.deepEqual(await t.s.ask({ ...other, img: img.slice(4), i: 1, n: 2 }), { ok: false, e: 'bad' });
  t.s.close();
});
test('what the matching pages say goes into the check; variants of one character get their own knowledge; old programs get the notes as background', async () => {
  const o: Stand = { same: { same: [1, 2], work: 'NIKKE', subject: 'Doro', series: 'Doro看报纸' } };
  const t = service(o);
  const a = generateSecretKey();
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA' })));
  assert.match(JSON.stringify(t.calls[1]), /the page says.*看报纸/, 'the page described itself to the check');
  assert.deepEqual(r.seen.notes, [{ h: '笑点', t: '假装在看报纸' }]);
  assert.equal(r.seen.what, '一个同人角色');
  // another sticker of the same character, another variant: researched apart, not given the newspaper's joke
  o.same = { same: [1, 2], work: 'NIKKE', subject: 'Doro', series: 'Doro瑟瑟发抖' };
  t.calls.length = 0;
  await t.s.ask(ask(a, 'b'.repeat(64), { img: 'BBBB' }));
  assert.deepEqual(t.steps(), ['look', 'same', 'research', 'explain']);
  assert.match(JSON.stringify(t.calls[2]), /Already known about Doro/, 'the character’s one line is known by now');
  // a third picture of the newspaper variant: no research
  o.same = { same: [1, 2], work: 'NIKKE', subject: 'Doro', series: 'Doro看报纸' };
  t.calls.length = 0;
  await t.s.ask(ask(a, 'c'.repeat(64), { img: 'CCCC' }));
  assert.deepEqual(t.steps(), ['look', 'same', 'explain']);
  // a program before 0.6.18 shows the notes as the background it knows
  const old = whole(await t.s.ask({ ...ask(generateSecretKey(), H), v: 3 }));
  assert.ok(!old.seen.notes && /笑点: 假装在看报纸/.test(old.seen.origin));
  t.s.close();
});
test('what the sender may mean is asked apart when the explanation left it out, and never without a conversation', async () => {
  const t = service();
  // the stand-in explainer forgets "here" for this picture
  const orig = (t.s as any).call.bind(t.s);
  (t.s as any).call = async (messages: any[], max: number, tools = false) => {
    const r = await orig(messages, max, tools);
    if (/Explain a picture/.test(JSON.stringify(messages))) {
      const j = JSON.parse(r.text);
      delete j.here;
      return { ...r, text: JSON.stringify(j) };
    }
    return r;
  };
  const a = generateSecretKey();
  const r = whole(await t.s.ask(ask(a, H, { img: 'AAAA', ctx: [{ w: 'A', t: '我加了个新功能' }], p: 'A' })));
  assert.deepEqual(t.steps(), ['look', 'same', 'research', 'explain', 'here']);
  assert.equal(r.here, '可能是在说：又要加班了');
  t.calls.length = 0;
  const alone = whole(await t.s.ask(ask(a, 'b'.repeat(64), { img: 'BBBB' })));
  assert.ok(!alone.here && !t.steps().includes('here'), 'no conversation: nothing to read an intent from');
  t.s.close();
});
