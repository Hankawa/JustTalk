import { _electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LAB = path.join(ROOT, '.lab');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Starts a real, separate JustTalk process with its own data folder. `wav`: what its microphone hears. */
export async function launch(
  name,
  {
    wav,
    models = path.join(LAB, 'appmodels'),
    fresh = true,
    db,
    args = [],
    exe,
    size = [1180, 760],
    env = {},
    real,
  } = {},
) {
  const data = path.join(LAB, 'e2e', name);
  if (fresh) fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(data, { recursive: true });
  if (db)
    fs.writeFileSync(
      path.join(data, 'justtalk.json'),
      JSON.stringify({ bounds: { width: size[0], height: size[1] }, ...db }),
    );
  else if (fresh)
    fs.writeFileSync(path.join(data, 'justtalk.json'), JSON.stringify({ bounds: { width: size[0], height: size[1] } }));
  const a = [
    `--data-dir=${data}`,
    `--models=${models}`,
    '--e2e=1',
    // `real`: pictures of real windows. Chromium pretends everything or nothing, so the test has to replace the microphone itself, see mute().
    ...(real ? [] : ['--use-fake-ui-for-media-stream']),
    ...(real
      ? []
      : wav
        ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`]
        : ['--use-fake-device-for-media-stream']),
    ...args,
  ];
  const app = await _electron.launch({
    ...(exe ? { executablePath: exe, args: a } : { args: [ROOT, ...a] }),
    cwd: ROOT,
    env: { ...process.env, ...env },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => {
    // a relay that cannot be reached is the network's doing, not the program's (as in browser.mjs)
    if (m.type() === 'error' && !/WebSocket connection .* failed/.test(m.text())) errors.push(m.text());
  });
  await page.waitForFunction(() => window.__jt?.state.booted, null, { timeout: 30000 });
  const pid = app.process().pid;
  return {
    name,
    app,
    page,
    errors,
    data,
    pid,
    state: f => page.evaluate(`(${f})(window.__jt.state, window.__jt)`),
    wait: async (f, ms = 60000) => {
      const t = Date.now();
      for (;;) {
        const v = await page.evaluate(`(${f})(window.__jt.state, window.__jt)`);
        if (v) return v;
        if (Date.now() - t > ms) throw new Error(name + ': timeout waiting for ' + f);
        await sleep(100);
      }
    },
    shot: f => page.screenshot({ path: path.join(LAB, 'shots', f + '.png') }),
    close: () => app.close().catch(() => {}),
  };
}
/** Puts silence in the place of the microphone of this computer. */
export const mute = c =>
  c.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const x = new AudioContext(),
        o = x.createGain(),
        d = x.createMediaStreamDestination();
      o.connect(d);
      return d.stream;
    };
  });
