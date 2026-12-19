// A language added in 0.6.0, in a real call between the two clients: somebody in a browser who speaks Dutch (or another new language) and
// somebody at the desktop program who speaks Chinese. The desktop does the work for both, as it would for a friend without a graphics card.
//   node test/e2e/newlang.mjs [lang=nl] [--exe=<JustChat.exe>]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, LAB, sleep } from './lib.mjs';
import { browse, ears, heard, joined, say, serve, start } from './browser.mjs';
import { startRelay } from '../../relay/server.mjs';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3),
  lang = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'nl',
  SET = {
    nl: 'nl_nl',
    tr: 'tr_tr',
    hi: 'hi_in',
    ms: 'ms_my',
    ar: 'ar_eg',
    pl: 'pl_pl',
    sv: 'sv_se',
    yue: 'yue_hant_hk',
  },
  J = JSON.stringify;
let pass = 0,
  fail = 0;
const ok = (n, c, i = '') => {
  c ? pass++ : fail++;
  console.log(c ? '  PASS' : '  FAIL', n, i);
};
/** a real person's sentence from FLEURS, as the fake microphone plays it: 24 kHz, 16 bit */
const clip = l => {
  const dir = path.join(LAB, 'data/fleurs', SET[l]),
    row = fs
      .readFileSync(dir + '.tsv', 'utf8')
      .trim()
      .split('\n')
      .map(x => x.split('\t'))
      .find(r => fs.existsSync(path.join(dir, 'dev', r[1])) && +r[5] / 16000 > 4 && +r[5] / 16000 < 9),
    b = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      path.join(dir, 'dev', row[1]),
      '-ac',
      '1',
      '-ar',
      '24000',
      '-f',
      's16le',
      '-',
    ]);
  return { pcm: [...new Int16Array(b.buffer, b.byteOffset, b.length >> 1)], text: row[2] };
};
const relay = await startRelay({ port: 0, host: '127.0.0.1' }),
  url = `ws://127.0.0.1:${relay.port}`,
  srv = await serve({ relays: [url] }),
  silent = path.join(LAB, 'silence.wav'),
  set = { publicRelays: false, relays: [url], sounds: false, learnTold: true };
let d, w;
try {
  [d, w] = await Promise.all([
    launch('nl-desk', {
      exe: arg('exe'),
      wav: silent,
      args: ['--mute-audio'],
      db: { onboarded: true, name: '小林', hears: ['zh'], settings: { ...set, ui: 'zh' } },
    }),
    browse('nl-web', srv.url, { wav: silent, locale: 'nl-NL' }),
  ]);
  await start(w, 'Sanne');
  ok('a browser in that language offers it at once', (await w.state(s => s.me.hears[0])) === 'nl' || lang !== 'nl');
  await w.page.evaluate(l => window.__jt.setProfile({ hears: [l] }), lang);
  const wpk = await w.state(s => s.me.pk),
    dpk = await d.state(s => s.me.pk);
  await w.page.evaluate(`window.__jt.addFriend('${await d.state(s => s.me.code)}')`);
  await d.wait(`s=>s.friends.some(f=>f.pk==='${wpk}')`, 20000);
  await d.page.evaluate(`window.__jt.accept('${wpk}')`);
  await w.wait(`s=>s.friends.find(f=>f.pk==='${dpk}')?.state==='friend'`, 20000);
  await d.wait(s => s.engine?.speak === 'ready' && !s.busy, 240000);
  const mine = clip(lang),
    zh = await d.page.evaluate(
      `(async()=>{const p=[];await window.__jt.ai.speak({id:'c',text:'你好，听得到吗？我们周末一起去爬山吧。',lang:'zh'},c=>p.push(...c));return p})()`,
    );
  await w.page.evaluate(`window.__clip=${J({ [lang]: mine.pcm, zh })}`);
  await d.page.evaluate(`window.__clip=${J({ [lang]: mine.pcm, zh })}`);
  await ears(d);
  await ears(w);
  await d.page.evaluate(`window.__jt.callFriend('${wpk}')`);
  await w.wait(s => s.incoming, 30000);
  await w.page.evaluate('window.__jt.answer(true)');
  await Promise.all([joined(d, 1), joined(w, 1)]);
  await sleep(1500);
  // the browser speaks the new language
  await say(w, lang);
  const line = await d.wait(`s=>s.call.lines.find(l=>l.lang==='${lang}'&&l.out)`, 40000).catch(() => undefined);
  ok(`what is said in ${lang} reaches the desktop in Chinese`, !!line, line ? `${line.text} → ${line.out}` : '');
  // the desktop speaks Chinese: the browser gets it in its language, with a voice the desktop makes
  await sleep(3000);
  await w.page.evaluate('window.__n={}');
  await say(d, 'zh');
  const back = await w.wait(`s=>s.call.lines.find(l=>l.lang==='zh'&&l.out)`, 40000).catch(() => undefined);
  ok(`Chinese reaches the browser in ${lang}`, !!back, back ? `${back.text} → ${back.out}` : '');
  await sleep(6000);
  const sec = await heard(w);
  ok('and is heard as a voice', sec > 1, `${sec.toFixed(1)} s`);
  await w.shot('newlang-web-' + lang);
  await d.shot('newlang-desk-' + lang);
} catch (e) {
  fail++;
  console.log('  FAIL', e.message);
} finally {
  for (const x of [d, w]) await x?.close().catch(() => {});
  await srv.close();
  relay.close?.();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
