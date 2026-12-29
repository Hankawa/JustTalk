// The in-game overlay (0.7.6): pinned widgets that never take mouse, keyboard or focus, and the interactive layer that does while it is open.
// A real Windows desktop and an isolated main window; an invented call, no models, no network. Keys are never sent to the desktop: the layer
// is opened by the main window's own toggle, as the "arrange" button does.
//   node test/e2e/hud.mjs [<JustChat.exe>]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
/** A stand-in for a game: a borderless window of another process that fills the primary monitor and takes the foreground. It prints its
 * handle and closes itself after 25 s. */
const fakeGame = () =>
  new Promise((ok, no) => {
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'JustChat test game'; $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $f.BackColor = 'DarkSlateGray'; $l = New-Object Windows.Forms.Label; $l.Text = 'JustChat overlay test - closes by itself'; $l.ForeColor = 'White'; $l.AutoSize = $true; $l.Font = New-Object Drawing.Font('Segoe UI', 20); $l.Location = New-Object Drawing.Point(80, 80); $f.Controls.Add($l); $t = New-Object Windows.Forms.Timer; $t.Interval = 25000; $t.Add_Tick({ $f.Close() }); $t.Start(); $f.Add_Shown({ $f.Activate(); [Console]::Out.WriteLine($f.Handle.ToInt64()); [Console]::Out.Flush() }); [Windows.Forms.Application]::Run($f)",
      ],
      { windowsHide: false },
    );
    let out = '';
    p.stdout.on('data', d => {
      out += d;
      const m = /(\d+)/.exec(out);
      if (m) ok({ p, hwnd: m[1] });
    });
    p.on('error', no);
    setTimeout(() => no(new Error('the stand-in game did not start')), 15000);
  });
const foreground = () =>
  Number(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Add-Type -Name W -Namespace F -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")]public static extern System.IntPtr GetForegroundWindow();'; [F.W]::GetForegroundWindow().ToInt64()`,
      ],
      { windowsHide: true, encoding: 'utf8' },
    ),
  );
const KEY = 'Control+Shift+F10';
const out = path.join(LAB, 'e2e', 'hud-test');
fs.mkdirSync(out, { recursive: true });
const c = await launch('hud-test', {
  models: path.join(LAB, 'nothing'),
  args: ['--no-sites=1', '--disable-gpu'],
  exe: process.argv[2],
  db: {
    name: 'Nia',
    hears: ['zh'],
    onboarded: true,
    settings: {
      ui: 'zh',
      sounds: false,
      publicRelays: false,
      relays: ['ws://127.0.0.1:9'],
      hud: {
        on: true,
        when: 'always',
        key: KEY,
        voice: { on: true, x: 1, y: 20, opacity: 0.9, show: 'always', names: 'always', size: 'm' },
        chat: { on: true, x: 1, y: 70, opacity: 0.9, show: 'always', w: 380, h: 240 },
      },
    },
  },
});
const byTitle = t =>
  c.app.evaluate(({ BrowserWindow }, t) => {
    const b = BrowserWindow.getAllWindows().find(x => x.getTitle() === t);
    return (
      b && {
        top: b.isAlwaysOnTop(),
        focusable: b.isFocusable(),
        focused: b.isFocused(),
        visible: b.isVisible(),
        bounds: b.getBounds(),
        protect: b.isContentProtected(),
      }
    );
  }, t);
