// The community cloud for real: two browsers without any model, in Chinese and English, through our gateway and the community pool (no code)
// to our own engine on Modal (cloud/). Sound is FLEURS read speech, never a real call. Spends a few cents of the Modal account.
//   node test/e2e/cloud-own.mjs [--built] [--sentences=8]          (cloud.env.local: JT_CLOUD_URL, JT_CLOUD_TOKEN)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { LAB, ROOT, sleep } from './lib.mjs';
import { browse, ears, heard, joined, outs, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';

const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  J = JSON.stringify,
  COUNT = +(arg('sentences') ?? 8);
const env = Object.fromEntries(
  fs
    .readFileSync(path.join(ROOT, 'cloud.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter(l => /^[A-Z_]+=/.test(l))
    .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
const SET = { zh: 'cmn_hans_cn', en: 'en_us' };
const fleurs = (l, n) =>
  fs
    .readFileSync(path.join(LAB, 'data/fleurs', SET[l] + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(x => x.split('\t'))
    .filter(x => +x[5] / 16000 > 2.5 && +x[5] / 16000 < 6)
    .slice(0, n)
    .map(x =>
      Array.from(
        new Int16Array(
          execFileSync(
            'ffmpeg',
            [
              '-v',
              'error',
              '-i',
              path.join(LAB, 'data/fleurs', SET[l], 'dev', x[1]),
              '-ac',
              '1',
              '-ar',
              '24000',
              '-f',
              's16le',
              '-',
            ],
            {
              maxBuffer: 1 << 26,
            },
          ).buffer,
        ),
      ),
    );

const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  silent = path.join(LAB, 'silence.wav');
process.argv.includes('--built') || execFileSync(process.execPath, ['scripts/build-web.mjs'], { cwd: ROOT });
process.argv.push('--built');
const S = await import(pathToFileURL(path.join(ROOT, 'dist-server/server.mjs')).href);
const purseFile = path.join(LAB, 'e2e', 'purse-own.db');
for (const x of ['', '-wal', '-shm']) fs.rmSync(purseFile + x, { force: true });
const own = { url: env.JT_CLOUD_URL, token: env.JT_CLOUD_TOKEN, usdPerSec: 0.9 / 3600 },
  purse = new S.Purse(purseFile, { day: 1, month: 0, personDay: 0.5, free: 30, extra: 0, open: true }),
  g = new S.Gateway(purse, {
    ear: () => new S.OwnEar(own),
    minds: [new S.OwnMind(own)],
    mouth: new S.OwnMouth(own),
    names: 'JustChat community cloud',
  }),
  srv = await serve({ relays: [url], cloud: g });
let a, b;
try {
  [a, b] = await Promise.all([
    browse('own-a', srv.url, { wav: silent, locale: 'zh-CN' }),
    browse('own-b', srv.url, { wav: silent, locale: 'en-US' }),
  ]);
  await start(a, '小林');
  await start(b, 'Sam');
  const zh = fleurs('zh', COUNT + 2),
    en = fleurs('en', 2);
  for (const c of [a, b]) await c.page.evaluate(`window.__clip=${J({ zh: zh[0], en: en[0] })}`);
  const secret = await a.page.evaluate(() => window.__jt.newRoom('Cloud').then(() => window.__jt.state.call.secret));
  await b.page.evaluate(`window.__jt.join('${secret}','Cloud','room')`);
  await Promise.all([joined(a, 1), joined(b, 1)]);
  await a.wait(s => s.call.lost, 15000);
  for (const c of [a, b]) {
    await c.page.locator('.strip.lost .btn').last().click();
    await c.page.locator('dialog .switch input').click();
    await c.wait(s => s.cloud?.up && !s.cloud.no, 20000);
    if (c === a) await c.shot('own-cloud-dialog');
    await c.page.keyboard.press('Escape');
  }
  ok(
    'no code is needed: the community pool lets everybody in',
    await a.state(s => s.cloud.no === undefined && s.cloud.pool > 0.99),
  );
  await a.wait(s => !s.call.lost && s.cloud.busy, 15000);
  await b.wait(s => !s.call.lost && s.cloud.busy, 15000);
  await ears(a);
  await ears(b);
  const t0 = Date.now();
  await say(a, 'zh');
  await b.wait(s => s.call.lines.some(l => l.out), 90000);
  await sleep(5000);
  ok(
    'the other side hears the translation (cold card included)',
    (await heard(b)) > 1,
    `${((Date.now() - t0) / 1000).toFixed(1)} s from the first word; ${(await heard(b)).toFixed(1)} s of voice: ${await outs(b)}`,
  );
  await say(b, 'en');
  await a.wait(s => s.call.lines.some(l => l.out), 30000);
  await sleep(5000);
  ok('and back', (await heard(a)) > 1, `${(await heard(a)).toFixed(1)} s: ${await outs(a)}`);
  await a.shot('own-cloud-call');
  // ---- warm: what a listener waits for
  await b.page.evaluate(
    `(()=>{const m=window.__jt.mixer,p=m.play.bind(m);m.play=(i,k,x)=>{if(x)(window.__first??=Date.now());p(i,k,x)}})()`,
  );
  const waits = [],
    before = purse.report();
  for (const x of zh.slice(1, COUNT + 1)) {
    await b.page.evaluate('window.__first=undefined');
    const end = await a.page.evaluate(
      `new Promise(ok=>{const m=window.__jt.mixer,f=Float32Array.from(${J(x)},v=>v/32768),c=m.ctx.createBuffer(1,f.length,24000);c.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=c;s.connect(m.mic.gain);s.onended=()=>ok(at+c.duration*1000);const at=Date.now();s.start()})`,
    );
    const first = await b.wait(() => window.__first, 12000).catch(() => undefined);
    if (first) waits.push(first - end);
    await sleep(2500);
  }
  const s = waits.slice().sort((p, q) => p - q),
    after = purse.report();
  ok('read sentences are translated', waits.length >= COUNT * 0.8, `${waits.length}/${COUNT}`);
  console.log(`  end of speech -> translated voice: median ${s[s.length >> 1]} ms, slowest ${s.at(-1)} ms`);
  console.log(
    `  charged to the two people: $${(after.today - before.today).toFixed(4)} (card seconds worked); pool left ${(purse.poolLeft() * 100).toFixed(2)} %`,
  );
  console.log('  lines:', (await outs(b)).slice(-300));
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
  for (const c of [a, b].filter(Boolean)) await c.shot('own-fail-' + c.name).catch(() => {});
} finally {
  await a?.close();
  await b?.close();
  await srv.close?.();
  relay.close?.();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
