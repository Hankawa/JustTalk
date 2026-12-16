// Three simulated friends (Japanese, Korean, English) join your room and chat. They have no AI of their own: your computer interprets them.
//   node scripts/demo.mjs "justtalk://join/…"
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  link = process.argv[2] ?? '',
  m = link.match(/([a-hj-km-np-z2-9]{20})/);
if (!m) {
  console.log('用法：node scripts/demo.mjs "<在房间里点“复制邀请链接”得到的内容>"');
  process.exit(1);
}
if (!fs.existsSync(path.join(ROOT, 'dist/main.cjs'))) {
  console.log('请先运行 npm run build');
  process.exit(1);
}
const local = process.argv.find(a => a.startsWith('--relay='))?.slice(8);
const cast = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/friends.json'), 'utf8')),
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jt-demo-')),
  none = path.join(tmp, 'none');
fs.mkdirSync(none);
const bots = [];
let ended = false;
const quit = async () => {
  if (ended) return;
  ended = true;
  await Promise.all(bots.map(b => b.app.close().catch(() => {})));
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', quit);
console.log('三位模拟朋友正在进入房间…');
await Promise.all(
  cast.map(async c => {
    const d = path.join(tmp, c.id);
    fs.mkdirSync(d);
    fs.writeFileSync(
      path.join(d, 'justtalk.json'),
      JSON.stringify({
        onboarded: true,
        name: c.name,
        hue: c.hue,
        hears: [c.lang],
        voice: c.voice,
        settings: { ui: c.lang, ...(local ? { publicRelays: false, relays: [local] } : {}) },
      }),
    );
    const app = await _electron.launch({
      args: [
        ROOT,
        `--data-dir=${d}`,
        `--models=${none}`,
        '--e2e=1',
        '--mute-audio',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${path.join(ROOT, 'demo', 'silence.wav')}`,
      ],
      cwd: ROOT,
    });
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide());
    while (!(await page.evaluate('!!window.__jt?.state.booted'))) await sleep(100);
    bots.push({ c, app, page });
    await page.evaluate(`window.__jt.join('${m[1]}','demo','room')`);
  }),
);
for (const b of bots)
  for (let i = 0; !(await b.page.evaluate('window.__jt.state.call?.people.some(p=>p.ready)')); i++) {
    if (i > 300) {
      console.log('没能连上房间。请确认你还在房间里。');
      await quit();
    }
    await sleep(200);
  }
await sleep(2500);
console.log('开始聊天。按 Ctrl+C 结束。');
for (let i = 0; i < 4; i++)
  for (const c of cast) {
    const b = bots.find(x => x.c === c),
      clip = c.clips[i];
    console.log(`${c.name}：${clip.text}`);
    const ms = await b.page.evaluate(
      `(async()=>{const m=window.__jt.mixer,u=Uint8Array.from(atob('${fs.readFileSync(path.join(ROOT, 'demo', clip.file)).toString('base64')}'),c=>c.charCodeAt(0)),a=await m.ctx.decodeAudioData(u.buffer),s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.start();return a.duration*1000})()`,
    );
    await sleep(ms + 3200);
  }
console.log('演示结束。模拟朋友会再停留一分钟，你可以说话试试。');
await sleep(60000);
await quit();
