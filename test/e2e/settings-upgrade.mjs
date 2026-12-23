// A synthetic 0.7.0 profile persisted the old default with other preferences.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LAB, launch } from './lib.mjs';
import { browse, serve, start } from './browser.mjs';
const options = {
  models: path.join(LAB, 'nothing'),
  args: ['--disable-gpu', '--no-sites=1'],
  exe: process.argv[2] === '--built' ? undefined : process.argv[2],
};
const name = 'sentence-upgrade';
const locales = fs.readdirSync('src/renderer/locales').filter(f => f.endsWith('.json'));
async function check(p, desktop) {
  p.setDefaultTimeout(4000);
  await p.evaluate(() => window.__jt.ask('settings:me'));
  for (const f of locales) {
    const d = JSON.parse(fs.readFileSync('src/renderer/locales/' + f));
    await p.evaluate(ui => window.__jt.setSetting({ ui }), f.slice(0, -5));
    const input = p.locator('.settings-search input');
    await p.getByPlaceholder(d['settings.search']).waitFor();
    for (const key of desktop ? ['translation.mode', 'pace'] : ['translation.mode']) {
      await input.fill(d[key === 'pace' ? 'pace' : 'translation.mode.sentence']);
      await p.locator('.settings-results button').filter({ hasText: d[key] }).first().click();
      const seg = p.getByRole('radiogroup', { name: d[key], exact: true });
      await seg.waitFor();
      assert.ok(await seg.evaluate(el => el.contains(document.activeElement)), f + ': ' + key);
      if (key === 'translation.mode')
        assert.equal(await seg.locator('[aria-checked=true]').textContent(), d['translation.mode.sentence']);
    }
    console.log(desktop ? 'desktop' : 'web', f);
  }
}
let c, host, pk;
try {
  c = await launch(name, {
    ...options,
    db: {
      name: 'Demo',
      hears: ['ja'],
      onboarded: true,
      settings: {
        translationMode: 'stream',
        ui: 'en',
        pace: 'quick',
        sounds: false,
        publicRelays: false,
        relays: ['ws://127.0.0.1:9'],
      },
    },
  });
  pk = await c.state(s => s.me.pk);
  assert.equal(await c.state(s => s.set.translationMode), 'sentence');
  await check(c.page, true);
  await c.page.evaluate(() => window.__jt.setSetting({ translationMode: 'stream' }));
  await c.close();
  c = await launch(name, { ...options, fresh: false });
  assert.deepEqual(await c.state(s => [s.me.pk, s.set.translationMode, s.set.pace, s.me.hears[0]]), [
    pk,
    'stream',
    'quick',
    'ja',
  ]);
  await c.close();
  c = undefined;
  host = await serve();
  c = await browse('settings-languages', host.url);
  await start(c, 'Demo');
  await check(c.page, false);
} finally {
  await c?.close();
  await host?.close();
}
