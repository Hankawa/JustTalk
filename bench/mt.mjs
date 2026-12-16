// Translation: chrF on FLEURS parallel text, conversational samples, latency per backend.
import { llamaServer, fleurs, quant, mean, M, LAB, gpuMem, rssMB } from './lib.mjs';
import { request } from './http.mjs';
import fs from 'node:fs';
import path from 'node:path';
const SETS = { zh: 'cmn_hans_cn', ja: 'ja_jp', ko: 'ko_kr', en: 'en_us' };
const ZH = { zh: '中文', ja: '日语', ko: '韩语', en: '英语' };
export const prompt = (text, tl, ctx) =>
  ctx
    ? `【背景信息】\n${ctx}\n\n请结合背景信息将以下文本翻译为${ZH[tl]}，注意只需要输出翻译后的结果，不要额外解释。\n\n【待翻译文本】\n${text}`
    : `将以下文本翻译为${ZH[tl]}，注意只需要输出翻译后的结果，不要额外解释：\n\n${text}`;
export async function mt(srv, text, tl, ctx) {
  const t0 = performance.now();
  const r = await request(srv.base + '/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify({
      messages: [{ role: 'user', content: prompt(text, tl, ctx) }],
      stream: true,
      temperature: 0,
      top_k: 1,
      repeat_penalty: 1.05,
      max_tokens: 256,
      cache_prompt: true,
    }),
  });
  if (!r.ok) throw new Error(await r.text());
  let b = '',
    out = '',
    tf = 0;
  for await (const c of r.body) {
    b += c.toString('utf8');
    let i;
    while ((i = b.indexOf('\n')) >= 0) {
      const l = b.slice(0, i).trim();
      b = b.slice(i + 1);
      if (!l.startsWith('data: {')) continue;
      const d = JSON.parse(l.slice(6)).choices?.[0]?.delta?.content;
      if (d) {
        tf ||= performance.now() - t0;
        out += d;
      }
    }
  }
  return { out: out.trim(), tf, total: performance.now() - t0 };
}
function chrf(h, r) {
  const n = s => s.normalize('NFKC').replace(/\s+/g, '');
  h = n(h);
  r = n(r);
  let P = 0,
    R = 0,
    c = 0;
  for (let k = 1; k <= 6; k++) {
    const g = s => {
      const m = new Map();
      for (let i = 0; i + k <= s.length; i++) m.set(s.slice(i, i + k), (m.get(s.slice(i, i + k)) || 0) + 1);
      return m;
    };
    const a = g(h),
      b = g(r);
    let o = 0;
    for (const [x, v] of a) o += Math.min(v, b.get(x) || 0);
    const ha = Math.max(1, h.length - k + 1),
      rb = Math.max(1, r.length - k + 1);
    P += o / ha;
    R += o / rb;
    c++;
  }
  P /= c;
  R /= c;
  return P + R ? (100 * 5 * P * R) / (4 * P + R) : 0;
}
const CHAT = [
  ['zh', '哈哈，你这人真逗，我服了。'],
  ['zh', '那个，我其实……有点不太想去。'],
  ['zh', '他昨天又放我鸽子了，气死我了！'],
  ['zh', '没事没事，慢慢来，别着急。'],
  ['ja', 'えーと、それはちょっと難しいかもしれませんね。'],
  ['ja', 'マジで？やばすぎでしょ、それ。'],
  ['ja', 'お疲れ様です。先ほどの件ですが、少しお時間よろしいでしょうか。'],
  ['ko', '야, 너 진짜 대박이다. 어떻게 그걸 했어?'],
  ['ko', '저기, 혹시 시간 괜찮으시면 잠깐 얘기 좀 할 수 있을까요?'],
  ['ko', '아 배고파 죽겠어, 치킨 시켜 먹을래?'],
  ['en', "Dude, you're killing me, that was hilarious."],
  ['en', "I mean, it's not like I don't want to go, I'm just kinda tired."],
];
if (process.argv[1].endsWith('mt.mjs')) {
  const backend = process.argv[2] || 'vulkan',
    N = +(process.argv[3] || 20),
    files = (process.argv[4] || 'Hy-MT3-1.8B-Q4_K_M,Hy-MT2-1.8B-Q4_K_M').split(',');
  const byId = {};
  for (const l in SETS) for (const u of fleurs(SETS[l], 400)) (byId[u.id] ??= {})[l] = u.raw;
  const par = Object.values(byId)
    .filter(x => Object.keys(x).length === 4)
    .slice(0, N);
  for (const f of files) {
    const g0 = gpuMem();
    const srv = await llamaServer({ backend, model: M(`mt/${f}.gguf`) });
    await mt(srv, '你好', 'en');
    const row = { f, backend };
    const tf = [],
      tot = [];
    for (const s in SETS)
      for (const t in SETS)
        if (s !== t) {
          const sc = [];
          for (const p of par) {
            const r = await mt(srv, p[s], t);
            sc.push(chrf(r.out, p[t]));
            tf.push(r.tf);
            tot.push(r.total);
          }
          row[s + t] = +mean(sc).toFixed(0);
        }
    console.log(
      JSON.stringify({
        ...row,
        avg: +mean(Object.values(row).filter(x => typeof x === 'number')).toFixed(1),
        ttft50: quant(tf, 0.5) | 0,
        total50: quant(tot, 0.5) | 0,
        total95: quant(tot, 0.95) | 0,
      }),
    );
    const ct = [];
    for (const [s, x] of CHAT) {
      const o = [];
      for (const t in SETS)
        if (t !== s) {
          const r = await mt(srv, x, t);
          ct.push(r.total);
          o.push(`${t}: ${r.out}`);
        }
      if (backend === 'vulkan') console.log('  ', x, '\n      ', o.join(' | '));
    }
    console.log('   chat total p50', quant(ct, 0.5) | 0, 'p95', quant(ct, 0.95) | 0, 'ms');
    if (backend === 'vulkan')
      for (const [c, x, t] of [
        ['A：你妹妹什么时候回国？\nB：下周三。', '她会带她男朋友一起回来吗？', 'ja'],
        ['A：どの店がいい？\nB：駅前のラーメン屋はどう？', 'あそこ、めっちゃ混んでるよ。', 'zh'],
        ['A: Did you fix the server?\nB: Not yet.', 'It went down again last night.', 'ko'],
      ])
        console.log('   ctx:', (await mt(srv, x, t)).out, ' ==> ', (await mt(srv, x, t, c)).out);
    console.log('   gpu+', gpuMem() - g0, 'rss', rssMB(srv.proc.pid));
    await srv.stop();
  }
  process.exit();
}
