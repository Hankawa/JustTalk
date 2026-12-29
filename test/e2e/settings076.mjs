// Screenshots of settings → captions (with a chosen font) and settings → game overlay (switched on), in light and dark. No network, no models.
//   node test/e2e/settings076.mjs [ui=zh] [theme=light]
import path from 'node:path';
import fs from 'node:fs';
import { launch, LAB, sleep } from './lib.mjs';
const [ui = 'zh', theme = 'light'] = process.argv.slice(2);
const out = path.join(LAB, 'shots', 'settings076');
fs.mkdirSync(out, { recursive: true });
const c = await launch('settings076-' + ui + theme, {
  models: path.join(LAB, 'nothing'),
  args: ['--no-sites=1'],
  db: {
    name: 'Nia',
    hears: [ui === 'zh' ? 'zh' : 'en'],
    onboarded: true,
    settings: {
      ui,
      theme,
      sounds: false,
      publicRelays: false,
      relays: ['ws://127.0.0.1:9'],
      hud: { on: true },
      captions: { font: 'Consolas', scale: 1.2, bold: false },
    },
  },
});
try {
  const p = c.page;
  await c.state((_, a) => a.ask('settings:cc'));
  await sleep(800);
  await p.screenshot({ path: path.join(out, `cc-${ui}-${theme}.png`) });
  await p.locator('.cap-preview').scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(out, `cc2-${ui}-${theme}.png`) });
  await p.locator('.settings nav button').nth(4).click();
  await sleep(800);
  await p.screenshot({ path: path.join(out, `hud-${ui}-${theme}.png`) });
  await p.locator('.settings-pane').evaluate(e => e.scrollTo(0, 9999));
  await sleep(300);
  await p.screenshot({ path: path.join(out, `hud2-${ui}-${theme}.png`) });
  console.log('errors', JSON.stringify(c.errors));
} finally {
  await c.close();
}
