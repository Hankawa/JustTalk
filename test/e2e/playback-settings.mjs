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
    const interrupted = { cleared: m.playingLines().size, normal: v.bedNow };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    m.setOwn(id, 0.8, 0.7);
    m.play(id, 'sentence', pcm);
    await wait(810);
    const gap = v.orig.gain.value;
    for (let i = 0; i < 4; i++) {
      m.play(id, 'sentence', pcm);
      await wait(80);
    }
    m.play(id, 'sentence', null);
    m.play(id, 'next', pcm);
    m.play(id, 'next', null);
    const levels = [];
    while (m.backlog(id) > 0) {
      levels.push(v.orig.gain.value);
      await wait(75);
    }
    await wait(820);
    const restored = v.orig.gain.value;
    m.play(id, 'lost-end', pcm);
    await wait(1700);
    const lost = v.orig.gain.value;
    m.remove(id);
    source.stop();
    return { early, gain, playing, ...interrupted, gap, peak: Math.max(...levels), restored, lost };
  });
  console.log(r);
  assert.equal(r.early, 0.1);
  assert.ok(r.gain < 0.2);
  assert.deepEqual(r.playing, ['speaker:1:1']);
  assert.equal(r.cleared, 0);
  assert.equal(r.normal, 1);
  assert.ok(r.gap < 0.15 && r.peak < 0.15);
  assert.ok(r.restored > 0.74 && r.lost > 0.74);
} finally {
  await c?.close();
  await host.close();
}
