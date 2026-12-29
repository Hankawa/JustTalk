// The main process: window, notification area, stored data, updates, and the life of the engine process.
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  MessageChannelMain,
  nativeImage,
  nativeTheme,
  Notification,
  powerSaveBlocker,
  session,
  shell,
  Tray,
  utilityProcess,
  type UtilityProcess,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scrypt } from 'node:crypto';
import {
  CardError,
  inspect,
  makeIdentityCard,
  makeNameCard,
  merge,
  openIdentityCard,
  owner,
  pack,
  usePictures,
  useScrypt,
} from '../shared/card.ts';
import { choose, handleCapture, pictures, sources } from './screens.ts';
import { installOverlay } from './overlay.ts';
import { installHud } from './hud.ts';
import { Store } from './store.ts';
import { bytesToHex, getPublicKey, hexToBytes, token } from '../net/crypto.ts';
import { Updater } from './updater.ts';

const arg = (n: string) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const DEV = !app.isPackaged;
/** Driven by a test: no focus stealing, no changes to the system. */
const E2E = arg('e2e') === '1';
const profile = arg('profile');
const dataDir = arg('data-dir');
/** Release check (scripts/check-package.mjs): start the packaged program with its own data folder, write smoke.json there once the
 *  window has loaded, and quit. A program that cannot start (0.7.3 and 0.7.4 lacked electron-updater's dependencies) never writes it. */
const SMOKE = arg('smoke') === '1' && !!dataDir;
// The product was called JustTalk; its data stays where it always was, whatever the program is called now.
app.setPath('userData', path.join(app.getPath('appData'), app.getName().replace('JustChat', 'JustTalk')));
if (profile && /^[\w-]{1,30}$/.test(profile))
  app.setPath('userData', path.join(app.getPath('appData'), 'JustTalk-' + profile));
if (dataDir) app.setPath('userData', path.resolve(dataDir));
const res = (...p: string[]) =>
  DEV ? path.join(app.getAppPath(), 'resources', ...p) : path.join(process.resourcesPath, ...p);

const store = new Store();
let win: BrowserWindow | undefined;
let engine: UtilityProcess | undefined;
let engineUp: Promise<void>;
let pendingLink: string | undefined;
let blocker = -1;
let quitting = false;

// ---- stored data ----------------------------------------------------------------------------------------------------------
ipcMain.handle('store:all', () => store.all());
ipcMain.handle('store:set', (_e, k, v) => store.set(k, v));
/** What the window wants kept for finding causes later: who translates for whom, what each computer could do. Never what was said. */
ipcMain.handle('app:log', (_e, line: unknown) => {
  const f = path.join(app.getPath('userData'), 'logs', 'call.log');
  try {
    if ((fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0) > 2e6) fs.renameSync(f, f + '.1');
    fs.appendFileSync(f, `${new Date().toISOString()} ${String(line).slice(0, 2000)}\n`);
  } catch {
    /* a log must never take anything down */
  }
});
ipcMain.handle('pic:all', () => store.pictures());
ipcMain.handle('pic:save', (_e, h, b) => store.savePicture(h, b));
ipcMain.handle('pic:keep', (_e, h) => store.keepPictures(h));
ipcMain.handle('rec:list', () => store.records());
// research recordings (renderer/research.ts): one folder per call, files written in the order they come
ipcMain.handle('res:put', (_e, id: unknown, file: unknown, data: unknown, append: unknown) => {
  if (typeof id !== 'string' || !/^[\w-]{6,60}$/.test(id) || typeof file !== 'string' || !/^[\w.-]{1,80}$/.test(file))
    return;
  const dir = path.join(app.getPath('userData'), 'research', id);
  fs.mkdirSync(dir, { recursive: true });
  const b = typeof data === 'string' ? data : data instanceof Uint8Array ? Buffer.from(data) : undefined;
  if (b !== undefined) (append ? fs.appendFileSync : fs.writeFileSync)(path.join(dir, file), b);
});
// ---- files sent and received, diagnostics and logs (renderer/engine-client.ts, blobs) ------------------------------------------------
const AREAS = new Set(['files', 'diag', 'logs']);
const blobPath = (area: unknown, name: unknown) =>
  typeof area === 'string' &&
  AREAS.has(area) &&
  typeof name === 'string' &&
  /^[\w.-]{1,100}$/.test(name) &&
  !/^\.+$/.test(name)
    ? path.join(app.getPath('userData'), area, name)
    : undefined;
