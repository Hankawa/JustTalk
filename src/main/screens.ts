// What can be shown to others: screens and windows with small pictures, and the sound of one application or of the whole computer without JustTalk itself.
import { app, desktopCapturer, MessageChannelMain, screen, session, utilityProcess, type WebContents } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface Source {
  id: string;
  kind: 'screen' | 'window';
  title: string;
  picture: string;
  icon?: string;
}
export type Sound = 'app' | 'all' | 'none';
let next: { id: string; sound: Sound } | undefined;

/** `own`: our window, which nobody wants to show. `quick`: names and icons only. Pictures of 14 windows took 3.1–3.5 s, the list without them
 *  0.3 s (docs/research/17-shared-real.md); the list shows at once and the pictures follow. Without pictures, windows that cannot be captured are
 *  still in it, until the pictures tell. */
export async function sources(own?: string, quick = false): Promise<Source[]> {
  const all = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: quick ? { width: 0, height: 0 } : { width: 320, height: 200 },
    fetchWindowIcons: true,
  });
  return all
    .filter(s => s.id !== own && (s.id.startsWith('screen') || (s.name && (quick || !s.thumbnail.isEmpty()))))
    .map(s => ({
      id: s.id,
      kind: s.id.startsWith('screen') ? 'screen' : 'window',
      title: s.name,
      picture: s.thumbnail.isEmpty() ? '' : 'data:image/jpeg;base64,' + s.thumbnail.toJPEG(72).toString('base64'),
      ...(s.appIcon && !s.appIcon.isEmpty() ? { icon: s.appIcon.resize({ width: 32 }).toDataURL() } : {}),
    }));
}
const exe = () =>
    path.join(
      app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'),
      'native',
      'capture.exe',
    ),
  handle = (id: string) => id.match(/^window:(\d+):/)?.[1];
/** Which process a window belongs to. */
function owner(id: string): Promise<number | undefined> {
  const h = handle(id);
  if (!h) return Promise.resolve(undefined);
  return new Promise(ok =>
    execFile(exe(), ['owner', h], { windowsHide: true, timeout: 5000 }, (e, out) => {
      const n = parseInt(String(out).trim(), 10);
      ok(!e && n > 0 ? n : undefined);
    }),
  );
}
/** Pictures of a window or screen by our own program, through a process of its own. False: this computer or this source cannot do it. */
export async function pictures(id: string, page: WebContents): Promise<boolean> {
  if (!fs.existsSync(exe())) return false;
  let args: string[];
  const h = handle(id);
  if (h) args = ['window', h];
  else {
    const s = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })).find(
        x => x.id === id,
      ),
      d = screen.getAllDisplays().find(x => String(x.id) === s?.display_id);
    if (!d) return false;
    const p = screen.dipToScreenPoint({
      x: d.bounds.x + Math.floor(d.bounds.width / 2),
      y: d.bounds.y + Math.floor(d.bounds.height / 2),
    });
    args = ['screen', String(Math.round(p.x)), String(Math.round(p.y))];
  }
  const host = utilityProcess.fork(path.join(__dirname, 'capture.cjs'), [], { serviceName: 'JustChat Capture' }),
    { port1, port2 } = new MessageChannelMain();
  host.postMessage({ exe: exe(), args }, [port1]);
  page.postMessage('pictures-port', null, [port2]);
  return true;
}
/** The page has already shown its own list, so the next request is answered with what was chosen there. */
export const choose = (c: { id: string; sound: Sound }) => {
  next = c;
};
export function handleCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_r, done) => {
    const c = next;
    next = undefined;
    const s =
      c &&
      (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).find(
        x => x.id === c.id,
      );
    if (!c || !s) return done({});
    // Electron passes these names on to Chromium, which knows more of them than Electron documents; test/e2e/screen.mjs notices if that ever ends
    let audio: string | undefined;
    if (c.sound === 'all') audio = 'loopbackWithoutChrome';
    else if (c.sound === 'app') {
      const pid = await owner(c.id);
      audio = pid ? `applicationLoopback:${pid}` : undefined;
    }
    done({ video: s, ...(audio ? { audio: audio as 'loopback' } : {}) });
  });
}
