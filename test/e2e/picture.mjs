// A picture explained (0.6.7): somebody in a group asks what a meme means, reads the one-time notice, and gets its words, what it shows, the joke and
// what it may mean here; a second person asks about the same picture and the provider never sees it again. The provider is a stand-in on this
// computer; nothing leaves the test.   node test/e2e/picture.mjs [--built]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { sleep } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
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
// the stand-in for the vision model: counts what it is sent
const seen = { image: 0, words: 0, research: 0, bodies: [] };
const provider = http.createServer(async (q, r) => {
  let b = '';
  for await (const c of q) b += c;
  const j = JSON.parse(b),
    content = j.messages[0].content,
    image = Array.isArray(content);
  seen[image ? 'image' : 'words']++;
  seen.bodies.push(b);
  // the three steps (server/cloud/picture.ts): look at the picture, research it on the web, explain it in words
  const research = !!j.tools,
    explain = !image && !research && /Explain a picture/.test(content);
  if (research) seen.research = (seen.research ?? 0) + 1;
  const answer = image
    ? {
        public: true,
        text: ['THIS IS FINE'],
        scene: 'A dog drinks coffee in a burning room.',
        clues: ['dog with coffee', 'room on fire'],
        associations: ['a web comic everybody knows'],
        candidates: [{ name: 'This is fine', why: 'the dog in the burning room' }],
        queries: ['this is fine meme'],
      }
    : research
      ? {
          found: true,
          name: 'This is fine',
          aliases: ['This Is Fine dog'],
          kind: 'meme',
          what: 'A comic panel of a dog in a burning room.',
          origin: 'A web comic that became a meme.',
          why_funny: 'Pretending all is well while it is not.',
          use: 'To laugh at a mess one cannot fix.',
          uncertain: [],
        }
      : explain
        ? {
            title: 'This is fine',
            text: [{ o: 'THIS IS FINE', t: 'Everything is fine' }],
            what: 'A dog drinks coffee in a burning room.',
            joke: 'Pretending all is well while it is not.',
            origin: 'A web comic that became a meme.',
            use: 'To laugh at a mess one cannot fix.',
            here: 'Possibly: the server is down again and A is joking about it.',
          }
        : { here: 'Possibly: B is joking that the plan has fallen apart.' };
  const message = research
    ? {
        content: JSON.stringify(answer),
        server_tool_calls: [
          {
            calls: [
              {
                action: { type: 'search' },
                sources: [
                  { url: 'https://comics.example.org/fine', title: 'x' },
                  { url: 'https://memes.example.net/fine', title: 'y' },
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
      choices: [{ message }],
      usage: { prompt_tokens: 1400, completion_tokens: 200 },
    }),
  );
});
await new Promise(ok => provider.listen(0, '127.0.0.1', ok));
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-picture-')),
  { PictureService } = await import('../../dist-server/server.mjs').catch(async () => {
    await serve({}); // builds once
    return import('../../dist-server/server.mjs');
  }),
  pictures = new PictureService({
    key: 'test-key-0123456789',
    base: `http://127.0.0.1:${provider.address().port}`,
    file: path.join(dir, 'pictures.db'),
    limits: { day: 1, month: 5, personDay: 0.05 },
  }),
  srv = await serve({ relays: [url], pictures });
let a, b, c;
try {
  [a, b, c] = await Promise.all([
    browse('pic-a', srv.url, { locale: 'en-US' }),
    browse('pic-b', srv.url, { locale: 'en-US' }),
    browse('pic-c', srv.url, { locale: 'en-US' }),
  ]);
  await Promise.all([start(a, 'Ana'), start(b, 'Ben'), start(c, 'Cai')]);
  const code = await a.state(s => s.me.code);
  for (const x of [b, c]) await x.page.evaluate(`window.__jt.addFriend('${code}')`);
  await a.wait(s => s.friends.filter(f => f.state === 'in').length === 2, 20000);
  const pks = await a.state(s => s.friends.map(f => f.pk));
  for (const pk of pks) await a.page.evaluate(`window.__jt.accept('${pk}')`);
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
  ok('the server says it can explain pictures', await until(() => b.page.evaluate(() => window.__jt.picOffered)));
  await b.page.locator('.msg .bub .pic').last().click({ button: 'right' });
  await b.page.locator('.mfloat button', { hasText: 'Explain picture' }).click();
  ok('the first time, it says what goes where', /DeepSeek/.test(await b.page.locator('dialog[open]').innerText()));
  await b.page.locator('dialog[open] .btn.main').click();
  ok(
    'the explanation appears under the picture',
    await until(() => b.page.locator('.picnote', { hasText: 'burning room' }).isVisible()),
  );
  ok('with the words in it, translated', await b.page.locator('.picnote', { hasText: 'THIS IS FINE' }).isVisible());
  ok(
    'and what it may mean here, as a possibility',
    await b.page.locator('.picnote .here', { hasText: 'Possibly' }).isVisible(),
  );
  ok(
    'it is named, as research found it',
    await b.page.locator('.picnote .title', { hasText: 'This is fine' }).isVisible(),
  );
  ok(
    'with the sites it read',
    await b.page.locator('.picnote .sources a', { hasText: 'comics.example.org' }).isVisible(),
  );
  ok('the provider saw the picture once, and researched it once', seen.image === 1 && seen.research === 1);
  // the conversation goes only into the explanation, with letters: not to the look, not to the search
  const explained = seen.bodies.find(x => /Explain a picture/.test(x)) ?? '';
  ok(
    'and the conversation with letters, not names, never to the search',
    !/Ana|Ben|Cai/.test(explained) &&
      /server down again/.test(explained) &&
      !seen.bodies.filter(x => !/Explain a picture/.test(x)).some(x => /server down/.test(x)),
  );
  await b.shot('pic-explained');
  await c.page.locator('.msg .bub .pic').last().click({ button: 'right' });
  await c.page.locator('.mfloat button', { hasText: 'Explain picture' }).click();
  await c.page.locator('dialog[open] .btn.main').click();
  ok(
    'a second person gets it too',
    await until(() => c.page.locator('.picnote', { hasText: 'burning room' }).isVisible()),
  );
  // look, research, explanation for the first person; for the second only what it may mean in their talk
  ok(
    'without the picture going out again, nor a second research',
    seen.image === 1 && seen.research === 1 && seen.words === 3,
    JSON.stringify({ image: seen.image, research: seen.research, words: seen.words }),
  );
  // the database and its write-ahead log, where the newest rows are
  const db = ['pictures.db', 'pictures.db-wal']
    .map(f => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f)).toString('latin1') : ''))
    .join('');
  ok(
    'the server keeps the explanation, never the conversation',
    db.includes('burning room') && !db.includes('server down'),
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