/** the program's own logs are written by the program, never through the window */
const writable = (area: unknown) => area === 'files' || area === 'diag';
ipcMain.handle('blob:put', (_e, area, name, data, append) => {
  const f = writable(area) ? blobPath(area, name) : undefined;
  const b = typeof data === 'string' ? data : data instanceof Uint8Array ? Buffer.from(data) : undefined;
  if (!f || b === undefined) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  (append ? fs.appendFileSync : fs.writeFileSync)(f, b);
});
ipcMain.handle('blob:read', (_e, area, name, from, to) => {
  const f = blobPath(area, name);
  if (!f) return undefined;
  try {
    const size = fs.statSync(f).size,
      a = Number.isSafeInteger(from) ? Math.max(0, from) : 0,
      b = Number.isSafeInteger(to) ? Math.min(size, to) : size;
    if (b - a > 64 << 20) return undefined; // read big files in parts
    const out = Buffer.alloc(Math.max(0, b - a)),
      fd = fs.openSync(f, 'r');
    try {
      fs.readSync(fd, out, 0, out.length, a);
    } finally {
      fs.closeSync(fd);
    }
    return new Uint8Array(out);
  } catch {
    return undefined;
  }
});
ipcMain.handle('blob:list', (_e, area) => {
  const dir = blobPath(area, 'x') && path.join(app.getPath('userData'), area);
  try {
    return fs.readdirSync(dir!).flatMap(name => {
      const st = fs.statSync(path.join(dir!, name));
      return st.isFile() ? [{ name, size: st.size, at: st.mtimeMs }] : [];
    });
  } catch {
    return [];
  }
});
ipcMain.handle('blob:move', (_e, area, from, to) => {
  const a = writable(area) ? blobPath(area, from) : undefined,
    b = writable(area) ? blobPath(area, to) : undefined;
  if (a && b) fs.renameSync(a, b);
});
ipcMain.handle('blob:drop', (_e, area, names) => {
  if (!writable(area)) return;
  if (names === undefined || names === null)
    return fs.rmSync(path.join(app.getPath('userData'), area), { recursive: true, force: true });
  if (Array.isArray(names))
    for (const n of names) {
      const f = blobPath(area, n);
      if (f) fs.rmSync(f, { force: true });
    }
});
ipcMain.handle('blob:saveAs', async (_e, area, name, as) => {
  const f = blobPath(area, name);
  if (!f || !fs.existsSync(f) || typeof as !== 'string') return false;
  const r = await dialog.showSaveDialog(win!, {
    defaultPath: path.join(app.getPath('downloads'), as.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').slice(-120) || 'file'),
  });
  if (r.canceled || !r.filePath) return false;
  fs.copyFileSync(f, r.filePath);
  return true;
});
ipcMain.handle('rec:get', (_e, id) => store.record(id));
ipcMain.handle('rec:put', (_e, r) => store.saveRecord(r));
ipcMain.handle('rec:drop', (_e, id) => store.dropRecord(id));

useScrypt(
  (pw, salt, { n, r, p }) =>
    new Promise((ok, no) => scrypt(pw, salt, 32, { N: n, r, p, maxmem: 1 << 30 }, (e, key) => (e ? no(e) : ok(key)))),
);
// ---- identity cards, see shared/card.ts --------------------------------------------------------------------------------------------
let card: { file: Uint8Array; open?: any } | undefined;
const answer = async <T>(f: () => Promise<T> | T): Promise<T | { error: string }> => {
  try {
    return await f();
  } catch (e) {
    return { error: e instanceof CardError ? e.code : 'failed' };
  }
};
const load = (file: Uint8Array) => {
  const kind = inspect(file);
  card = kind.kind === 'identity' ? { file } : undefined;
  return kind;
};
ipcMain.handle('card:load', (_e, bytes: Uint8Array) => answer(() => load(new Uint8Array(bytes))));
ipcMain.handle('card:pick', () =>
  answer(async () => {
    const r = await dialog.showOpenDialog(win!, {
      filters: [{ name: 'PNG', extensions: ['png'] }],
      properties: ['openFile'],
    });
    return r.canceled ? undefined : load(fs.readFileSync(r.filePaths[0]));
  }),
);
ipcMain.handle(
  'card:save',
  (
    _e,
    o: { png: Uint8Array; kind: 'identity' | 'name'; password?: string; talks?: boolean; code: string; name: string },
  ) =>
    answer(async () => {
      const png = new Uint8Array(o.png);
      let out: Uint8Array;
      if (o.kind === 'name') out = makeNameCard(png, o.code, o.name);
      else {
        const db = pack(store.all(), !!o.talks);
        out = await makeIdentityCard(
          png,
          { app: app.getVersion(), db, pictures: usePictures(db, store.pictures()) },
          String(o.password ?? ''),
        );
        // a card that cannot be opened again is worse than none
        if ((await openIdentityCard(out, String(o.password))).db.sk !== db.sk) throw new CardError('damaged');
      }
      const name = `JustChat ${o.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'card'}${o.kind === 'identity' ? ' ID' : ''}.png`,
        to = E2E
          ? path.join(app.getPath('userData'), o.kind + '.png')
          : (
              await dialog.showSaveDialog(win!, {
                defaultPath: path.join(app.getPath('pictures'), name),
                filters: [{ name: 'PNG', extensions: ['png'] }],
              })
            ).filePath;
      if (!to) return undefined;
      fs.writeFileSync(to, out);
      return { path: to };
    }),
);
ipcMain.handle('card:make', (_e, o: { png: Uint8Array; password: string; talks: boolean; recovery?: boolean }) =>
  answer(async () => {
    const db = pack(store.all(), !!o.talks),
      out = await makeIdentityCard(
        new Uint8Array(o.png),
        { app: app.getVersion(), db, pictures: usePictures(db, store.pictures()) },
        String(o.password),
      );
    if ((await openIdentityCard(out, String(o.password))).db.sk !== db.sk) throw new CardError('damaged');
    return out;
  }),
);
ipcMain.handle('card:open', (_e, password: string) =>
  answer(async () => {
    if (!card) throw new CardError('not-a-card');
    const j = (card.open = await openIdentityCard(card.file, String(password))),
      here = store.all();
    return owner(j, here, getPublicKey(hexToBytes(j.db.sk)));
  }),
);
ipcMain.handle('card:apply', () =>
  answer(() => {
    const j = card?.open;
    if (!j) throw new CardError('not-a-card');
    const here = store.all(),
      next = merge(here, j.db, here.sk === j.db.sk);
    for (const [h, b] of Object.entries(j.pictures ?? {})) store.savePicture(h, b);
    // from now on this is the computer in use; the others step aside as soon as they hear of it
    next.here = { id: here.here?.id ?? token(10), since: Math.max(Date.now(), (here.here?.since ?? 0) + 1) };
    store.replace(next);
    card = undefined;
    win?.webContents.reload();
    return true;
  }),
);
ipcMain.handle('app:reload', () => {
  store.flushIfPending();
  win?.webContents.reload();
});
ipcMain.handle('card:forget', () => {
  card = undefined;
});
/** A new key for the same person, after a card or its password fell into the wrong hands. */
ipcMain.handle('card:renew', (_e, sk: string) =>
  answer(() => {
    if (typeof sk !== 'string' || !/^[0-9a-f]{64}$/.test(sk)) throw new CardError('damaged');
    const here = store.all();
    // friends have to confirm the new key before they hear from me again
    const friends = (here.friends ?? []).map((f: any) => (f.state === 'friend' ? { ...f, state: 'out' } : f));
    store.replace({ ...here, sk, friends, formerly: bytesToHex(hexToBytes(here.sk)) });
    win?.webContents.reload();
    return true;
  }),
);

// ---- app --------------------------------------------------------------------------------------------------------------------
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  cpu: os.cpus()[0]?.model.trim() ?? '',
  cores: os.cpus().length,
  ramGB: Math.round(os.totalmem() / 2 ** 30),
  locale: app.getLocale(),
  // Windows lists the languages its owner added, in order; the locale is only the display language
  langs: [...app.getPreferredSystemLanguages(), app.getLocale()],
  link: pendingLink,
  e2e: E2E,
  data: app.getPath('userData'),
  sleepMs: E2E && arg('sleep-ms') ? +arg('sleep-ms')! : undefined,
}));
ipcMain.handle('app:linkTaken', () => {
  pendingLink = undefined;
});
ipcMain.handle('app:openExternal', (_e, u: string) => {
  // links people click in a conversation open in their browser; nothing but ordinary web addresses
  if (typeof u === 'string' && /^https?:\/\/[^\s\\]+$/i.test(u) && URL.canParse(u)) void shell.openExternal(u);
});
ipcMain.handle('app:pickModel', async () => {
  const r = await dialog.showOpenDialog(win!, {
    filters: [{ name: 'GGUF', extensions: ['gguf'] }],
    properties: ['openFile', 'multiSelections'],
  });
  return r.filePaths;
});
ipcMain.handle('app:pickModelsDir', async () => {
  const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
  if (!r.filePaths[0]) return;
  store.db.modelsDir = r.filePaths[0];
  store.flush();
  await restartEngine();
  return store.db.modelsDir;
});
ipcMain.handle('app:showFolder', (_e, w: string) => {
  const dirs: Record<string, string> = {
    logs: path.join(app.getPath('userData'), 'logs'),
    research: path.join(app.getPath('userData'), 'research'),
    data: app.getPath('userData'),
  };
  void shell.openPath(dirs[w] ?? modelsDir());
});
ipcMain.handle('screens:list', (_e, quick) => sources(win?.getMediaSourceId(), quick === true));
ipcMain.handle('screens:pictures', (e, id: string) => typeof id === 'string' && pictures(id, e.sender));
ipcMain.handle('screens:choose', (_e, c: { id: string; sound: 'app' | 'all' | 'none' }) => {
  if (typeof c?.id === 'string') choose({ id: c.id, sound: c.sound === 'app' || c.sound === 'all' ? c.sound : 'none' });
});
ipcMain.handle('app:inCall', (_e, on: boolean) => {
  if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && blocker >= 0) {
    powerSaveBlocker.stop(blocker);
    blocker = -1;
  }
});
ipcMain.handle('app:attention', () => {
  if (!win || win.isFocused() || E2E) return;
  win.flashFrame(true);
  win.once('focus', () => win?.flashFrame(false));
});
ipcMain.handle('app:focus', () => show());
ipcMain.on('win', (_e, a: string) => {
  if (a === 'min') win?.minimize();
  else if (a === 'max') win?.isMaximized() ? win.unmaximize() : win?.maximize();
  else if (a === 'close') win?.close();
  else if (a === 'hide' && tray) win?.hide();
  else if (a === 'quit' && _e.sender === win?.webContents) app.quit();
});
const modelsDir = () => {
  const d = arg('models') ?? process.env.JT_MODELS ?? store.db.modelsDir;
  if (d)
    try {
      fs.mkdirSync(d, { recursive: true });
      return d as string;
    } catch {
      /* drive unplugged: fall back */
    }
  return path.join(app.getPath('userData'), 'models');
};

