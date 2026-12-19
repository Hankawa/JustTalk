// Announcements (0.6.14, server/news.ts, src/renderer/ui/news.tsx): published on /admin, seen in the browser version as a card on the home page,
// a strip at the top and a one-time introduction; closed ones stay closed after reloading; a changed one shows again; withdrawn ones go.
//   node test/e2e/news.mjs [--built]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browse, serve, start } from './browser.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const { NewsBoard } = await import('../../dist-server/server.mjs').catch(async () => {
  await serve({}); // builds once
  return import('../../dist-server/server.mjs');
});
const news = new NewsBoard(fs.mkdtempSync(path.join(os.tmpdir(), 'jt-news-'))),
  srv = await serve({ news, adminToken: 'admin-test-token-0123456789' });
const admin = (what, body) =>
  fetch(srv.url + 'admin/' + what, {
    method: 'POST',
    headers: { authorization: 'Bearer admin-test-token-0123456789', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then(r => r.json());
let a;
try {
  const note = await admin('news', {
    level: 'note',
    title: { en: 'Thank you', zh: '谢谢大家' },
    text: { en: 'The community’s picture searches were topped up.' },
  });
  await admin('news', {
    level: 'alert',
    title: { en: 'Maintenance tonight' },
    text: { en: 'Calls may drop for a minute.' },
  });
  await admin('news', {
    level: 'feature',
    title: { en: 'What does this mean?' },
    text: { en: 'Ask it on any message.' },
  });
  await admin('news', { level: 'note', title: { en: 'Desktop only' }, text: {}, only: 'desktop' });
  ok('the feed lists them for everybody', (await (await fetch(srv.url + 'api/news')).json()).items.length === 4);
  a = await browse('news-a', srv.url, { locale: 'en-US' });
  await start(a, 'Ana');
  const intro = a.page.locator('dialog[open]', { hasText: 'What does this mean?' });
  await intro.waitFor({ timeout: 20000 });
  ok('a new feature is introduced once, after starting', await intro.isVisible());
  await intro.locator('.btn.main').click();
  ok('the note waits on the home page', await a.page.locator('.card.news', { hasText: 'Thank you' }).isVisible());
  ok(
    'the alert is a strip at the top',
    await a.page.locator('.strip.news', { hasText: 'Maintenance tonight' }).isVisible(),
  );
  ok(
    'what is only for the desktop is not shown in a browser',
    !(await a.page.locator('.card.news', { hasText: 'Desktop only' }).count()),
  );
  await a.page.locator('.card.news', { hasText: 'Thank you' }).getByRole('button').click();
  await a.page.locator('.strip.news').getByRole('button').click();
  await a.shot('news-closed');
  await a.page.reload();
  await a.page.locator('.page.home').waitFor({ timeout: 20000 });
  await a.page.waitForTimeout(7000);
  ok(
    'after reloading, nothing read or closed comes back',
    !(await a.page.locator('.card.news', { hasText: 'Thank you' }).count()) &&
      !(await a.page.locator('.strip.news').count()) &&
      !(await a.page.locator('dialog[open]').count()),
  );
  await admin('news', { id: note.id, level: 'note', title: { en: 'Thank you again' }, text: {} });
  await a.page.reload();
  await a.page.locator('.card.news', { hasText: 'Thank you again' }).waitFor({ timeout: 20000 });
  ok('a changed announcement shows again', true);
  await admin('unnews', { id: note.id });
  ok(
    'withdrawn, it leaves the feed',
    (await (await fetch(srv.url + 'api/news')).json()).items.every(n => n.id !== note.id),
  );
  const errs = (a.errors ?? []).filter(x => !/favicon/.test(x));
  ok('no page errors', !errs.length, errs.slice(0, 2).join(' ').slice(0, 200));
} catch (x) {
  fail++;
  console.log('  FAIL', x.message.slice(0, 400));
  await a?.shot('news-fail').catch(() => {});
} finally {
  await a?.close().catch(() => {});
  await srv.close?.();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
