// Invented speech, a fresh browser profile, no device or model required.
import assert from 'node:assert/strict';
import { browse, serve, start } from './browser.mjs';
const host = await serve();
let c;
try {
  c = await browse('playback-settings', host.url);
  await start(c, 'Test');
  const p = c.page;
  p.setDefaultTimeout(5000);
  await p.setViewportSize({ width: 720, height: 560 });
  await p.evaluate(() => {
    window.__jt.setSetting({ ui: 'zh' });
    window.__jt.ask('settings:me');
  });
  const input = p.locator('.settings-search input');
  await input.fill('整句');
  await p.locator('.settings-results button').first().click();
  await p.locator('.settings').getByText('整句播放', { exact: true }).waitFor();
  await p.screenshot({ path: '.lab/stream-settings.png' });
  await p.setViewportSize({ width: 390, height: 780 });
  await input.fill('麦克风');
  assert.ok(await p.locator('.settings-results button').count());
  await p.screenshot({ path: '.lab/stream-search.png' });
  await input.press('Escape');
  assert.equal(await input.inputValue(), '');
  const r = await p.evaluate(async () => {
    const m = window.__jt.mixer;
    await m.ctx.resume();
    m.setBed(0.1);
    m.setDub(1);
    const id = 'speaker';
    m.setForeign(id, false);
    const pcm = Int16Array.from({ length: 14400 }, (_, i) => 3000 * Math.sin(i * 0.15));
    const source = m.ctx.createConstantSource();
    source.connect(m.voices.get(id).orig);
    source.start();
    m.voices.get(id).vol.gain.value = 0;
    m.play(id, 'open-1', pcm, 'speaker:1:1');
    m.play(id, 'open-1', null);
    const v = m.voices.get(id);
    const early = v.bedNow;
    m.setForeign(id, true);
    m.setForeign(id, false);
    m.play(id, 'speaker:1:2', pcm);
    m.play(id, 'speaker:1:2', null);
    await new Promise(r => setTimeout(r, 170));
    const playing = [...m.playingLines()],
      gain = v.orig.gain.value;
    m.hush(id);
    return { early, gain, playing, cleared: m.playingLines().size, normal: v.bedNow };
  });
  console.log(r);
  assert.equal(r.early, 0.1);
  assert.ok(r.gain < 0.2);
  assert.deepEqual(r.playing, ['speaker:1:1']);
  assert.equal(r.cleared, 0);
  assert.equal(r.normal, 1);
} finally {
  await c?.close();
  await host.close();
}