// ---- updates ----------------------------------------------------------------------------------------------------------------
const updater = new Updater(s => win?.webContents.send('update', s), E2E ? arg('update-feed') : undefined);
ipcMain.handle('update:check', () => updater.check());
ipcMain.handle('update:download', () => updater.download());
ipcMain.handle('update:auto', (_e, on: boolean) => updater.auto(!!on && !E2E));
ipcMain.handle('update:install', async () => {
  if (!updater.ready) return;
  quitting = true;
  store.flushIfPending();
  await stopEngine(); // the installer cannot replace files that are in use
  updater.install(!E2E);
});

// ---- engine -----------------------------------------------------------------------------------------------------------------
function startEngine() {
  engineUp = new Promise(async ready => {
    const proxied = await session.defaultSession
      .resolveProxy('https://huggingface.co/')
      .then(p => !/^DIRECT$/i.test(p.trim()))
      .catch(() => false);
    const dev = arg('device') ?? store.db.device ?? 'auto';
    const me = utilityProcess.fork(path.join(__dirname, 'engine.cjs'), [], {
      serviceName: 'JustChat Engine',
      stdio: 'pipe',
    });
    engine = me;
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const out = fs.createWriteStream(path.join(logDir, 'engine.log'));
    me.stdout?.pipe(out);
    me.stderr?.pipe(out);
    me.on('message', (m: any) => {
      if (m.ready) ready();
    });
    me.on('exit', () => {
      // an engine crash must never take the call down
      if (engine === me && !quitting)
        setTimeout(() => {
          startEngine();
          void link();
        }, 800);
    });
    me.postMessage({
      init: {
        nativeDir: res('native'),
        modelsDir: modelsDir(),
        logDir,
        vadModel: res('silero_vad.onnx'),
        proxied,
        offline: E2E && arg('no-sites') === '1',
        device: dev === 'auto' || dev === 'cpu' || dev === 'lean' ? dev : +dev,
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
  store.db.device = d;
  store.save();
});

// ---- window -----------------------------------------------------------------------------------------------------------------
function open() {
  const b = store.db.bounds ?? { width: 1200, height: 780 };
  const w = new BrowserWindow({
    ...b,
    minWidth: 420,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17131f' : '#f1eff5',
    title: 'JustChat' + (profile ? ` (${profile})` : ''),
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
  win = w;
  installOverlay(w);
  installHud(w);
  const hidden = (h: boolean) => w.webContents.send('win:hidden', h);
  w.once('ready-to-show', () => (E2E ? w.showInactive() : w.show()));
  w.on('close', e => {
    if (!w.isMaximized() && !w.isMinimized()) {
      store.db.bounds = w.getBounds();
      store.flush();
    }
    if (quitting || !background.tray || !tray) return;
    e.preventDefault();
    if (background.askClose && !w.webContents.isCrashed()) {
      show();
      w.webContents.send('win:ask-close');
      return;
    }
    w.hide();
    if (!store.db.trayTold && !E2E) {
      store.db.trayTold = true;
      store.save();
      new Notification({ title: 'JustChat', body: words().still, silent: true }).show();
    }
  });
  w.on('hide', () => hidden(true));
  w.on('minimize', () => hidden(true));
  w.on('show', () => hidden(false));
  w.on('restore', () => hidden(false));
  w.on('maximize', () => w.webContents.send('win:max', true));
  w.on('unmaximize', () => w.webContents.send('win:max', false));
  // the only window a page may open is an empty one for a picture somebody shows, see renderer/ui/screens.tsx
  w.webContents.setWindowOpenHandler(d =>
    d.url === 'about:blank' && d.frameName.startsWith('jt-watch-')
      ? {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 1120,
            height: 630,
            minWidth: 320,
            minHeight: 180,
            autoHideMenuBar: true,
            backgroundColor: '#000000',
            icon: res('icon.png'),
            webPreferences: {
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              backgroundThrottling: false,
            },
          },
        }
      : { action: 'deny' },
  );
  w.webContents.on('will-navigate', e => e.preventDefault());
  if (SMOKE) {
    const errors: string[] = [];
    w.webContents.on('console-message', e => {
      if (e.level === 'error') errors.push(String(e.message).slice(0, 300));
    });
    w.webContents.once('did-finish-load', () =>
      setTimeout(() => {
        fs.writeFileSync(
          path.join(app.getPath('userData'), 'smoke.json'),
          JSON.stringify({ version: app.getVersion(), packaged: app.isPackaged, loaded: true, errors }),
        );
        app.exit(0);
      }, 3000),
    );
  }
  void w.loadFile(path.join(__dirname, 'index.html'));
}
function show() {
  if (win?.isMinimized()) win.restore();
  win?.show();
  win?.focus();
}

// ---- notification area --------------------------------------------------------------------------------------------------------
const WORDS = {
  zh: { open: '打开 JustChat', quit: '退出', dnd: '勿扰', still: '仍在后台运行，可以继续接收消息和来电。' },
  en: {
    open: 'Open JustChat',
    quit: 'Quit',
    dnd: 'Do Not Disturb',
    still: 'Still running, so you can get messages and calls.',
  },
  ja: {
    open: 'JustChatを開く',
    quit: '終了',
    dnd: '取り込み中',
    still: 'バックグラウンドで実行中です。メッセージと着信を受け取れます。',
  },
  ko: {
    open: 'JustChat 열기',
    quit: '종료',
    dnd: '방해 금지',
    still: '백그라운드에서 실행 중이며 메시지와 전화를 받을 수 있습니다.',
  },
  ru: {
    open: 'Открыть JustChat',
    quit: 'Выйти',
    dnd: 'Не беспокоить',
    still: 'Программа продолжает работать и принимает сообщения и звонки.',
  },
  id: {
    open: 'Buka JustChat',
    quit: 'Keluar',
    dnd: 'Jangan ganggu',
    still: 'Masih berjalan agar kamu tetap menerima pesan dan panggilan.',
  },
  th: { open: 'เปิด JustChat', quit: 'ออก', dnd: 'ห้ามรบกวน', still: 'ยังทำงานอยู่ เพื่อให้คุณรับข้อความและสายเรียกเข้าได้' },
  vi: {
    open: 'Mở JustChat',
    quit: 'Thoát',
    dnd: 'Không làm phiền',
    still: 'Vẫn đang chạy để bạn nhận tin nhắn và cuộc gọi.',
  },
};
const background = { tray: true, askClose: false, ui: 'en' as keyof typeof WORDS, dnd: false };
const words = () => WORDS[background.ui] ?? WORDS.en;
let tray: Tray | undefined;
ipcMain.handle('app:background', (_e, p: Partial<typeof background>) => {
  Object.assign(background, p);
  if (!background.tray || (E2E && arg('tray') !== '1')) {
    tray?.destroy();
    tray = undefined;
    return;
  }
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(res('icon.png')).resize({ width: 16, height: 16, quality: 'best' }));
    tray.setToolTip('JustChat');
    tray.on('click', show);
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: words().open, click: show },
      {
        label: words().dnd,
        type: 'checkbox',
        checked: background.dnd,
        click: i => win?.webContents.send('app:dnd', i.checked),
      },
      { type: 'separator' },
      { label: words().quit, click: () => app.quit() },
    ]),
  );
});

