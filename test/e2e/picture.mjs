// "什么意思？" (0.6.13; pictures since 0.6.7): somebody in a group asks what a meme and a message mean, reads the one-time notice, and gets what the
// picture is (named only by pictures that match it), its words, the joke, where it comes from and what it may mean here, the community's picture
// searches left, and a way to ask again; a second person gets the same picture without another search; a message is explained beside its
// translation. DeepSeek and SerpApi (Google Lens) are stand-ins on this computer; nothing leaves the test.   node test/e2e/picture.mjs [--built]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
import { devices } from 'playwright';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const until = async (f, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f().catch(() => false)) return true;
    await sleep(250);
  }
  return false;
};
// the stand-ins: DeepSeek's chat, SerpApi's upload, search and account, and the matches' thumbnails; they count what they are sent
const seen = { steps: [], lens: 0, bodies: [] };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const step = j => {
  const c = j.messages.at(-1).content,
    s = typeof c === 'string' ? c : JSON.stringify(c);
  if (j.tools) return 'research';
  if (/Visual search returns pictures/.test(s)) return 'same';
  if (Array.isArray(c)) return 'look';
  if (/did not quite get/.test(s)) return 'meaning';
  if (/What is known about it/.test(s)) return 'here';
  return 'explain';
};
const provider = http.createServer(async (q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname.startsWith('/thumb/')) return (r.writeHead(200, { 'content-type': 'image/png' }), r.end(PNG));
  if (u.pathname === '/account.json')
    return r.end(JSON.stringify({ this_month_usage: seen.lens, searches_per_month: 250 }));
  if (u.pathname === '/image') {
    for await (const _ of q);
    return r.end(JSON.stringify({ image_id: 'img-1' }));
  }
  if (u.pathname === '/search.json') {
    seen.lens++;
    const t = `http://127.0.0.1:${provider.address().port}/thumb/`;
    return r.end(
      JSON.stringify({
        visual_matches: [
          { title: 'This is fine - comic', link: 'https://comics.example.org/fine', thumbnail: t + '1' },
          { title: 'This Is Fine dog meme', link: 'https://memes.example.net/fine', thumbnail: t + '2' },
          { title: 'Somebody on LinkedIn', link: 'https://linkedin.example.com/x', thumbnail: t + '3' },
        ],
      }),
    );
  }
  let b = '';
  for await (const c of q) b += c;
  const j = JSON.parse(b),
    k = step(j);
  seen.steps.push(k);
  seen.bodies.push(b);
  const answer =
    k === 'look'
      ? { public: true, text: ['THIS IS FINE'], scene: 'A dog drinks coffee in a burning room.' }
      : k === 'same'
        ? { same: [1, 2], work: 'web comic', subject: 'This is fine dog', series: 'This is fine' }
        : k === 'research'
          ? {
              found: true,
              certain: true,
              name: 'This Is Fine',
              aliases: ['This Is Fine dog'],
              kind: 'meme',
              what: 'A comic panel of a dog in a burning room.',
              origin: 'A web comic that became a meme.',
              why_funny: 'Pretending all is well while it is not.',
              use: 'To laugh at a mess one cannot fix.',
              uncertain: [],
            }
          : k === 'explain'
            ? {
                title: 'This is fine',
                text: [{ o: 'THIS IS FINE', t: 'Everything is fine' }],
                what: 'A dog drinks coffee in a burning room.',
                joke: 'Pretending all is well while it is not.',
                origin: 'A web comic that became a meme.',
                use: 'To laugh at a mess one cannot fix.',
                here: 'Possibly: the server is down again and A is joking about it.',
              }
            : k === 'meaning'
              ? {
                  what: 'The server has stopped working, once more.',
                  points: [{ t: 'again', n: 'it has happened before, so there is some weariness' }],
                  tone: 'A tired, half-joking complaint.',
                  lookup: [],
                }
              : { here: 'Possibly: B is joking that the plan has fallen apart.' };
  const message =
    k === 'research'
      ? {
          content: JSON.stringify(answer),
          server_tool_calls: [
            {
              calls: [
                {
                  action: { type: 'search' },
                  sources: [
                    { url: 'https://wiki.example.org/fine', title: 'x' },
                    { url: 'https://kym.example.com/fine', title: 'y' },
                  ],
                },
              ],
            },
          ],
        }
      : { content: JSON.stringify(answer) };
  r.writeHead(200, { 'content-type': 'application/json' });
  r.end(
    JSON.stringify({
      choices: [{ message, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1400, completion_tokens: 200 },
    }),
  );
});
await new Promise(ok => provider.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${provider.address().port}`;
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-picture-')),
  { PictureService } = await import('../../dist-server/server.mjs').catch(async () => {
    await serve({}); // builds once
    return import('../../dist-server/server.mjs');
  }),
  pictures = new PictureService({
    key: 'test-key-0123456789',
    base,
    file: path.join(dir, 'pictures.db'),
    limits: { day: 1, month: 5, personDay: 0.05 },
    lens: { key: 'serp-key-0123456789', base, month: 250, personDay: 5 },
    // the matching pages are not read here: no name resolves
    resolve: async () => [],
  }),
  srv = await serve({ relays: [url], pictures });
let a, b, c;
const MEANING = 'What does this mean?';
try {
  [a, b, c] = await Promise.all([
    browse('pic-a', srv.url, { locale: 'en-US' }),
    browse('pic-b', srv.url, { locale: 'en-US' }),
    // the third person on a phone: the "?" must be there without hovering, and big enough to tap
    browse('pic-c', srv.url, { locale: 'en-US', device: devices['iPhone 13'] }),
  ]);
  await Promise.all([start(a, 'Ana'), start(b, 'Ben'), start(c, 'Cai')]);
  const code = await a.state(s => s.me.code);
  for (const x of [b, c]) await x.page.evaluate(`window.__jt.addFriend('${code}')`);
  await a.wait(s => s.friends.filter(f => f.state === 'in').length === 2, 20000);
  const pks = await a.state(s => s.friends.map(f => f.pk));
  for (const pk of pks) await a.page.evaluate(`window.__jt.accept('${pk}')`);
  // A new profile, no opt-in. Simulate a missing historical file by withholding
  // its first automatic download. Reopening the DM must fetch it without a resend.
  const sender = await a.state(s => s.me.pk),
    recipient = await b.state(s => s.me.pk);
  await b.page.evaluate(() => {
    const j = window.__jt;
    const get = j.getFile.bind(j);
    j.getFile = () => {
      j.getFile = get;
      return Promise.resolve(false);
    };
  });
  await a.page.evaluate(async pk => {
    const j = window.__jt;
    j.sendDm(pk, 'What a day!');
    const canvas = document.createElement('canvas');
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    await j.sendFile({ k: 'd', pk }, blob, '', undefined, false, { s: 1 });
  }, recipient);
  await b.wait(
    s =>
      Object.values(s.dms)
        .flat()
        .some(m => m.f),
    10000,
  );
  await b.page.evaluate(pk => window.__jt.go({ k: 'dm', pk }), sender);
  await b.page.locator('.msg .media img').first().waitFor({ timeout: 15000 });
  ok(
    'a historical sticker recovers and both DM messages offer explanations',
    await until(() =>
      b.page
        .locator('.msg .askq')
        .count()
        .then(n => n >= 2),
    ),
  );
  await a.page.evaluate(`window.__jt.createGroup('Weekend', ${JSON.stringify(pks)})`);
  for (const x of [b, c]) await x.wait(s => s.groups.length === 1, 20000);
  const g = await a.state(s => s.groups[0].secret);
  await a.page.evaluate(`window.__jt.sendGroup('${g}', 'server down again', '')`);
  await a.page.evaluate(async g => {
    const k = Object.assign(document.createElement('canvas'), { width: 160, height: 120 }),
      x = k.getContext('2d');
    x.fillStyle = '#e86';
    x.fillRect(0, 0, 160, 120);
    x.fillStyle = '#000';
    x.fillText('THIS IS FINE', 20, 60);
    const blob = await new Promise(r => k.toBlob(r, 'image/webp', 0.8));
    window.__jt.sendGroup(g, '', '', new Uint8Array(await blob.arrayBuffer()));
  }, g);
  for (const x of [b, c]) {
    await x.page.evaluate(`window.__jt.go({k:'group',secret:'${g}'})`);
    await x.page.locator('.msg .bub .pic img').waitFor({ timeout: 30000 });
  }
  ok('the server says it can explain', await until(() => b.page.evaluate(() => window.__jt.picOffered)));
  // a "?" beside every message that can be explained; it says what goes where and how many picture searches are left
  const picQ = b.page.locator('.msg .line:has(.bub .pic) .askq').last();
  ok('a "?" beside the picture, named "What does this mean?"', (await picQ.getAttribute('title')) === MEANING);
  await picQ.click();
  const pop = b.page.locator('.pop.askpop');
  await pop.filter({ hasText: '250/250' }).waitFor({ timeout: 10000 });
  const notice = await pop.innerText();
  ok(
    'for a picture it names Google Lens and DeepSeek, and the searches left',
    /Google Lens/.test(notice) && /DeepSeek/.test(notice) && /250\/250/.test(notice),
    notice.replace(/\n/g, ' | '),
  );
  await b.page.waitForTimeout(400); // the label opens in 0.2 s
  await b.shot('meaning-ask');
  await pop.locator('.btn.main').click();
  const note = b.page.locator('.msg .bub:has(.pic) .picnote');
  ok(
    'the explanation appears under the picture',
    await until(() => note.filter({ hasText: 'burning room' }).isVisible()),
  );
  ok('named as the matching pictures name it', await note.locator('.title', { hasText: 'This is fine' }).isVisible());
  ok('with the words in it, translated', await note.filter({ hasText: 'Everything is fine' }).isVisible());
  ok('and what it may mean here, as a possibility', await note.locator('.here', { hasText: 'Possibly' }).isVisible());
  const sites = await note.locator('.sources a').allInnerTexts();
  ok(
    'the pages that show the same picture first, then what research read; not the look-alike',
    sites[0] === 'comics.example.org' && sites.includes('wiki.example.org') && !sites.includes('linkedin.example.com'),
    sites.join(','),
  );
  ok('the community\u2019s picture searches left are shown', await note.filter({ hasText: '249/250' }).isVisible());
  ok(
    'the steps: look, one search, the picture check, research, explanation',
    seen.steps.join() === 'look,same,research,explain' && seen.lens === 1,
    seen.steps.join(),
  );
  const explained = seen.bodies.find(x => step(JSON.parse(x)) === 'explain') ?? '';
  ok(
    'the conversation with letters, not names, and only in the explanation',
    !/Ana|Ben|Cai/.test(explained) &&
      /server down again/.test(explained) &&
      !seen.bodies.filter(x => x !== explained).some(x => /server down/.test(x)),
  );
  await b.shot('meaning-picture');
  await b.page.evaluate(() => window.__jt.setSetting({ theme: 'dark' }));
  await b.shot('meaning-dark');
  await b.page.evaluate(() => window.__jt.setSetting({ theme: 'light' }));
  // a long explanation folds away to one line and opens again, whole
  await note.locator('.unfold').click();
  const folded = b.page.locator('.msg .bub:has(.pic) .picnote.folded');
  ok('folded, it is one line with its name', await folded.filter({ hasText: 'This is fine' }).isVisible());
  await b.shot('meaning-folded');
  await folded.locator('.fold').click();
  ok('and opens again, nothing lost', await note.filter({ hasText: 'burning room' }).isVisible());
  // a second person: the same picture, no search, no look
  const phoneQ = c.page.locator('.msg .line:has(.bub .pic) .askq').last();
  const box = await phoneQ.boundingBox();
  ok('on a phone the "?" is there, big enough to tap', !!box && box.width >= 28, JSON.stringify(box));
  await phoneQ.click();
  const sheet = await c.page.locator('.pop.askpop').boundingBox(),
    vw = c.page.viewportSize().width;
  ok('and its note stays on the screen', !!sheet && sheet.x >= 0 && sheet.x + sheet.width <= vw, JSON.stringify(sheet));
  await c.shot('meaning-phone');
  await c.page.locator('.pop.askpop .btn.main').click();
  ok(
    'a second person gets it too',
    await until(() => c.page.locator('.picnote', { hasText: 'burning room' }).isVisible()),
  );
  ok(
    'without the picture going out again, nor a second search',
    seen.lens === 1 && seen.steps.filter(s => s === 'look').length === 1,
    seen.steps.join(),
  );
  // a message: explained beside it, in one call
  const before = seen.steps.length;
  await b.page.locator('.msg .line', { hasText: 'server down again' }).first().locator('.askq').click();
  const tpop = await b.page.locator('.pop.askpop').innerText();
  ok(
    'for a message it says no picture search is used',
    /no picture search/.test(tpop) && !/\d+\/250/.test(tpop),
    tpop.replace(/\n/g, ' | '),
  );
  await b.page.locator('.pop.askpop .btn.main').click();
  const text = b.page.locator('.msg .bub', { hasText: 'server down again' }).locator('.picnote');
  ok('a message is explained under it', await until(() => text.filter({ hasText: 'stopped working' }).isVisible()));
  ok('with the tone', await text.filter({ hasText: 'half-joking' }).isVisible());
  ok('in one call', seen.steps.slice(before).join() === 'meaning', seen.steps.slice(before).join());
  await b.shot('meaning-text');
  // wrong? asked again: the identity is looked for again
  await note.locator('.sources .link').click();
  ok('asked again, the picture is searched again', await until(async () => seen.lens === 2));
  ok(
    'and the searches left go down',
    await until(() => b.page.locator('.msg .bub:has(.pic) .picnote').filter({ hasText: '248/250' }).isVisible()),
  );
  const db = ['pictures.db', 'pictures.db-wal']
    .map(f => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f)).toString('latin1') : ''))
    .join('');
  ok(
    'the server keeps the explanation of the picture, never a message or the conversation',
    db.includes('burning room') && !db.includes('server down') && !db.includes('stopped working'),
  );
  const errs = [a, b, c].flatMap(x => x?.errors ?? []).filter(x => !/favicon/.test(x));
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 200));
} catch (x) {
  fail++;
  console.log('  FAIL', x.message.slice(0, 400));
  await b?.shot('pic-fail').catch(() => {});
} finally {
  for (const x of [a, b, c]) await x?.close().catch(() => {});
  await srv.close?.();
  relay.close?.();
  provider.close();
  pictures.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
