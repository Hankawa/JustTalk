// The caption font really reaches what is drawn (owner's 0.7.6 test: Showcard Gothic and the default looked the same, because the font list
// ended in the CSS-wide keyword "inherit", which made the browser drop the whole value). Checks the computed font and the drawn width in
// the settings preview, a spoken line of a call, and that the default comes back. Consolas is on every Windows. No network, no models.
//   node test/e2e/captionfont.mjs [<JustChat.exe>]
import assert from 'node:assert/strict';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
const c = await launch('captionfont', {
  models: path.join(LAB, 'nothing'),
  args: ['--no-sites=1'],
  exe: process.argv[2],
  db: {
    name: 'Nia',
    hears: ['zh'],
    onboarded: true,
    settings: { ui: 'zh', sounds: false, publicRelays: false, relays: ['ws://127.0.0.1:9'] },
  },
});
let pass = 0;
const ok = (n, v, i = '') => {
  assert.ok(v, n + ' ' + i);
  pass++;
  console.log('  PASS', n, i);
};
try {
  const p = c.page;
  await c.state((_, a) => a.ask('settings:cc'));
  await p.waitForSelector('.cap-preview');
  const look = () =>
    p.evaluate(() => {
      const box = document.querySelector('.cap-preview'),
        en = [...box.querySelectorAll('p')].find(x => x.lang === 'en');
      const r = document.createRange();
      r.selectNodeContents(en);
      return { family: getComputedStyle(box).fontFamily, width: r.getBoundingClientRect().width };
    });
  const before = await look();
  ok('the default preview uses the interface fonts', /Segoe UI/.test(before.family), before.family);
  await p.locator('.cap-preview').scrollIntoViewIfNeeded();
  await c.state((s, a) => a.setSetting({ captions: { font: 'Consolas', scale: 1, bold: false } }));
  await sleep(300);
  const after = await look();
  ok(
    'with a chosen font the preview names it first',
    after.family.startsWith('Consolas') || after.family.startsWith('"Consolas"'),
    after.family,
  );
  ok(
    'and the text is drawn in it (monospace is wider)',
    after.width > before.width * 1.08,
    `${before.width.toFixed(0)} -> ${after.width.toFixed(0)} px`,
  );
  await p.screenshot({ path: path.join(LAB, 'e2e', 'captionfont', 'preview.png') });
  // a spoken line of the call transcript: an element with its classes, under the app's own stylesheet and root variables
  await p.keyboard.press('Escape');
  const spoken = () =>
    p.evaluate(() => {
      const d = document.createElement('div');
      d.className = 'said';
      d.innerHTML = '<div class="bub"><p>Ready to go?</p><small>准备好了吗？</small></div>';
      document.body.append(d);
      const r = [
        getComputedStyle(d.querySelector('p')).fontFamily,
        getComputedStyle(d.querySelector('small')).fontFamily,
      ];
      d.remove();
      return r;
    });
  const [line, orig] = await spoken();
  ok('a spoken line and its original use the chosen font', /^"?Consolas/.test(line) && /^"?Consolas/.test(orig), line);
  await c.state((s, a) => a.setSetting({ captions: { font: '', scale: 1, bold: false } }));
  await sleep(300);
  const [back] = await spoken();
  ok('and the default comes back', /Segoe UI/.test(back) && !/Consolas/.test(back), back);
  assert.deepEqual(c.errors, []);
  console.log(`OK ${pass} checks`);
} finally {
  await c.close();
}
