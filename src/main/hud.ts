import { BrowserWindow, globalShortcut, ipcMain, screen, app, type Display } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { HudAct, HudFrame, HudWin } from '../shared/hud.ts';

// The in-game overlay (shared/hud.ts, research 46). Pinned widgets are small windows of their own: transparent, topmost, never focusable,
// mouse and keyboard pass through. Nothing is injected into any program. The interactive layer is one window over the display that takes
// the focus only while it is open (the hotkey, Esc or "back to the game" close it, and the keyboard goes back to the game).
// Widgets show while a full-screen program is in front (or always, by choice), on that program's monitor; `capture.exe watch` tells which
// window is in front. Windows are made only when first needed, so people who never play pay nothing but that small helper during calls.
type Fg = {
  hwnd: string;
  pid: number;
  full: boolean;
  qns: number;
  mon: { x: number; y: number; w: number; h: number };
};
export function installHud(owner: BrowserWindow) {
  type Entry = { w: BrowserWindow; ready: boolean; size?: { w: number; h: number } };
  const wins: Partial<Record<HudWin, Entry>> = {};
  let frame: HudFrame | null = null,
    open = false,
    key: string | null = null,
    registered: string | null = null,
    busyTold = false,
    helper: ChildProcess | null = null,
    /** `starting` until the helper's first line: nothing shows yet; `none`: no helper (an old capture.exe), the widgets show as before */
    watch: 'off' | 'starting' | 'ok' | 'none' = 'off',
    fg: Fg | null = null,
    target: string | null = null;

  // the main window can be gone while its last messages arrive (closing, reloading): never touch a destroyed window
  const fromOwner = (e: { sender: Electron.WebContents }) => !owner.isDestroyed() && e.sender === owner.webContents;
  const ours = (pid: number) => pid === process.pid;
  /** A program of somebody else fills its monitor: a game in borderless or exclusive full screen, a full-screen video. Without the helper
   * (an old capture.exe) nothing can be known, and the widgets behave as before: always. */
  const game = () =>
    watch === 'none' || (watch === 'ok' && !!fg && !ours(fg.pid) && (fg.full || fg.qns === 2 || fg.qns === 3));
  const shown = () => !!frame && frame.hud.on && (frame.hud.when === 'always' || game());
  const display = (): Display => {
    if (watch === 'ok' && game() && fg) {
      const m = fg.mon;
      return screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: m.x + m.w / 2, y: m.y + m.h / 2 }));
    }
    return (
      (frame?.hud.display !== undefined && screen.getAllDisplays().find(d => d.id === frame!.hud.display)) ||
      screen.getPrimaryDisplay()
    );
  };
  const protect = () => frame?.protect !== false;

  function make(kind: HudWin): Entry {
    const hub = kind === 'hub';
    const w = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      focusable: hub,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      hasShadow: false,
      fullscreenable: false,
      thickFrame: false,
      title: hub ? 'JustChat overlay' : 'JustChat overlay ' + kind,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: hub,
        preload: path.join(__dirname, 'hud.cjs'),
      },
    });
    if (!hub) w.setIgnoreMouseEvents(true);
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setContentProtection(protect());
    w.on('page-title-updated', e => e.preventDefault()); // the window keeps its own title, one per widget
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
    const entry: Entry = { w, ready: false };
    w.on('closed', () => {
      if (wins[kind]?.w === w) delete wins[kind];
    });
    w.webContents.once('did-finish-load', () => {
      entry.ready = true;
      paint();
    });
    if (hub) {
      w.webContents.on('before-input-event', (e, input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
        }
      });
    }
    void w.loadFile(path.join(__dirname, 'hud.html'), { query: { w: kind } });
    wins[kind] = entry;
    return entry;
  }
  const destroy = (kind: HudWin) => {
    const e = wins[kind];
    delete wins[kind];
    if (e && !e.w.isDestroyed()) e.w.destroy();
  };

  /** Where a pinned widget stands: x and y share out the free room of the work area, as the caption window does. */
  function place(kind: 'voice' | 'chat', size: { w: number; h: number }) {
    const r = display().workArea,
      s = frame!.hud[kind],
      width = Math.min(r.width, Math.max(1, Math.round(size.w))),
      height = Math.min(r.height, Math.max(1, Math.round(size.h)));
    return {
      width,
      height,
      x: r.x + Math.round(((r.width - width) * s.x) / 100),
      y: r.y + Math.round(((r.height - height) * s.y) / 100),
    };
  }

  function paint() {
    syncKey();
    if (!frame) return;
    const d = display(),
      visible = shown();
    for (const kind of ['voice', 'chat'] as const) {
      if (wins[kind]?.w.isDestroyed()) delete wins[kind];
      if (!frame.hud[kind].on) {
        destroy(kind);
        continue;
      }
      if (!wins[kind] && !visible) continue; // made when first needed
      const e = wins[kind] ?? make(kind);
      if (!e.ready) continue;
      if (e.w.isContentProtected() !== protect()) e.w.setContentProtection(protect());
      e.w.webContents.send('frame', frame);
      const size = e.size;
      if (open || !visible || !size || size.w < 2 || size.h < 2) {
        if (e.w.isVisible()) e.w.hide();
        continue;
      }
      const b = place(kind, size),
        p = e.w.getBounds();
      if (p.x !== b.x || p.y !== b.y || p.width !== b.width || p.height !== b.height) e.w.setBounds(b);
      if (!e.w.isVisible()) e.w.showInactive();
    }
    if (wins.hub?.w.isDestroyed()) delete wins.hub;
    // the layer is made ahead, hidden, once a game is in front, so the hotkey opens it at once
    if (!wins.hub && frame.hud.on && (open || (watch === 'ok' && game()))) make('hub');
    const hub = wins.hub;
    if (hub?.ready) {
      if (hub.w.isContentProtected() !== protect()) hub.w.setContentProtection(protect());
      const b = d.bounds,
        a = d.workArea;
      hub.w.webContents.send('frame', { ...frame, area: { x: a.x - b.x, y: a.y - b.y, w: a.width, h: a.height } });
      if (open) {
        const p = hub.w.getBounds();
        if (p.x !== b.x || p.y !== b.y || p.width !== b.width || p.height !== b.height) hub.w.setBounds(b);
        if (!hub.w.isVisible()) {
          hub.w.show();
          hub.w.moveTop();
        }
        hub.w.focus();
      } else if (hub.w.isVisible()) hub.w.hide();
    }
  }

  function setOpen(v: boolean) {
    if (v && !frame) return;
    if (open === v) return;
    open = v;
    if (v) {
      // the window to give the keyboard back to: what was in front when the layer opened, if it was not ours
      if (fg && !ours(fg.pid) && fg.hwnd !== '0') target = fg.hwnd;
      if (!wins.hub) make('hub');
    } else if (target && helper?.stdin?.writable) {
      helper.stdin.write(`focus ${target}\n`); // while the layer still has the foreground, then it hides
    }
    paint();
    if (!owner.isDestroyed()) owner.webContents.send('hud:open', open);
  }

  /** The hotkey is held only while it can do something: a game in front, the layer open, or "always" chosen. Otherwise the key stays
   * free for typing in other programs (Shift+` is ~ on many keyboards). */
  function syncKey() {
    const want = frame && frame.hud.on && key && (open || frame.hud.when === 'always' || game()) ? key : null;
    if (want === registered) return;
    if (registered) globalShortcut.unregister(registered);
    registered = null;
    if (!want) return;
    try {
      if (globalShortcut.register(want, () => setOpen(!open))) registered = want;
    } catch {
      registered = null;
    }
    if (!registered && !busyTold && !owner.isDestroyed()) {
      busyTold = true;
      owner.webContents.send('hud:busy');
    }
  }

  function startHelper() {
    if (helper || watch === 'none') return; // tried once per call
    const exe = path.join(
      app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'),
      'native',
      'capture.exe',
    );
    let p: ChildProcess;
    try {
      p = spawn(exe, ['watch'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch {
      watch = 'none';
      return;
    }
    helper = p;
    watch = 'starting';
    // no line, or not "watch" (an old capture.exe prints its usage and ends): the widgets show as before
    const gone = () => {
      if (helper !== p) return;
      helper = null;
      watch = 'none';
      fg = null;
      paint();
    };
    let buf = '';
    p.stdout?.setEncoding('utf8');
    p.stdout?.on('data', (d: string) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = /^fg (\d+) (\d+) ([01]) (-?\d+) (-?\d+) (-?\d+) (\d+) (\d+)$/.exec(line);
        if (!m) continue;
        const was = shown(),
          wasGame = game(),
          before = fg ? fg.mon.x + ',' + fg.mon.y : '';
        fg = {
          hwnd: m[1],
          pid: +m[2],
          full: m[3] === '1',
          qns: +m[4],
          mon: { x: +m[5], y: +m[6], w: +m[7], h: +m[8] },
        };
        watch = 'ok';
        if (was !== shown() || wasGame !== game() || before !== fg.mon.x + ',' + fg.mon.y) paint();
      }
    });
    p.on('error', gone);
    p.on('exit', gone);
    p.stdin?.on('error', () => {});
  }
  function stopHelper() {
    const p = helper;
    helper = null;
    watch = 'off';
    fg = null;
    target = null;
    if (p) {
      p.stdin?.end();
      setTimeout(() => p.exitCode === null && p.kill(), 1500);
    }
  }

  function reset() {
    if (registered) globalShortcut.unregister(registered);
    registered = null;
    open = false;
    frame = null;
    busyTold = false;
    stopHelper();
    for (const k of ['voice', 'chat', 'hub'] as const) destroy(k);
  }

  ipcMain.handle('hud:shortcut', (e, k: string | null) => {
    if (!fromOwner(e)) return false;
    key = k || null;
    if (!key) busyTold = false;
    syncKey();
    return true;
  });
  ipcMain.on('hud:toggle', e => {
    if (fromOwner(e)) setOpen(!open);
  });
  ipcMain.on('hud:frame', (e, f: HudFrame | null) => {
    if (!fromOwner(e)) return;
    if (!f) {
      const k = key;
      reset();
      key = k; // the hotkey belongs to the call, which hud:shortcut ends
      return;
    }
    frame = f;
    startHelper();
    paint();
  });
  const from = (e: Electron.IpcMainEvent): HudWin | undefined =>
    (Object.keys(wins) as HudWin[]).find(
      k => wins[k] && !wins[k]!.w.isDestroyed() && wins[k]!.w.webContents === e.sender,
    );
  ipcMain.on('hud:size', (e, s: { w: number; h: number }) => {
    const k = from(e);
    if (!k || k === 'hub' || !s || !Number.isFinite(s.w) || !Number.isFinite(s.h)) return;
    const entry = wins[k]!;
    if (entry.size && entry.size.w === s.w && entry.size.h === s.h) return;
    entry.size = { w: s.w, h: s.h };
    paint();
  });
  ipcMain.on('hud:act', (e, a: HudAct) => {
    if (from(e) !== 'hub' || !a || typeof a.k !== 'string') return;
    if (a.k === 'close') return setOpen(false);
    if (a.k === 'open') {
      target = null; // JustChat comes to the front instead of the game
      setOpen(false);
      if (owner.isDestroyed()) return;
      if (owner.isMinimized()) owner.restore();
      owner.show();
      owner.focus();
      return;
    }
    if (a.k === 'leave') setOpen(false);
    if (!owner.isDestroyed()) owner.webContents.send('hud:act', a);
  });
  screen.on('display-metrics-changed', paint);
  screen.on('display-removed', paint);
  screen.on('display-added', paint);
  owner.webContents.on('render-process-gone', reset);
  owner.webContents.on('did-start-loading', reset);
  owner.on('closed', reset);
  app.on('will-quit', reset);
}
