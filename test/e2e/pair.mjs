// Two 24 kHz mono f32le synthetic utterances, Chinese then English. No real microphone or speakers.
import { launch } from './lib.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const inputs = process.argv.slice(2, 4).map(f => fs.readFileSync(f).toString('base64'));
assert.equal(inputs.length, 2);
const c = await launch('pair-local', {
  exe: process.argv[4],
  args: ['--mute-audio', '--disable-gpu', '--device=cpu'],
  env: { JT_THREADS: '2', OMP_NUM_THREADS: '2', JT_GOVERN: '0', VK_DRIVER_FILES: path.resolve('.lab/no-vulkan') },
  db: {
    onboarded: true,
    name: 'Lab',
    hears: ['zh'],
    probe: { at: Date.now(), asrMs: 300, mtMs: 180, voiceRtf: 0.9, voiceFirstMs: 100, verdict: 'ok' },
    settings: { publicRelays: false, relays: [], ui: 'zh', sounds: false, learnTold: true, meaningTold: true },
  },
});
const p = c.page;
p.setDefaultTimeout(7500);
try {
  await c.wait(s => s.engine?.speak === 'ready' && s.engine.hear === 'ready' && s.engine.translate === 'ready', 80000);
  assert.equal(await c.state(s => s.engine.onGpu), false);
  await p.evaluate(() => {
    const ctx = window.__jt.mixer.ctx,
      d = ctx.createMediaStreamDestination();
    window.testInput = d;
    navigator.mediaDevices.getUserMedia = async () => d.stream;
    window.ears = [0, 0];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer?.numberOfChannels === 2)
        for (let k = 0; k < 2; k++) if (this.buffer.getChannelData(k).some(x => Math.abs(x) > 0.005)) window.ears[k]++;
      return start.apply(this, args);
    };
  });
  await p.getByRole('button', { name: '共用一副耳机' }).click();
  for (let i = 0; i < 2; i++) await p.locator('dialog .pair button').nth(i).click();
  await p.check('dialog input[type=checkbox]');
  await c.shot('pair-ready');
  await p.locator('dialog .main').click();
  await p.getByText(/正在听 ·/).waitFor();
  for (let i = 0; i < 2; i++) {
    await p.evaluate(s => {
      const ctx = window.__jt.mixer.ctx,
        data = new Float32Array(Uint8Array.from(atob(s), x => x.charCodeAt(0)).buffer);
      const b = ctx.createBuffer(1, data.length, 24000);
      b.copyToChannel(data, 0);
      const source = ctx.createBufferSource();
      source.buffer = b;
      source.connect(window.testInput);
      window.ears = [0, 0];
      source.start(ctx.currentTime + 0.3);
    }, inputs[i]);
    await p.waitForFunction(() => window.ears.some(Boolean), null, { timeout: 40000 });
    await p.waitForFunction(() => !window.__jt.ai.wait.size, null, { timeout: 30000 });
    const ears = await p.evaluate(() => window.ears);
    console.log('source', i, 'output chunks', ears);
    assert.ok(ears[1 - i] > 0 && !ears[i]);
    assert.ok(
      await p
        .locator('dialog .stack.tight')
        .nth(1 - i)
        .locator('p')
        .innerText(),
    );
    await c.shot('pair-live' + i);
  }
  await p.locator('dialog .main').click();
  await p.waitForFunction(() => window.testInput.stream.getTracks().every(t => t.readyState === 'ended'));
  assert.ok(await c.state((s, a) => !s.call && !a.ai.onCloud && !a.ai.pair));
  console.log('PASS both directions, local-only, microphone released');
} catch (e) {
  console.log(
    (await p.locator('dialog').allTextContents()).join('').slice(-180),
    await c.state(s => [s.engine?.hear, s.engine?.translate, s.engine?.speak]),
  );
  throw e;
} finally {
  await c.close();
}