const exStyle = async t => {
  const hwnd = await c.app.evaluate(
    ({ BrowserWindow }, t) =>
      BrowserWindow.getAllWindows()
        .find(b => b.getTitle() === t)
        .getNativeWindowHandle()
        .readUInt32LE(),
    t,
  );
  return Number(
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
};
const page = async (t, sel) => {
  for (let i = 0; i < 60; i++) {
    const q = t === 'JustChat overlay' ? 'w=hub' : 'w=' + t.split(' ').pop();
    for (const w of c.app.windows())
      if (w.url().includes('hud.html') && w.url().includes(q) && (await w.$(sel).catch(() => null))) return w;
    await sleep(100);
  }
  throw new Error('no window ' + t + ' with ' + sel);
};
const registered = () => c.app.evaluate(({ globalShortcut }, k) => globalShortcut.isRegistered(k), KEY);
let pass = 0;
const ok = (n, v, i = '') => {
  assert.ok(v, n + ' ' + i);
  pass++;
  console.log('  PASS', n, i);
};
try {
  const p = c.page;
  p.setDefaultTimeout(5000);
  const mika = 'a'.repeat(64),
    leo = 'b'.repeat(64);
  await c.state((s, a) => {
    const now = Date.now(),
      mika = 'a'.repeat(64),
      leo = 'b'.repeat(64);
    a.up({
      call: {
        secret: 'hudtest',
        kind: 'room',
        since: now,
        name: 'Abend',
        people: [
          { id: mika, name: 'Mika', hue: 172, talking: true, muted: false, hears: ['en'] },
          { id: leo, name: 'Leo', hue: 30, talking: false, muted: true, hears: ['en'] },
        ],
        shows: [],
        huh: {},
        learn: {},
        chat: [
          {
            id: 'm1',
            who: mika,
            name: 'Mika',
            hue: 172,
            text: 'Ready for the next round?',
            out: '准备好下一局了吗？',
            at: now - 3000,
            mine: false,
          },
          { id: 'm2', who: leo, name: 'Leo', hue: 30, text: 'gg', at: now - 1000, mine: false },
        ],
        lines: [{ who: mika, key: 'l1', text: 'Push left', out: '往左推', lang: 'en', at: now, live: false }],
      },
      friends: [
        { pk: mika, name: 'Mika', hue: 172, state: 'friend', hears: ['en'], aka: [] },
        { pk: leo, name: 'Leo', hue: 30, state: 'friend', hears: ['en'], aka: [] },
      ],
    });
  });
  // ---- pinned widgets
  const voice = await page('JustChat overlay voice', '.hp'),
    chat = await page('JustChat overlay chat', '.hm');
  await sleep(500);
  const vs = await byTitle('JustChat overlay voice'),
    cs = await byTitle('JustChat overlay chat');
  ok(
    'the voice widget stands on top, unfocusable and unfocused',
    vs.top && !vs.focusable && !vs.focused && vs.visible,
    JSON.stringify(vs.bounds),
  );
  ok('the chat widget too', cs.top && !cs.focusable && !cs.focused && cs.visible, JSON.stringify(cs.bounds));
  ok(
    'mouse goes through both (WS_EX_TRANSPARENT)',
    ((await exStyle('JustChat overlay voice')) & 0x20) === 0x20 &&
      ((await exStyle('JustChat overlay chat')) & 0x20) === 0x20,
  );
  ok('kept out of recordings by default', vs.protect && cs.protect);
  const names = await voice.locator('.hp b').allInnerTexts();
  ok(
    'everybody in the call, me included',
    names.includes('Mika') && names.includes('Leo') && names.includes('Nia'),
    names.join(','),
  );
  ok('who speaks is marked', (await voice.locator('.hp.talking b').allInnerTexts()).includes('Mika'));
  ok('a muted person shows it', (await voice.locator('.hp.muted b').allInnerTexts()).includes('Leo'));
  const ct = await chat.innerText('body');
  ok(
    'the chat shows the translation and what was written',
    ct.includes('准备好下一局了吗？') && ct.includes('Ready for the next round?') && ct.includes('gg'),
    ct.replace(/\n/g, ' / '),
  );
  ok('the widget window fits its content', vs.bounds.width < 400 && vs.bounds.height < 250, JSON.stringify(vs.bounds));
  ok('the hotkey is held only in the call', await registered());
  const cost = await c.app.evaluate(({ BrowserWindow, app }) => {
    const pids = BrowserWindow.getAllWindows()
      .filter(b => b.getTitle().startsWith('JustChat overlay'))
      .map(b => b.webContents.getOSProcessId());
    const m = app.getAppMetrics().filter(x => pids.includes(x.pid));
    return {
      windows: pids.length,
      privateKiB: m.reduce((n, x) => n + (x.memory?.privateBytes ?? 0), 0),
      cpu: m.reduce((n, x) => n + (x.cpu?.percentCPUUsage ?? 0), 0),
    };
  });
  console.log('  overlay windows while on (incl. the hidden interactive layer):', JSON.stringify(cost));
  await voice.screenshot({ path: path.join(out, 'voice.png'), omitBackground: true });
  await chat.screenshot({ path: path.join(out, 'chat.png'), omitBackground: true });
  // only who speaks
  await c.state((s, a) =>
    a.setSetting({ hud: { ...s.set.hud, voice: { ...s.set.hud.voice, show: 'speaking', size: 'l' } } }),
  );
  await voice.waitForFunction(() => document.querySelectorAll('.hp').length === 1, null, { timeout: 3000 });
  ok('"only who speaks" lists only Mika', (await voice.locator('.hp b').allInnerTexts()).join() === 'Mika');
  // ---- the interactive layer
  await c.state(() => window.jt.hud.toggle());
  const hub = await page('JustChat overlay', '.hbar');
  await sleep(600);
  const hs = await byTitle('JustChat overlay');
  ok(
    'the layer opens over the display and takes the focus',
    hs.visible && hs.focusable && hs.focused,
    JSON.stringify(hs.bounds),
  );
  ok('pinned widgets give way to it', !(await byTitle('JustChat overlay voice')).visible);
  ok('it lists everybody, also who is quiet', (await hub.locator('.hbox.voice .hp').count()) === 3);
  await hub.screenshot({ path: path.join(out, 'hub.png') });
  // drag the voice widget by its title bar
  const head = hub.locator('.hbox.voice .hhead');
  const b0 = await head.boundingBox();
  await hub.mouse.move(b0.x + 30, b0.y + b0.height / 2);
  await hub.mouse.down();
  await hub.mouse.move(b0.x + 330, b0.y + 180, { steps: 8 });
  await hub.mouse.up();
  await sleep(400);
  const moved = await c.state(s => s.set.hud.voice);
  ok('dragging moves the widget and keeps where it is', moved.x > 5 && moved.y > 20, `x ${moved.x} y ${moved.y}`);
  // write a message
  await hub.locator('.hsend input').fill('马上来');
  await hub.locator('.hsend input').press('Enter');
  await sleep(500);
  const sent = await c.state(s => s.call.chat.map(m => m.text));
  ok('a message written in the layer goes to the call', sent.includes('马上来'), sent.join(' | '));
  // the call controls
  await hub.locator('.hctl').first().click();
  await sleep(300);
  ok('mute from the layer', await c.state(s => s.call.muted));
  // Esc goes back to the game
  await hub.keyboard.press('Escape');
  await sleep(500);
  ok('Esc closes the layer', !(await byTitle('JustChat overlay')).visible);
  ok('and the widget is back where it was put', (await byTitle('JustChat overlay voice')).visible);
  // ---- the default: widgets only over a full-screen program, and the keyboard goes back to it after the layer
  await c.state((s, a) =>
    a.setSetting({ hud: { ...s.set.hud, when: 'game', voice: { ...s.set.hud.voice, show: 'always' } } }),
  );
  await sleep(800);
  ok('with JustChat in front the widgets stay hidden', !(await byTitle('JustChat overlay voice'))?.visible);
  ok('and the hotkey is free for typing', !(await registered()));
  const g = await fakeGame();
  // Windows keeps a new process from taking the foreground while somebody works in another program (a game the person starts gets it);
  // the helper's own "focus" puts the stand-in in front, the same way it hands the keyboard back after the layer
  const helper = spawn(path.join(process.cwd(), 'resources', 'native', 'capture.exe'), ['watch'], {
    windowsHide: true,
  });
  try {
    await sleep(800);
    helper.stdin.write(`focus ${g.hwnd}\n`);
    await sleep(1200);
    ok('the stand-in game is in front', String(foreground()) === g.hwnd, `${foreground()} vs ${g.hwnd}`);
    let shownNow = false;
    for (let i = 0; i < 30 && !shownNow; i++) {
      shownNow = !!(await byTitle('JustChat overlay voice'))?.visible;
      if (!shownNow) await sleep(100);
    }
    ok('over a full-screen program the widgets appear', shownNow);
    ok('and the hotkey is held', await registered());
    await c.state(() => window.jt.hud.toggle());
    await sleep(800);
    ok('the layer takes the keyboard', !!(await byTitle('JustChat overlay'))?.focused);
    const hub2 = await page('JustChat overlay', '.hbar');
    await hub2.keyboard.press('Escape');
    await sleep(900);
    ok(
      'after Esc the game has the keyboard again, without a click',
      String(foreground()) === g.hwnd,
      `${foreground()} vs ${g.hwnd}`,
    );
    // JustChat to the front: the widgets go, the key is free again
    const mainHwnd = await c.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find(b => !b.getTitle().startsWith('JustChat overlay') && b.getTitle() !== 'JustChat CC')
        .getNativeWindowHandle()
        .readUInt32LE(),
    );
    helper.stdin.write(`focus ${mainHwnd}\n`);
    await sleep(1200);
    ok('JustChat is in front', foreground() === mainHwnd, `${foreground()} vs ${mainHwnd}`);
    ok('JustChat in front again: the widgets hide', !(await byTitle('JustChat overlay voice'))?.visible);
    ok('and the hotkey is released', !(await registered()));
  } finally {
    g.p.kill();
    helper.stdin.end();
  }
  // ---- the call ends: nothing stays
  await c.state((s, a) => a.up({ call: undefined }));
  await sleep(600);
  const left = await c.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .map(b => b.getTitle())
      .filter(t => t.startsWith('JustChat overlay')),
  );
  ok('after the call no overlay window is left', !left.length, left.join(','));
  ok('and the hotkey is free again', !(await registered()));
  const memory = await c.app.evaluate(({ app }) =>
    app.getAppMetrics().reduce((n, m) => n + (m.memory?.privateBytes ?? 0), 0),
  );
  console.log('  private memory of all processes after the call (KiB)', memory);
  // the main window goes away while its last messages are still on their way (closing, reloading): the main process must ignore them,
  // not stop with "Object has been destroyed" (a dialog on the person's desktop, seen in a 0.7.6 test build)
  const late = await c.app.evaluate(({ BrowserWindow, ipcMain }) => {
    const main = BrowserWindow.getAllWindows().find(
      b => !b.getTitle().startsWith('JustChat overlay') && b.getTitle() !== 'JustChat CC',
    );
    main?.destroy();
    const errs = [];
    for (const ch of ['hud:frame', 'hud:toggle', 'hud:size', 'hud:act', 'cc:show'])
      try {
        ipcMain.emit(ch, { sender: {} }, null);
      } catch (e) {
        errs.push(ch + ': ' + e.message);
      }
    return errs;
  });
  ok('messages arriving after the main window is gone are ignored', !late.length, late.join(' | '));
  assert.deepEqual(c.errors, []);
  console.log(`OK ${pass} checks`);
} finally {
  await c.close();
}
