import { BrowserWindow, globalShortcut, ipcMain, screen, app } from 'electron';
import path from 'node:path';
import type { Frame } from '../shared/overlay.ts';

export function installOverlay(owner: BrowserWindow) {
  let w: BrowserWindow | undefined,
    frame: Frame | null = null,
    ready = false,
    registered = false;
  const key = 'Control+Shift+F9';
  const close = () => {
    const old = w;
    w = undefined;
    ready = false;
    old?.destroy();
  };
  function render() {
    if (!frame) return;
    if (!w) {
      const panel = (w = new BrowserWindow({
        show: false,
        frame: false,
        transparent: true,
        focusable: false,
        skipTaskbar: true,
        resizable: false,
        hasShadow: false,
        fullscreenable: false,
        thickFrame: false,
        title: 'JustChat CC',
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          preload: path.join(__dirname, 'overlay.cjs'),
        },
      }));
      panel.setIgnoreMouseEvents(true);
      panel.setAlwaysOnTop(true, 'screen-saver');
      panel.setContentProtection(frame.style.protect !== false);
      panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      panel.webContents.on('will-navigate', e => e.preventDefault());
      panel.on('closed', () => {
        if (w === panel) {
          w = undefined;
          ready = false;
        }
      });
      panel.webContents.once('did-finish-load', () => {
        if (w === panel) {
          ready = true;
          render();
        }
      });
      void panel.loadFile(path.join(__dirname, 'overlay.html'));
    }
    if (!ready) return;
    const protect = frame.style.protect !== false;
    if (w.isContentProtected() !== protect) w.setContentProtection(protect);
    if (!frame.rows.length) {
      w.hide();
      w.webContents.send('paint', frame);
      return;
    }
    const p = frame.style;
    const d =
      screen.getAllDisplays().find(x => x.id === p.display) ?? screen.getDisplayMatching(owner.getNormalBounds());
    const r = d.workArea;
    const width = Math.min(Math.round(r.width * 0.94), Math.max(520, Math.round(r.width * 0.58), p.size * 28));
    const height = Math.min(Math.round(r.height * 0.9), Math.round(p.size * 13 + 80));
    const b = {
      width,
      height,
      x: r.x + Math.round(((r.width - width) * p.x) / 100),
      y: r.y + Math.round(((r.height - height) * p.y) / 100),
    };
    const prev = w.getBounds();
    if (prev.x !== b.x || prev.y !== b.y || prev.width !== width || prev.height !== height) w.setBounds(b);
    w.webContents.send('paint', frame);
    if (!w.isVisible()) w.showInactive();
  }
  const release = () => {
    if (registered) globalShortcut.unregister(key);
    registered = false;
  };
  function reset() {
    release();
    frame = null;
    close();
  }
  ipcMain.handle('cc:shortcut', (e, active) => {
    if (owner.isDestroyed() || e.sender !== owner.webContents) return false;
    if (!active) {
      release();
      return true;
    }
    if (!registered)
      registered = globalShortcut.register(key, () => {
        if (!owner.isDestroyed()) owner.webContents.send('cc:toggle');
      });
    return registered;
  });
  ipcMain.handle('cc:displays', e =>
    !owner.isDestroyed() && e.sender === owner.webContents
      ? screen.getAllDisplays().map(({ id, label }) => ({ id, label }))
      : [],
  );
  ipcMain.on('cc:show', (e, f: Frame | null) => {
    if (owner.isDestroyed() || e.sender !== owner.webContents) return;
    frame = f;
    if (!frame) close();
    else if (w || frame.rows.length) render();
  });
  screen.on('display-metrics-changed', render);
  screen.on('display-removed', render);
  screen.on('display-added', render);
  owner.on('moved', render);
  owner.webContents.on('render-process-gone', reset);
  owner.webContents.on('did-start-loading', reset);
  owner.on('closed', reset);
  app.on('will-quit', reset);
}
