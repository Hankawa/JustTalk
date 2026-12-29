// A real Windows panel and an isolated main window. Only invented captions, no models.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { launch, LAB, sleep } from './lib.mjs';
const c = await launch('overlay-test', {
  models: path.join(LAB, 'nothing'),
  args: ['--no-sites=1', '--disable-gpu'],
  exe: process.argv[2],
  db: {
    name: 'Nia',
    hears: ['zh'],
    onboarded: true,
    settings: { ui: 'zh', sounds: false, publicRelays: false, relays: ['ws://127.0.0.1:9'] },
  },
});
try {
  const p = c.page;
  p.setDefaultTimeout(5000);
  const registered = () => c.app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Shift+F9'));
  const open = async () => {
    const w = await c.app.waitForEvent('window', { timeout: 5000 });
    await w.waitForSelector('section', { timeout: 5000 });
    return w;
  };
  await c.state((_, a) => a.ask('settings:cc'));
  await p.locator('.switch').filter({ hasText: '桌面悬浮字幕' }).click();
  await p.getByText('预览字幕', { exact: true }).scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(LAB, 'e2e', 'overlay-test', 'settings.png') });
  const preview = open();
  await p.getByText('预览字幕', { exact: true }).click();
  const sample = await preview;
  assert.match(await sample.innerText('body'), /准备好了吗/);
  const protectedWindow = () =>
    c.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find(b => b.getTitle() === 'JustChat CC')
        ?.isContentProtected(),
    );
  const protection = p.locator('.switch').filter({ hasText: '悬浮字幕录屏保护' });
  assert.equal(await protectedWindow(), true);
  for (const value of [false, true]) {
    await protection.click();
    await sample.waitForFunction(() => !!document.body.innerText);
    for (let i = 0; i < 20 && (await protectedWindow()) !== value; i++) await sleep(50);
    assert.equal(await protectedWindow(), value);
  }
  assert.equal(await registered(), false);
  const size = p.locator('.range').filter({ hasText: '悬浮字幕字号' }).locator('input');
  await size.press('ArrowRight');
  await sample.waitForFunction(() => document.body.style.fontSize === '27px', null, { timeout: 2500 });
  await size.press('ArrowLeft');
  await sample.waitForFunction(() => document.body.style.fontSize === '26px', null, { timeout: 2500 });
  await p.getByText('停止预览', { exact: true }).click();
  await sample.waitForEvent('close', { timeout: 2000 }).catch(() => {});
  assert.ok(sample.isClosed());
  await p.keyboard.press('Escape');
  const first = open();
  await c.state((s, a) => {
    const who = 'a'.repeat(64);
    a.setSetting({ seeMine: true });
    a.up({
      call: {
        secret: 'sample',
        kind: 'room',
        since: Date.now(),
        name: 'Test',
        people: [],
        shows: [],
        huh: {},
        learn: {},
        chat: [],
        lines: [
          { who, key: 'one', text: 'Ready?', lang: 'en', at: Date.now(), live: true },
          {
            who: s.me.pk,
            key: 'own',
            text: '好',
            lang: 'zh',
            at: Date.now(),
            live: false,
            mirror: { en: 'OK', ja: 'はい', ko: '네' },
          },
        ],
      },
      friends: [{ pk: who, name: 'Mika', hue: 172, state: 'friend', hears: ['en'], aka: [] }],
    });
  });
  const w = await first;
  // Another running client can legitimately own the system-wide shortcut.
  if (!(await registered())) {
    assert.equal(await c.state(s => s.toast?.text), 'cc.busy');
    console.log('Shortcut already in use; verified conflict notice');
  }
  assert.equal(await w.locator('div').innerText(), 'Ready?');
  assert.equal(await w.locator('section').count(), 1);
  assert.doesNotMatch(await w.innerText('body'), /好|OK|はい|네/);
  assert.deepEqual(
    await c.app.evaluate(({ BrowserWindow }) => {
      const x = BrowserWindow.getAllWindows().find(b => b.getTitle() === 'JustChat CC');
      return [x.isAlwaysOnTop(), x.isFocusable(), x.isFocused(), x.isVisible()];
    }),
    [true, false, false, true],
  );
  const memory = await c.app.evaluate(({ BrowserWindow, app }) => {
    const pid = BrowserWindow.getAllWindows()
      .find(b => b.getTitle() === 'JustChat CC')
      .webContents.getOSProcessId();
    return app.getAppMetrics().find(m => m.pid === pid)?.memory;
  });
  console.log('caption renderer snapshot (KiB)', memory);
  const hwnd = await c.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find(b => b.getTitle() === 'JustChat CC')
      .getNativeWindowHandle()
      .readUInt32LE(),
  );
  const style = Number(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -Name Window -Namespace Test -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")]public static extern int GetWindowLongW(System.IntPtr h,int n);'; [Test.Window]::GetWindowLongW([IntPtr]${hwnd}, -20)`,
      ],
      { windowsHide: true, encoding: 'utf8' },
    ),
  );
  assert.equal(style & 0x20, 0x20, 'WS_EX_TRANSPARENT');
  await c.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find(b => b.getTitle() !== 'JustChat CC' && !b.getTitle().startsWith('JustChat overlay'))
      .minimize(),
  );
  await c.state((s, a) =>
    a.up({
      call: {
        ...s.call,
        lines: [
          { ...s.call.lines[0], live: false, out: '准备好了吗？' },
          { who: 'b'.repeat(64), key: 'two', at: Date.now(), text: '行こう！', out: '出发吧！' },
        ],
      },
    }),
  );
  await w.getByText('出发吧！').waitFor({ timeout: 3000 });
  assert.equal(await w.locator('section').count(), 2);
  assert.equal(await w.locator('b').first().innerText(), 'Mika');
  await w.screenshot({ path: path.join(LAB, 'e2e', 'overlay-test', 'captions.png'), omitBackground: true });
  await c.state((s, a) =>
    a.setSetting({ overlay: { ...s.set.overlay, mode: 'target', shade: 0, names: false, size: 32, y: 10 } }),
  );
  await w.waitForFunction(() => document.querySelector('small') === null, null, { timeout: 3000 });
  assert.equal(await w.locator('b').count(), 0);
  assert.equal(
    await w.evaluate(() => getComputedStyle(document.querySelector('section')).backgroundColor),
    'rgba(10, 10, 18, 0)',
  );
  await c.state((s, a) => {
    a.setSetting({ overlay: { ...s.set.overlay, mode: 'source' } });
    a.up({ call: { ...s.call, lines: [{ ...s.call.lines[0], text: 'one '.repeat(180) + 'END' }] } });
  });
  await w.waitForFunction(() => document.body.innerText.includes('END'), null, { timeout: 3000 });
  assert.equal(await w.locator('section').count(), 1);
  assert.ok(
    await w.evaluate(() => {
      const el = document.querySelector('div');
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 2;
    }),
  );
  await c.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find(b => b.getTitle() !== 'JustChat CC' && !b.getTitle().startsWith('JustChat overlay'))
      .webContents.send('cc:toggle'),
  );
  await sleep(1750);
  assert.ok(w.isClosed());
  assert.equal(await c.state(s => s.set.overlay.on), false);
  await c.state((s, a) => a.up({ call: undefined }));
  await sleep(300);
  assert.equal(await registered(), false);
  assert.deepEqual(c.errors, []);
  console.log(
    'OK preview, in-call shortcut handling, partial, revision, speakers, minimised, no focus, transparent target, toggle, cleanup',
  );
} finally {
  await c.close();
}
