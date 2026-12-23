// Synthetic identity only. Run after npm run build:web.
import { openIdentityCard } from '../../src/shared/card.ts';
import { openBox } from '../../src/net/keep.ts';
import { chromium } from 'playwright';
import { start } from '../../dist-server/server.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-sync-'));
const srv = await start({
  root: path.resolve('dist-web'),
  host: '127.0.0.1',
  port: 0,
  voiceDir: dir,
  keep: { dir: path.join(dir, 'keep') },
});
const url = 'http://127.0.0.1:' + srv.port + '/';
const sk = randomBytes(32).toString('hex');
const voice = {
  id: 'test-profile',
  v: 2,
  spk: Buffer.from(new Float32Array(1024).fill(0.25).buffer).toString('base64'),
};
let browser;
try {
  browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--disable-gpu', '--mute-audio', '--use-fake-device-for-media-stream'],
  });
  async function device(initial) {
    const ctx = await browser.newContext({
      locale: 'zh-CN',
      viewport: { width: 1040, height: 780 },
      serviceWorkers: 'block',
    });
    await ctx.route('**/*', r => (r.request().url().startsWith(url) ? r.continue() : r.abort()));
    const p = await ctx.newPage();
    p.setDefaultTimeout(8500);
    p.on('pageerror', e => console.error(e.message));
    await p.goto(url);
    await p.waitForFunction(() => window.__jt?.state.booted);
    await p.evaluate(
      data =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('justtalk');
          open.onsuccess = () => {
            const tx = open.result.transaction('data', 'readwrite');
            for (const [k, v] of Object.entries(data)) tx.objectStore('data').put(v, k);
            tx.oncomplete = () => resolve(true);
            tx.onerror = reject;
          };
        }),
      {
        sk,
        onboarded: true,
        name: 'Test',
        settings: { ui: 'zh', learnTold: true, meaningTold: true },
        ...(initial ? { voice } : {}),
      },
    );
    await p.reload();
    await p.waitForFunction(() => window.__jt?.state.booted);
    await p.evaluate(() => window.__jt.ask('settings:priv'));
    await p.waitForFunction(() => window.__jt.state.voiceSync?.rev !== undefined);
    return p;
  }
  const sw = p => p.getByRole('switch', { name: /跨设备同步我的声音/ });
  const a = await device(true);
  assert.equal(await sw(a).isChecked(), false);
  await sw(a).click();
  await a.waitForFunction(() => window.__jt.state.voiceSync?.on);
  const b = await device(false);
  assert.equal(await b.evaluate(() => window.__jt.state.voice?.id), voice.id);
  assert.equal(await b.evaluate(() => window.__jt.voiceOpen()), false);
  assert.equal(await b.evaluate(() => window.__jt.state.voice.synced), true);
  if (process.env.JT_SYNC_SHOT) await b.screenshot({ path: process.env.JT_SYNC_SHOT, animations: 'disabled' });
  await sw(a).click();
  await a.waitForFunction(() => !window.__jt.state.voiceSync.on);
  await sw(a).click();
  await a.waitForFunction(() => window.__jt.state.voiceSync.on);
  assert.equal(await a.evaluate(() => window.__jt.voiceOpen()), true);
  await b.evaluate(() => window.__jt.syncVoice());
  await sw(b).click();
  await b.waitForFunction(() => !window.__jt.state.voiceSync.on);
  const c = await device(false);
  assert.equal(await c.evaluate(() => !!window.__jt.state.voice), false);
  await c.getByRole('button', { name: '删除服务器上的同步副本' }).click();
  await c.waitForFunction(() => !window.__jt.state.voiceSync.stored);
  await a.evaluate(() => window.__jt.syncVoice('replace'));
  // Even an old device retaining its local voice must leave it out of automatic recovery.
  assert.equal(await a.evaluate(() => window.__jt.keepOn()), true);
  const link = await a.evaluate(() => window.__jt.keepLink());
  const [, id, key] = new URL(link).hash.split('/');
  const box = openBox(new Uint8Array(fs.readFileSync(path.join(dir, 'keep', id))));
  const saved = (await openIdentityCard(box.card, key)).db;
  assert.equal(saved.sk === sk, true);
  assert.ok(!('voice' in saved) && !('learned' in saved));
  const d = await device(false);
  assert.equal(await d.evaluate(() => !!window.__jt.state.voice), false);
  assert.equal(await b.evaluate(() => window.__jt.state.voice?.id), voice.id);
  // ---- deleting my voice (0.7.2): the synced copy goes too, learning stops, and nothing brings it back
  await b.evaluate(() => window.__jt.syncVoice());
  await b.waitForFunction(() => !window.__jt.state.voiceSync.busy);
  if (!(await sw(b).isChecked())) await sw(b).click();
  await b.waitForFunction(() => window.__jt.state.voiceSync.on && window.__jt.state.voiceSync.stored);
  await b.evaluate(() => window.__jt.setSetting({ learnVoice: true }));
  await b.evaluate(() => window.__jt.deleteVoice());
  await b.waitForFunction(() => !window.__jt.state.voiceSync.stored && !window.__jt.state.voiceSync.busy);
  const after = await b.evaluate(async () => {
    const d = await window.jt.load();
    return { voice: d.voice, learned: d.learned, gone: d.voiceGone, learn: window.__jt.state.set.learnVoice };
  });
  assert.equal(after.voice ?? null, null);
  assert.equal(after.learned ?? null, null);
  assert.equal(typeof after.gone, 'number');
  assert.equal(after.learn, false);
  assert.equal(await b.evaluate(() => window.__jt.state.toast?.text), 'voice.deleted');
  // a device that still has the voice cannot write the deleted copy back with what it knew before
  await a.evaluate(() => window.__jt.syncVoice('replace'));
  await a.waitForFunction(() => !window.__jt.state.voiceSync.busy);
  await b.evaluate(() => window.__jt.syncVoice());
  await b.waitForFunction(() => !window.__jt.state.voiceSync.busy);
  assert.equal(await b.evaluate(() => !!window.__jt.state.voice), false);
  // a card made now carries no voice, also not from the device that kept one
  const png = await a.evaluate(
    () =>
      new Promise(r =>
        Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).toBlob(x =>
          x.arrayBuffer().then(y => r([...new Uint8Array(y)])),
        ),
      ),
  );
  const made = await a.evaluate(
    p => window.jt.cardMake({ png: Uint8Array.from(p), password: 'correct horse battery', talks: true }),
    png,
  );
  const opened = await openIdentityCard(new Uint8Array(Object.values(made)), 'correct horse battery');
  assert.equal(opened.db.sk, sk);
  assert.ok(!('voice' in opened.db) && !('learned' in opened.db));
  console.log('OK: enable, restore without sharing, pause, erase, stale write, fresh device, local retention, delete');
} finally {
  await browser?.close();
  await srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