/** Installed just now from a browser that is moving its account here (0.6.6): the installer it downloaded carries a short code in its name
 *  (net/handoff.ts). Only file names are looked at, only in the downloads folder, only before anybody uses this program, and only for three hours. */
function movedHere(): string | undefined {
  try {
    const dir = (E2E && arg('downloads')) || app.getPath('downloads'),
      now = Date.now(),
      found = fs
        .readdirSync(dir)
        .flatMap(n => {
          const m = /^JustChat-Setup-[\d.]+-([a-z2-9]{16})(?: \(\d+\))?\.exe$/.exec(n);
          if (!m) return [];
          const at = fs.statSync(path.join(dir, n)).mtimeMs;
          return now - at < 3 * 3600e3 ? [{ code: m[1], at }] : [];
        })
        .sort((a, b) => b.at - a.at);
    return found[0] && `justtalk://move/${found[0].code}`;
  } catch {
    return undefined;
  }
}
// ---- start and end ------------------------------------------------------------------------------------------------------------
const takeLink = (argv: string[]) => {
  // links of both names: justtalk:// from before, justchat:// from now on
  const l = argv.find(a => /^just(?:talk|chat):\/\//.test(a))?.replace(/^justchat:/, 'justtalk:');
  if (!l) return;
  pendingLink = l;
  win?.webContents.send('app:link', l);
};
if (!profile && !dataDir && !app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId(DEV ? process.execPath : 'app.justtalk.desktop'); // without it Windows shows no notifications
  app.on('second-instance', (_e, argv) => {
    takeLink(argv);
    show();
  });
  if (!DEV && !E2E) for (const s of ['justchat', 'justtalk']) app.setAsDefaultProtocolClient(s);
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    store.load();
    takeLink(process.argv);
    if (!pendingLink && !store.all().onboarded) pendingLink = movedHere();
    handleCapture();
    const ok = new Set([
      'media',
      'display-capture',
      'fullscreen',
      'speaker-selection',
      'notifications',
      'clipboard-sanitized-write',
      // settings → captions lists the fonts of this computer when asked (0.7.6)
      'local-fonts',
    ]);
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok.has(p)));
    session.defaultSession.setPermissionCheckHandler((_w, p) => ok.has(p));
    startEngine();
    open();
  });
  app.on('window-all-closed', () => app.quit());
  let ended = false;
  app.on('before-quit', e => {
    if (ended || quitting) return;
    quitting = true;
    e.preventDefault();
    store.flushIfPending();
    void stopEngine().finally(() => {
      ended = true;
      // an update the user downloaded but did not install is put in place on the way out
      if (updater.ready) updater.install(false);
      else app.exit(0);
    });
  });
}
