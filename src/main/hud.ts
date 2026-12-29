import { BrowserWindow, globalShortcut, ipcMain, screen, app, type Display } from 'electron';
import path from 'node:path';
import type { HudAct, HudFrame, HudWin } from '../shared/hud.ts';

// The in-game overlay (shared/hud.ts, research 46). Pinned widgets are small windows of their own: transparent, topmost, never focusable,
// mouse and keyboard pass through. Nothing is injected into any program. The interactive layer is one window over the display that takes
// the focus only while it is open (the hotkey, Esc or "back to the game" close it). Windows exist only while a call is on and the
// overlay is switched on, so people who do not use it pay nothing.
export function installHud(owner: BrowserWindow) {
  type Entry = { w: BrowserWindow; ready: boolean; size?: { w: number; h: number } };
  const wins: Partial<Record<HudWin, Entry>> = {};
  let frame: HudFrame | null = null,
    open = false,
    registered: string | null = null;

  // the main window can be gone while its last messages arrive (closing, reloading): never touch a destroyed window
  const fromOwner = (e: { sender: Electron.WebContents }) => !owner.isDestroyed() && e.sender === owner.webContents;
  const display = (): Display =>
    (frame?.hud.display !== undefined && screen.getAllDisplays().find(d => d.id === frame!.hud.display)) ||
    screen.getPrimaryDisplay();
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
    if (!frame) return;
    const d = display();
    for (const kind of ['voice', 'chat'] as const) {
      const want = frame.hud[kind].on;
      if (!want) {
        destroy(kind);
        continue;
      }
      if (wins[kind]?.w.isDestroyed()) delete wins[kind];
      const e = wins[kind] ?? make(kind);
      if (!e.ready) continue;
      if (e.w.isContentProtected() !== protect()) e.w.setContentProtection(protect());
      e.w.webContents.send('frame', frame);
      const size = e.size;
      if (open || !size || size.w < 2 || size.h < 2) {
        if (e.w.isVisible()) e.w.hide();
        continue;
      }
      const b = place(kind, size),
        p = e.w.getBounds();
      if (p.x !== b.x || p.y !== b.y || p.width !== b.width || p.height !== b.height) e.w.setBounds(b);
      if (!e.w.isVisible()) e.w.showInactive();
    }
    if (wins.hub?.w.isDestroyed()) delete wins.hub;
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
    if (v && !wins.hub) make('hub');
    paint();
    if (!owner.isDestroyed()) owner.webContents.send('hud:open', open);
  }

  function release() {
    if (registered) globalShortcut.unregister(registered);
    registered = null;
  }
  function reset() {
    release();
    open = false;
    frame = null;
    for (const k of ['voice', 'chat', 'hub'] as const) destroy(k);
  }

  ipcMain.handle('hud:shortcut', (e, key: string | null) => {
    if (!fromOwner(e)) return false;
    if (registered === key && key) return true;
    release();
    if (!key) return true;
    try {
      if (globalShortcut.register(key, () => setOpen(!open))) registered = key;
    } catch {
      registered = null;
    }
    return !!registered;
  });
  ipcMain.on('hud:toggle', e => {
    if (fromOwner(e)) setOpen(!open);
  });
  ipcMain.on('hud:frame', (e, f: HudFrame | null) => {
    if (!fromOwner(e)) return;
    if (!f) {
      const keep = registered;
      reset();
      registered = keep; // the hotkey belongs to the call, which hud:shortcut ends
      return;
    }
    frame = f;
    // the hub is made ahead, hidden, so the hotkey opens it at once
    if (!wins.hub) make('hub');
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
