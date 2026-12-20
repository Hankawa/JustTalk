// What the pages behind visual matches say about themselves (server/cloud/pages.ts): read through shared metadata standards, and never a private
// address, also not through a name that resolves to one or a redirect that leads to one. Nothing leaves the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PageReader, privateAddress } from '../../server/cloud/pages.ts';

const html = (head: string) =>
  new Response(`<!doctype html><html><head>${head}</head><body>x</body></html>`, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
function reader(pages: Record<string, () => Response>, dns: Record<string, string[]> = {}) {
  const asked: string[] = [];
  const r = new PageReader({
    resolve: async h => dns[h] ?? ['93.184.216.34'],
    fetch: (async (u: any) => {
      asked.push(String(u));
      const f = pages[String(u)];
      return f ? f() : new Response('no', { status: 404 });
    }) as any,
  });
  return { r, asked };
}

test('a page says what it is: OpenGraph, meta keywords and JSON-LD', async () => {
  const { r } = reader({
    'https://www.bilibili.example/video/1': () =>
      html(`<meta property="og:title" content="弗洛洛开着大运连夜离开了索拉里斯">
        <meta property="og:site_name" content="哔哩哔哩">
        <meta name="description" content="来自网络的表情包，配乐《天真的橡皮》">
        <meta name="keywords" content="鸣潮,弗洛洛,大运,同人动画">
        <script type="application/ld+json">{"@type":"VideoObject","author":{"name":"仰望的星星酥"},"uploadDate":"2026-05-20T10:00:00",
          "interactionStatistic":{"interactionType":"https://schema.org/WatchAction","userInteractionCount":1100000}}</script>`),
  });
  const p = await r.read('https://www.bilibili.example/video/1');
  assert.equal(p?.title, '弗洛洛开着大运连夜离开了索拉里斯');
  assert.equal(p?.site, '哔哩哔哩');
  assert.deepEqual(p?.tags, ['鸣潮', '弗洛洛', '大运', '同人动画']);
  assert.equal(p?.author, '仰望的星星酥');
  assert.equal(p?.views, 1100000);
  assert.equal(p?.date, '2026-05-20');
});
test('never a private address: not http, not a name that resolves to one, not a redirect to one', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.1',
    '172.20.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '::1',
    'fd00::1',
    '::ffff:10.0.0.1',
  ])
    assert.ok(privateAddress(ip), ip);
  assert.ok(!privateAddress('93.184.216.34'));
  const { r, asked } = reader(
    {
      'https://evil.example/a': () =>
        new Response('', { status: 302, headers: { location: 'https://inside.example/admin' } }),
      'https://inside.example/admin': () => html('<meta property="og:title" content="secret">'),
    },
    { 'inside.example': ['10.0.0.5'], 'local.example': ['127.0.0.1'] },
  );
  assert.equal(await r.read('http://plain.example/x'), undefined);
  assert.equal(await r.read('https://local.example/x'), undefined);
  assert.equal(await r.read('https://127.0.0.1/x'), undefined);
  assert.equal(await r.read('https://evil.example/a'), undefined);
  assert.ok(!asked.some(u => u.includes('inside.example')), 'the redirect to a private address is never followed');
  assert.ok(!asked.some(u => u.includes('local.example') || u.includes('127.0.0.1') || u.startsWith('http:')));
});
test('a page that says nothing to a plain visit is read through its host’s oEmbed address from the registry', async () => {
  const { r } = reader({
    'https://x.com/someone/status/1': () => html('<title>X</title>'),
    [`https://publish.twitter.com/oembed?format=json&url=${encodeURIComponent('https://twitter.com/someone/status/1')}`]:
      () => Response.json({ provider_name: 'Twitter', author_name: 'Coki酱', html: '<p>麦小鼠 第3集</p>' }),
  });
  const p = await r.read('https://x.com/someone/status/1');
  assert.equal(p?.author, 'Coki酱');
  assert.match(p?.desc ?? '', /麦小鼠/);
});
