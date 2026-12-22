// Local, disposable client. No models, public relays, system handlers or real microphone.
import assert from 'node:assert/strict';
import path from 'node:path';
import { launch, LAB } from './lib.mjs';
const dir = 'phase2-' + process.pid;
const isolated = {
  models: path.join(LAB, 'nothing'),
  args: ['--no-sites=1', '--disable-gpu', '--mute-audio'],
};
const [old, next] = ['01', '02'].map(x => x.repeat(32));
const saved = await launch(dir + '-history', {
  ...isolated,
  db: {
    name: 'Example',
    hears: ['zh'],
    onboarded: true,
    settings: { publicRelays: false, relays: ['ws://127.0.0.1:9'], sounds: false },
    groups: [old, next].map(secret => ({ secret, name: 'Example', at: 1, members: [] })),
    moved: [{ secret: old, next, until: Date.now() + 86400000, keep: [] }],
    gmsgs: { [old]: [{ id: 'a', at: 1, text: 'A' }], [next]: [{ id: 'b', at: 2, text: 'B' }] },
  },
});
try {
  assert.equal(await saved.state(s => s.groups.length), 1);
  await saved.page.evaluate(() => {
    window.__jt.createGroup('Other', []);
  });
} finally {
  await saved.close();
}
const reopened = await launch(dir + '-history', { ...isolated, fresh: false });
try {
  assert.equal(await reopened.state(s => s.groups.length), 2);
  assert.equal(await reopened.state((s, a) => a.hiddenGroups.length), 1);
  assert.deepEqual(await reopened.page.evaluate(k => window.__jt.messagesOf(k).map(m => m.id), next), ['a', 'b']);
  assert.deepEqual(await reopened.state(s => Object.values(s.gmsgs).map(l => l.length)), [1, 1]);
  console.log('PASS prior group records and separate histories survive ordinary save and restart');
} finally {
  await reopened.close();
}
const desk = await launch(dir, {
  models: path.join(LAB, 'nothing'),
  args: ['--tray=1', '--no-sites=1', '--disable-gpu', '--mute-audio'],
  db: {
    name: 'Example',
    hears: ['zh'],
    onboarded: true,
    settings: { publicRelays: false, relays: ['ws://127.0.0.1:9'], ui: 'zh', sounds: false },
  },
});
try {
  const p = desk.page;
  await p.evaluate(() => {
    const a = window.__jt,
      g = a.createGroup('Example', []),
      old = g.secret;
    a.moveGroup(g);
    const next = a.state.groups[0].secret;
    a.syncIn({ dv: 'other-device', g: [{ ...g, at: Date.now() + 10 }] });
    a.acceptInvite({ secret: old, name: 'Example', ch: { kind: 'text', id: '' } });
    if (a.state.groups.length !== 1 || a.state.view.secret !== next) throw Error('stale key returned');
    a.createGroup('Example', []);
    if (a.state.groups.length !== 2) throw Error('same names collapsed');
  });
  const x = p.locator('.titlebar .x'),
    box = p.locator('dialog[open]').filter({ hasText: '记住我的选择' });
  await x.click();
  await box.waitFor({ timeout: 5000 });
  await p.keyboard.press('Escape');
  await box.waitFor({ state: 'hidden', timeout: 3000 });
  await x.click();
  await box.locator('input').check();
  await box.locator('button.btn.main').click();
  await p.waitForFunction(() => window.__jt.state.set.askClose === false);
  assert.equal(
    await desk.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find(w => !w.isDestroyed())
        .isVisible(),
    ),
    false,
  );
  assert.deepEqual(desk.errors, []);
  console.log('PASS rotation, stale sync and link, homonyms, dismiss close, remember and hide');
} finally {
  await desk.close();
}
