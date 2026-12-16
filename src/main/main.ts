import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  nativeTheme,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
  utilityProcess,
  type UtilityProcess,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const arg = (n: string) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const DEV = !app.isPackaged;
const profile = arg('profile');
if (profile && /^[\w-]{1,30}$/.test(profile))
  app.setPath('userData', path.join(app.getPath('appData'), 'JustTalk-' + profile));
const dataDir = arg('data-dir');
if (dataDir) app.setPath('userData', path.resolve(dataDir));
const res = (...p: string[]) =>
  DEV ? path.join(app.getAppPath(), 'resources', ...p) : path.join(process.resourcesPath, ...p);
let win: BrowserWindow | undefined,
  engine: UtilityProcess | undefined,
  engineUp: Promise<void>,
  pendingLink: string | undefined,
  blocker = -1,
  quitting = false;
const file = () => path.join(app.getPath('userData'), 'justtalk.json');
const SECRET = new Set(['sk', 'voice']); // identity key and voice profile are encrypted with the Windows account (DPAPI)
let db: Record<string, any> = {};
const load = () => {
  for (const f of [file(), file() + '.bak'])
    try {
      db = JSON.parse(fs.readFileSync(f, 'utf8'));
      return;
    } catch {
      /* first run or damaged: try backup */
    }
};
let saveT: any;
const flush = () => {
  clearTimeout(saveT);
  saveT = undefined;
  const f = file(),
    t = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(t, JSON.stringify(db));
  if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak');
  fs.renameSync(t, f);
};
const save = () => {
  saveT ??= setTimeout(flush, 250);
};
const dec = (v: any) => {
  if (!v?.enc) return v;
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(v.enc, 'base64')));
  } catch {
    return undefined;
  }
};
ipcMain.handle('store:all', () =>
  Object.fromEntries(Object.entries(db).map(([k, v]) => [k, SECRET.has(k) ? dec(v) : v])),
);
ipcMain.handle('store:set', (_e, k: string, v: unknown) => {
  if (typeof k !== 'string' || k === '__proto__') return;
  if (v === undefined || v === null) delete db[k];
  else
    db[k] =
      SECRET.has(k) && safeStorage.isEncryptionAvailable()
        ? { enc: safeStorage.encryptString(JSON.stringify(v)).toString('base64') }
        : v;
  save();
});
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  cpu: os.cpus()[0]?.model.trim() ?? '',
  cores: os.cpus().length,
  ramGB: Math.round(os.totalmem() / 2 ** 30),
  locale: app.getLocale(),
  link: pendingLink,
  e2e: arg('e2e') === '1',
  data: app.getPath('userData'),
}));
ipcMain.handle('app:linkTaken', () => {
  pendingLink = undefined;
});
ipcMain.handle('app:openExternal', (_e, u: string) => {
  if (/^https:\/\/(huggingface\.co|github\.com|modelscope\.cn)\//.test(u)) void shell.openExternal(u);
});
ipcMain.handle('app:pickModel', async () => {
  const r = await dialog.showOpenDialog(win!, {
    filters: [{ name: 'GGUF', extensions: ['gguf'] }],
    properties: ['openFile', 'multiSelections'],
  });
  return r.filePaths;
});
ipcMain.handle('app:showFolder', (_e, w: string) => {
  void shell.openPath(w === 'logs' ? path.join(app.getPath('userData'), 'logs') : modelsDir());
});
ipcMain.handle('app:pickModelsDir', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
  if (!r.filePaths[0]) return;
  db.modelsDir = r.filePaths[0];
  flush();
  await restartEngine();
  return db.modelsDir;
});
ipcMain.handle('app:inCall', (_e, on: boolean) => {
  if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && blocker >= 0) {
    powerSaveBlocker.stop(blocker);
    blocker = -1;
  }
});
ipcMain.handle('app:attention', () => {
  if (win && !win.isFocused()) {
    win.flashFrame(true);
    win.once('focus', () => win?.flashFrame(false));
  }
});
ipcMain.handle('app:focus', () => {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
});
ipcMain.on('win', (_e, a: string) => {
  if (a === 'min') win?.minimize();
  else if (a === 'max') win?.isMaximized() ? win.unmaximize() : win?.maximize();
  else if (a === 'close') win?.close();
});
const modelsDir = () => {
  const d = arg('models') ?? process.env.JT_MODELS ?? db.modelsDir;
  if (d)
    try {
      fs.mkdirSync(d, { recursive: true });
      return d as string;
    } catch {
      /* drive unplugged: fall back */
    }
  return path.join(app.getPath('userData'), 'models');
};
function startEngine() {
  engineUp = new Promise(r => {
    const dev = arg('device') ?? db.device ?? 'auto';
    engine = utilityProcess.fork(path.join(__dirname, 'engine.cjs'), [], {
      serviceName: 'JustTalk Engine',
      stdio: 'pipe',
    });
    const log = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(log, { recursive: true });
    const out = fs.createWriteStream(path.join(log, 'engine.log'));
    engine.stdout?.pipe(out);
    engine.stderr?.pipe(out);
    engine.on('message', (m: any) => {
      if (m.ready) r();
    });
    const me = engine;
    engine.on('exit', () => {
      if (engine === me && !quitting)
        setTimeout(() => {
          startEngine();
          void link();
        }, 800);
    }); // an engine crash must never take the call down
    engine.postMessage({
      init: {
        nativeDir: res('native'),
        modelsDir: modelsDir(),
        logDir: log,
        vadModel: res('silero_vad.onnx'),
        device: dev === 'auto' || dev === 'cpu' ? dev : +dev,
      },
    });
  });
}
async function link() {
  await engineUp;
  if (!win || win.isDestroyed()) return;
  const { port1, port2 } = new MessageChannelMain();
  engine!.postMessage({ port: true }, [port1]);
  win.webContents.postMessage('engine-port', null, [port2]);
}
async function stopEngine() {
  const e = engine;
  engine = undefined;
  if (!e) return;
  await new Promise<void>(r => {
    e.once('exit', () => r());
    e.postMessage({ quit: true });
    setTimeout(() => {
      e.kill();
      r();
    }, 5000);
  });
}
async function restartEngine() {
  await stopEngine();
  startEngine();
  await link();
}
ipcMain.handle('engine:link', () => link());
ipcMain.handle('engine:device', (_e, d: string) => {
  db.device = d;
  save();
});
function open() {
  const b = db.bounds ?? { width: 1180, height: 760 };
  win = new BrowserWindow({
    ...b,
    minWidth: 420,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14181b' : '#eef1ee',
    title: 'JustTalk' + (profile ? ` (${profile})` : ''),
    icon: res('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => {
    if (arg('e2e') === '1') win!.showInactive();
    else win!.show();
  });
  win.on('close', () => {
    if (win && !win.isMaximized() && !win.isMinimized()) {
      db.bounds = win.getBounds();
      flush();
    }
  });
  win.on('maximize', () => win?.webContents.send('win:max', true));
  win.on('unmaximize', () => win?.webContents.send('win:max', false));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  void win.loadFile(path.join(__dirname, 'index.html'));
}
const takeLink = (argv: string[]) => {
  const l = argv.find(a => a.startsWith('justtalk://'));
  if (!l) return;
  pendingLink = l;
  win?.webContents.send('app:link', l);
};
if (!profile && !dataDir && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    takeLink(argv);
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  if (!DEV && arg('e2e') !== '1') app.setAsDefaultProtocolClient('justtalk');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    load();
    takeLink(process.argv);
    const ok = new Set(['media', 'speaker-selection', 'notifications', 'clipboard-sanitized-write']);
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok.has(p)));
    session.defaultSession.setPermissionCheckHandler((_w, p) => ok.has(p));
    startEngine();
    open();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', e => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    if (saveT) flush();
    void stopEngine().finally(() => app.exit(0));
  });
}
