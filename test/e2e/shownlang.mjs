// The language shown beside somebody in a call (research 36): what they named stays, "OK" heard as Portuguese or one misheard sentence does not
// change it, speaking another language for a while does, and changing one's languages mid-call shows at once. Desktop and browser. Needs no models.
//   npm run build && node test/e2e/shownlang.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, joined, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  empty = path.join(LAB, 'nomodels');
fs.mkdirSync(empty, { recursive: true });
let d, a;
let u = 1;
/** a piece of speech as it comes from `who`'s computer, handed to `c` as if it had come over the line */
const piece = (c, who, lang, text, x = {}) =>
  c.page.evaluate(
    `window.__jt.onPeer(${JSON.stringify(who)}, ${JSON.stringify({ t: 'piece', u: u++, q: 0, text, lang, sec: 2, ...x })})`,
  );
const part = (c, who, lang, text) =>
  c.page.evaluate(
    `window.__jt.onPeer(${JSON.stringify(who)}, ${JSON.stringify({ t: 'part', u: u++, q: 0, text, lang })})`,
  );
const shown = (c, who) => c.state(`s => s.call.people.find(p => p.id === '${who}')?.speakingLang ?? 'named'`);
const label = (c, name) =>
  c.page
    .locator('.seat', { hasText: name })
    .locator('small [lang]')
    .first()
    .innerText()
    .catch(() => '');
try {
  [d, a] = await Promise.all([
    launch('sl-desk', {
      wav: silent,
      models: empty,
      args: ['--mute-audio'],
      db: {
        onboarded: true,
        name: '小林',
        hears: ['zh'],
        settings: { publicRelays: false, relays: [url], sounds: false, learnTold: true, ui: 'zh' },
      },
    }),
    browse('sl-a', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await start(a, 'Ana');
  for (const c of [d, a]) await c.page.evaluate(`window.__jt.join('shownlangshownlangaa','x','room')`);
  await Promise.all([d, a].map(c => joined(c, 1)));
  const apk = await a.state(s => s.me.pk),
    dpk = await d.state(s => s.me.pk);
  ok('the browser speaks English', (await a.state(s => s.me.hears[0])) === 'en');
  ok('the desktop shows what she named', /English/.test(await label(d, 'Ana')), await label(d, 'Ana'));

  // ---- at the desktop, about somebody in a browser
  await piece(d, apk, 'pt', 'O K O K。');
  await sleep(300);
  ok('"O K" heard as Portuguese changes nothing', (await shown(d, apk)) === 'named', await shown(d, apk));
  await part(d, apk, 'de', 'Ich glaube, wir sollten jetzt wirklich gehen');
  await sleep(300);
  ok('nor a caption in another language', (await shown(d, apk)) === 'named', await shown(d, apk));
  await piece(d, apk, 'ja', 'そういうことです。');
  await sleep(300);
  ok('nor one short sentence', (await shown(d, apk)) === 'named', await shown(d, apk));
  await piece(d, apk, 'ja', 'こんな感じ。');
  await sleep(300);
  ok('a second one in a row: she speaks Japanese now', (await shown(d, apk)) === 'ja', await shown(d, apk));
  ok('and the seat says so', /日本語/.test(await label(d, 'Ana')), await label(d, 'Ana'));
  await piece(d, apk, 'en', 'Yeah.');
  await sleep(300);
  ok('her own language again at once', (await shown(d, apk)) === 'en', await shown(d, apk));
  await piece(d, apk, 'fr', "Je pense qu'on devrait vraiment y aller maintenant, il est tard.");
  await sleep(300);
  ok('a clear sentence in another language shows at once', (await shown(d, apk)) === 'fr', await shown(d, apk));
  await piece(d, apk, 'pt', 'kkkkkkkkkk', { nv: 1 });
  await piece(d, apk, 'pt', 'kkkkkkkkkk', { nv: 1 });
  await sleep(300);
  ok('laughing says nothing about a language', (await shown(d, apk)) === 'fr', await shown(d, apk));
  await a.page.evaluate(`window.__jt.setProfile({hears:['ja','en']})`);
  ok(
    'she changes her languages: shown at once',
    await d.wait(`s => s.call.people.find(p => p.id === '${apk}')?.hears[0] === 'ja'`, 15000).then(
      async () => (await shown(d, apk)) === 'named' && /日本語/.test(await label(d, 'Ana')),
      () => false,
    ),
    await label(d, 'Ana'),
  );
  await piece(d, apk, 'en', 'OK');
  await sleep(300);
  ok('a language she named counts at once, however short', (await shown(d, apk)) === 'en', await shown(d, apk));

  // ---- in the browser, about somebody at the desktop: the same rules
  ok('the browser shows what he named', /中文/.test(await label(a, '小林')), await label(a, '小林'));
  await piece(a, dpk, 'pt', 'O.K.');
  await sleep(300);
  ok('in the browser too, "O.K." is not Portuguese', (await shown(a, dpk)) === 'named', await shown(a, dpk));
  await piece(a, dpk, 'ja', 'じゃあ今からちょっと日本語を話してみます。');
  await sleep(300);
  ok('and a clear sentence is', (await shown(a, dpk)) === 'ja', await shown(a, dpk));
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
} finally {
  await Promise.all([d?.close(), a?.close()]);
  await srv.close?.();
  relay.close?.();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
