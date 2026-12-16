// Full-product test: four separate JustTalk processes, four languages, real human recordings, real WebRTC, real models.
//   node test/e2e/run.mjs [--public]      --public: rendezvous through the default public relays instead of a local one
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, LAB, ROOT, sleep } from './lib.mjs';
import { startRelay } from '../../relay/server.mjs';
import { startShared } from './shared-engine.mjs';
const PUBLIC = process.argv.includes('--public'),
  SOLO = process.argv.includes('--own-engines');
const exe = process.argv.find(a => a.startsWith('--exe='))?.slice(6);
const SET = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
const results = [];
let failed = 0;
const ok = (name, pass, info = '') => {
  results.push({ name, pass: !!pass, info });
  if (!pass) failed++;
  console.log(pass ? '  PASS' : '  FAIL', name, info);
};
const fleurs = l =>
  fs
    .readFileSync(path.join(LAB, 'data/fleurs', SET[l] + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .map(x => {
      const [id, file, raw, , , n, g] = x.split('\t');
      return { id: +id, file: path.join(LAB, 'data/fleurs', SET[l], 'dev', file), raw, dur: +n / 16000, g: g?.trim() };
    });
const pcm = f => {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '24000', '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  });
  const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  let s = 0,
    n = 0;
  for (const v of x)
    if (Math.abs(v) > 0.0015) {
      s += v * v;
      n++;
    }
  const g = Math.min(60, 0.09 / Math.sqrt(s / Math.max(1, n)));
  let a = 0,
    z = x.length;
  while (a < z && Math.abs(x[a] * g) < 0.02) a++;
  while (z > a && Math.abs(x[z - 1] * g) < 0.02) z--;
  return x.slice(a, z).map(v => Math.max(-0.97, Math.min(0.97, v * g)));
};
const b64 = x => Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString('base64');
const script = { zh: /[一-鿿]/, ja: /[぀-ヿ]/, ko: /[가-힯]/, en: /^[^぀-鿿가-힯]*[a-z]/i };
const silent = path.join(LAB, 'silence.wav');
if (!fs.existsSync(silent))
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', '10', silent]);
const relay = PUBLIC ? undefined : await startRelay({ port: 0, host: '127.0.0.1' });
const shared = SOLO ? undefined : await startShared();
const settings = {
  publicRelays: PUBLIC,
  relays: PUBLIC ? [] : [`ws://127.0.0.1:${relay.port}`],
  ui: 'en',
  theme: 'light',
};
const who = [
  ['A', 'zh', '小林', 12, 'FEMALE'],
  ['B', 'ja', 'はると', 84, 'MALE'],
  ['C', 'ko', '지우', 228, 'FEMALE'],
  ['D', 'en', 'Maya', 300, 'MALE'],
];
const start = ([k, l, name, hue]) =>
  launch('room-' + k, {
    wav: silent.replace('%', ''),
    exe,
    size: [1080, 720],
    args: ['--mute-audio'],
    env: shared ? { JT_ATTACH: shared.file } : {},
    db: { onboarded: true, name, hue, hears: [l], settings: { ...settings, ui: l } },
  });
// In-page instruments: speak on cue into the microphone path, and note exactly when translated sound becomes audible.
const arm = c =>
  c.page.evaluate(
    `(()=>{const j=window.__jt,m=j.mixer;window.__log=[];window.__rec=[];const play=m.play.bind(m);const seen=new Set();m.play=(id,clip,p)=>{const k=id+'|'+clip;if(p&&!seen.has(k)){const v=m.voice(id);const n0=v.nodes.size;play(id,clip,p);if(v.nodes.size>n0||v.next>m.ctx.currentTime){seen.add(k);window.__log.push({id,clip,at:Date.now()+Math.max(0,(v.next-m.ctx.currentTime)*1000-200)})}}else play(id,clip,p)};window.__speak=(b,rate)=>{const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0)),f=new Float32Array(u.buffer);const a=m.ctx.createBuffer(1,f.length,24000);a.copyToChannel(f,0);const s=m.ctx.createBufferSource();s.buffer=a;s.connect(m.mic.gain);s.start();return Date.now()};})()`,
  );
const speak = (c, x) => c.page.evaluate(`window.__speak(${JSON.stringify(b64(x))})`);
const pkOf = {};
const med = x => [...x].sort((a, b) => a - b)[x.length >> 1];
let cs = [];
try {
  console.log('launching 4 clients…');
  cs = await Promise.all(who.map(start));
  for (const [i, c] of cs.entries()) {
    pkOf[who[i][0]] = await c.state(s => s.me.pk);
    c.k = who[i][0];
    c.lang = who[i][1];
    c.voice = fleurs(c.lang).filter(u => u.g === who[i][4] && u.dur > 8 && u.dur < 18);
  }
  await Promise.all(
    cs.map(c =>
      c.wait(
        s => s.engine?.hear === 'ready' && s.engine.translate === 'ready' && s.engine.speak === 'ready' && !s.busy,
        180000,
      ),
    ),
  );
  ok('engines ready on every client', true, await cs[0].state(s => s.engine.device));
  for (const c of cs) {
    const r = await c.page.evaluate(
      `(async()=>{const u=Uint8Array.from(atob(${JSON.stringify(b64(pcm(c.voice[1].file)))}),x=>x.charCodeAt(0));try{const r=await window.__jt.enrol(new Float32Array(u.buffer));return [r.lang]}catch(e){return String(e)}})()`,
    );
    ok(`${c.k} (${c.lang}) enrols a voice`, Array.isArray(r) && r[0] === c.lang, String(r));
  }
  await cs[0].page.evaluate(`window.__jt.newRoom('四语房间')`);
  const secret = await cs[0].wait(s => s.call?.secret);
  await Promise.all(
    cs.slice(1).map(c => c.page.evaluate(`window.__jt.join(${JSON.stringify(secret)},'四语房间','room')`)),
  );
  const t0 = Date.now();
  await Promise.all(
    cs.map(c =>
      c.wait(
        s => s.call?.people.length === 3 && s.call.people.every(p => p.ready && p.stats?.state === 'direct'),
        45000,
      ),
    ),
  );
  ok(
    '4 clients form a direct full mesh',
    true,
    `${((Date.now() - t0) / 1000).toFixed(1)} s via ${PUBLIC ? 'public relays' : 'local relay'}`,
  );
  await sleep(1200);
  for (const c of cs) await arm(c);
  await Promise.all(cs.map(c => c.wait(s => s.call.people.every(p => p.voice), 20000)));
  ok('voice profiles shared with consent', true);

  // One at a time: every other participant must read and hear it in their own language.
  const lat = [],
    first = [];
  const turn = async (c, x, lang, label) => {
    for (const o of cs) await o.page.evaluate('window.__log.length=0');
    const before = await cs[0].state(s => s.call.lines.length);
    const at = await speak(c, x),
      end = at + x.length / 24;
    const others = cs.filter(o => o !== c);
    await sleep(x.length / 24 + 900);
    for (const o of others)
      await o.wait(
        `s => { const l = s.call.lines.filter(l => l.who === '${pkOf[c.k]}' && l.at >= ${at} && !l.live); return l.length && l.every(l => !l.state || l.state === 'done' || l.state === 'failed' || l.state === 'skipped'); }`,
        40000,
      );
    await sleep(300);
    for (const o of others) {
      const r = await o.page.evaluate(
        `({lines:window.__jt.state.call.lines.filter(l=>l.who==='${pkOf[c.k]}'&&l.at>=${at}&&!l.live).map(l=>({t:l.text,o:l.out,l:l.lang,s:l.state})),log:window.__log.filter(x=>x.id==='${pkOf[c.k]}')})`,
      );
      const need = lang !== o.lang;
      const good =
        r.lines.length &&
        r.lines.every(l => (need ? l.s === 'done' && script[o.lang].test(l.o) : !l.o && l.l === lang));
      const last = r.log.at(-1);
      if (need && r.log.length) {
        first.push(r.log[0].at - at);
        lat.push(last.at - end);
      }
      ok(
        `${label} -> ${o.k} (${o.lang}) ${need ? 'translated and spoken' : 'kept original'}`,
        good && (need ? r.log.length === r.lines.length : r.log.length === 0),
        need
          ? `last piece ${Math.round(last?.at - end)} ms after end: ${r.lines
              .map(l => l.o)
              .join(' / ')
              .slice(0, 90)}`
          : r.lines
              .map(l => l.t)
              .join(' ')
              .slice(0, 60),
      );
    }
    return before;
  };
  for (const c of cs) await turn(c, pcm(c.voice[2].file), c.lang, `${c.k} speaks ${c.lang}`);
  await cs[0].shot('room-A');
  await cs[3].shot('room-D');
  // Everyday short lines: the delay people actually feel. Each client says them in its own (cloned) voice.
  const SHORT = {
    zh: ['你们吃饭了吗？', '这个周末想去爬山，有人一起吗？'],
    ja: ['ねえ、昨日の試合見た？', '今度みんなで遊びに行こうよ。'],
    ko: ['오늘 진짜 너무 피곤하다.', '우리 저녁에 게임 한 판 할래?'],
    en: ['Wait, what time is it over there?', 'That sounds like a great idea, count me in.'],
  };
  const chatLat = [];
  for (const c of cs)
    for (const tx of SHORT[c.lang]) {
      const raw = await c.page.evaluate(
        `(async()=>{const j=window.__jt,p=[];await j.ai.speak({id:'s'+Date.now(),text:${JSON.stringify(tx)},lang:'${c.lang}',voice:j.voice},x=>p.push(...x));return p})()`,
      );
      const x = Float32Array.from(raw, v => v / 32768);
      let z = x.length,
        a = 0;
      while (z > 0 && Math.abs(x[z - 1]) < 0.012) z--;
      while (a < z && Math.abs(x[a]) < 0.012) a++;
      const n0 = lat.length;
      await turn(c, x.slice(a, z), c.lang, `${c.k} chats`);
      chatLat.push(...lat.splice(n0));
      first.length = Math.min(first.length, n0);
      await sleep(600);
    }
  {
    const s = [...chatLat].sort((a, b) => a - b);
    ok(
      'short chat lines are heard quickly',
      s[s.length >> 1] < 1200,
      `n=${s.length} p50 ${Math.round(s[s.length >> 1])} ms, p95 ${Math.round(s[Math.floor(s.length * 0.95)])} ms after the speaker stops`,
    );
    results.chat = s;
  }
  // Mid-call language switch: D (English) says something in Chinese; A must get the original sound, B and C translations.
  await turn(
    cs[3],
    pcm(fleurs('zh').filter(u => u.g === 'MALE' && u.dur > 5 && u.dur < 12)[3]?.file ?? cs[0].voice[3].file),
    'zh',
    'D switches to zh',
  );

  ok(
    'no ghost captions are left behind',
    (await Promise.all(cs.map(c => c.state(s => s.call.lines.filter(l => l.live).length)))).every(n => n === 0),
  );
  // Two people at once.
  {
    for (const o of cs) await o.page.evaluate('window.__log.length=0');
    const xa = pcm(cs[0].voice[3].file),
      xb = pcm(cs[1].voice[3].file);
    const [ta] = await Promise.all([speak(cs[0], xa), speak(cs[1], xb)]);
    await sleep(Math.max(xa.length, xb.length) / 24 + 1500);
    await cs[3].wait(
      `s => ['${pkOf.A}','${pkOf.B}'].every(w => { const l = s.call.lines.filter(l => l.who === w && l.at >= ${ta} && !l.live); return l.length && l.every(l => ['done','failed','skipped'].includes(l.state)); })`,
      45000,
    );
    const r = await cs[3].page.evaluate(
      `({a:window.__jt.state.call.lines.filter(l=>l.who==='${pkOf.A}'&&l.at>=${ta}).map(l=>l.out),b:window.__jt.state.call.lines.filter(l=>l.who==='${pkOf.B}'&&l.at>=${ta}).map(l=>l.out),log:window.__log})`,
    );
    ok(
      'two people talking at once stay separate',
      r.a.every(x => script.en.test(x)) && r.b.every(x => script.en.test(x)),
      `A: ${r.a.join(' ').slice(0, 60)} | B: ${r.b.join(' ').slice(0, 60)}`,
    );
    const fa = r.log.find(x => x.id === pkOf.A),
      fb = r.log.find(x => x.id === pkOf.B);
    ok(
      'neither voice waits for the other',
      fa && fb && Math.abs(fa.at - fb.at) < 6000,
      `first sound A ${fa?.at - ta} ms, B ${fb?.at - ta} ms`,
    );
  }
  {
    await cs[1].page.evaluate(`window.__jt.sendChat('今日はありがとう！また明日ね。')`);
    await cs[0].wait(s => s.call.chat.some(m => m.out), 15000);
    ok('text chat is translated', true, await cs[0].state(s => s.call.chat.find(m => m.out).out));
  }
  {
    await cs[2].page.evaluate('window.__jt.setMuted(true)');
    await cs[0].wait(`s => s.call.people.find(p => p.id === '${pkOf.C}').muted`, 5000);
    const n = await cs[0].state(s => s.call.lines.length);
    await speak(cs[2], pcm(cs[2].voice[2].file).slice(0, 24000 * 4));
    await sleep(5500);
    ok('mute really stops audio and captions', (await cs[0].state(s => s.call.lines.length)) === n);
    await cs[2].page.evaluate('window.__jt.setMuted(false)');
  }

  // Membership: clean leave, crash, return, and recovery when all links are torn down.
  await cs[1].page.evaluate('window.__jt.hangup()');
  await cs[0].wait(s => s.call.people.length === 2, 5000);
  ok('leaving is noticed immediately', true);
  await cs[1].page.evaluate(`window.__jt.join(${JSON.stringify(secret)},'四语房间','room')`);
  await cs[0].wait(
    s => s.call.people.length === 3 && s.call.people.every(p => p.ready && p.stats?.state === 'direct'),
    30000,
  );
  ok('rejoining works', true);
  {
    const t = Date.now();
    await cs[0].page.evaluate('window.__jt.mesh._breakLinks()');
    await sleep(1500);
    await cs[0].wait(s => s.call.people.every(p => p.stats?.state === 'direct'), 30000);
    ok('connections recover after renegotiation', true, `${Date.now() - t} ms`);
  }
  {
    const pid = await cs[2].app.evaluate(
      ({ app }) =>
        app
          .getAppMetrics()
          .find(m => (m.type === 'Utility' && m.name?.includes('JustTalk')) || m.serviceName?.includes('node'))?.pid,
    );
    process.kill(pid);
    await sleep(500);
    await cs[2].wait(s => s.engine?.speak === 'ready' && s.engine.hear === 'ready' && !s.busy, 90000);
    ok('engine crash does not end the call', (await cs[2].state(s => s.call.people.length)) === 3);
    await cs[2].wait(s => s.call.people.every(p => p.stats?.state === 'direct'), 10000);
    await turn(cs[0], pcm(cs[0].voice[2].file), 'zh', 'after engine restart, A');
  }
  {
    const st = await Promise.all(cs.map(c => c.state(s => s.call.people.map(p => p.stats))));
    const f = st.flat();
    ok(
      'bandwidth',
      true,
      `per link up ${med(f.map(s => s.upKbps))} kbit/s, down ${med(f.map(s => s.downKbps))} kbit/s, rtt ${med(f.map(s => s.rttMs))} ms`,
    );
  }
  const hard = cs[3].app.process();
  execFileSync('taskkill', ['/PID', String(hard.pid), '/T', '/F'], { stdio: 'ignore' });
  const tk = Date.now();
  await cs[0].wait(s => s.call.people.length === 2 || s.call.people.some(p => p.stats.state === 'reconnecting'), 30000);
  ok('a crashed participant is shown as disconnected', true, `${Date.now() - tk} ms`);
  const p = q => [...lat].sort((a, b) => a - b)[Math.min(lat.length - 1, Math.floor(lat.length * q))];
  console.log(
    `\nLATENCY n=${lat.length}: last piece audible after speech end p50 ${Math.round(p(0.5))} ms p95 ${Math.round(p(0.95))} ms | first sound after speech start p50 ${Math.round(med(first))} ms`,
  );
  const errs = cs.slice(0, 3).flatMap(c => c.errors);
  ok('no page errors', errs.length === 0, errs.slice(0, 2).join(' | ').slice(0, 200));
  fs.writeFileSync(
    path.join(LAB, 'out', `e2e${PUBLIC ? '-public' : ''}.json`),
    JSON.stringify({ results, lat, first, chat: results.chat }, null, 1),
  );
} catch (e) {
  failed++;
  console.log('ABORT', e.message.slice(0, 500));
  for (const c of cs)
    try {
      await c.shot('fail-' + c.k);
      console.log(
        c.k,
        c.errors.slice(0, 3),
        JSON.stringify(
          await c.state(s => ({
            e: s.engine && [s.engine.hear, s.engine.translate, s.engine.speak, s.engine.errors],
            people: s.call?.people.map(p => [p.name, p.stats?.state, p.ready]),
            lines: s.call?.lines.slice(-4),
          })),
        ).slice(0, 900),
      );
    } catch {
      /* gone */
    }
}
await Promise.all(cs.map(c => c.close()));
await shared?.stop();
await relay?.close();
console.log(`\n${results.filter(r => r.pass).length} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
