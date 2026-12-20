// A real browser (Edge, or whatever `channel` names) with the page as it is served, for tests together with the desktop program.
import { chromium, firefox } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LAB, ROOT, sleep } from './lib.mjs';

/** Builds the page and serves it like the real server does. */
export async function serve(o = {}) {
  if (!process.argv.includes('--built'))
    execFileSync(process.execPath, ['scripts/build-web.mjs'], { cwd: ROOT, stdio: 'inherit' });
  const { start } = await import(pathToFileURL(path.join(ROOT, 'dist-server/server.mjs')).href);
  const s = await start({
    port: 0,
    host: '127.0.0.1',
    root: path.join(ROOT, 'dist-web'),
    mailbox: ':memory:',
    countTests: true,
    ...o,
  });
  return { ...s, url: `http://localhost:${s.port}/`, relayUrl: `ws://localhost:${s.port}/relay` };
}
/** One person in one browser with a profile of their own. `device`: a phone or tablet from Playwright's list. */
export async function browse(
  name,
  url,
  { wav, device, locale = 'en-US', engine = 'edge', link = '', fresh = true, headless = true, init } = {},
) {
  const data = path.join(LAB, 'e2e', 'web-' + name);
  if (fresh) fs.rmSync(data, { recursive: true, force: true });
  const fake = wav
      ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`]
      : ['--use-fake-device-for-media-stream'],
    common = { headless, locale, ...(device ?? { viewport: { width: 1180, height: 760 } }) };
  const ctx =
    engine === 'firefox'
      ? await firefox.launchPersistentContext(data, {
          ...common,
          // a copy in another folder, where Windows refuses to start the one Playwright installed
          ...(process.env.FIREFOX ? { executablePath: process.env.FIREFOX } : {}),
          firefoxUserPrefs: {
            'media.navigator.permission.disabled': true,
            'media.navigator.streams.fake': true,
            'media.autoplay.default': 0,
          },
        })
      : await chromium.launchPersistentContext(data, {
          ...common,
          channel: 'msedge',
          args: [
            '--use-fake-ui-for-media-stream',
            ...fake,
            '--autoplay-policy=no-user-gesture-required',
            '--mute-audio',
          ],
          permissions: ['microphone'],
        });
  const page = ctx.pages()[0] ?? (await ctx.newPage()),
    errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => {
    if (m.type() === 'error' && !/WebSocket connection|ERR_|wss:/.test(m.text())) errors.push(m.text());
  });
  // `init`: a script that runs before the page's own, e.g. to replace something of the app before it starts
  if (init) await ctx.addInitScript(init);
  await page.goto(url + link);
  await page.waitForFunction(() => window.__jt?.state.booted, null, { timeout: 30000 });
  const state = f => page.evaluate(`(${f})(window.__jt.state, window.__jt)`);
  return {
    name,
    ctx,
    page,
    errors,
    data,
    state,
    wait: async (f, ms = 60000) => {
      const t = Date.now();
      for (;;) {
        const v = await state(f).catch(() => undefined);
        if (v) return v;
        if (Date.now() - t > ms) throw new Error(name + ': timeout waiting for ' + f);
        await sleep(100);
      }
    },
    shot: f => page.screenshot({ path: path.join(LAB, 'shots', f + '.png') }),
    close: () => ctx.close().catch(() => {}),
  };
}

// ---- what every test with a browser does ----------------------------------------------------------------------------------------
/** Fills in the start page like a person would. */
export async function start(c, name) {
  // since 0.6.23 a name is given and its field folded away; the press is still the person's own
  await c.page.locator('main.start').waitFor({ timeout: 15000 });
  await c.page.evaluate(n => window.__jt.setProfile({ name: n }), name);
  await c.page.locator('form .btn.main').click();
  await c.wait(s => s.onboarded);
  await c.page.evaluate(() => window.__jt.setSetting({ sounds: false, learnTold: true }));
  await c.wait(s => s.relays.some(r => r.up), 20000);
}
/** Plays a prepared sentence (window.__clip) into somebody's microphone. */
export const say = (c, k) =>
  c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,f=Float32Array.from(window.__clip['${k}'],v=>v/32768),a=m.ctx.createBuffer(1,f.length,24000);a.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.start();return f.length/24})()`,
  );
/** Counts what is played as a translated voice. */
export const ears = c =>
  c.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);window.__n={};m.play=(i,k,x)=>{if(x)window.__n[i]=(window.__n[i]??0)+x.length;p(i,k,x)}})()`,
  );
export const heard = c => c.page.evaluate('Object.values(window.__n).reduce((a,b)=>a+b,0)/24000');
export const joined = (c, n, ms = 60000) =>
  c.wait(
    `s=>s.call&&s.call.people.length>=${n}&&s.call.people.every(p=>p.ready&&['direct','relayed'].includes(p.stats?.state))`,
    ms,
  );
export const outs = c =>
  c.state(s =>
    s.call.lines
      .filter(l => l.out)
      .map(l => l.out)
      .join(' '),
  );
