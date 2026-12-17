// A real call between Chinese and Mexican Spanish (0.4.2, research 15) came apart in three ways: sentences cut at a pause and translated in halves, slang, and
// lines whose meaning was only clear from what came before. The recognised text and what the app showed are in .lab/realtalk (a private conversation,
// not in the repository); there is no recording. This replays the text through the translator:
//   1. could the pause have been recognised as "not finished"?
//   2. what does each way of translating the halves give?
//   3. does it help to know where the speaker is from?
//   node --experimental-strip-types test/engine/realtalk.ts [cpu|auto]
// Groups and accepted answers were set by the developer from the conversation, so this shows directions, not rates of real life.
import fs from 'node:fs';
import path from 'node:path';
import { LAB, makeEngine } from './harness.ts';
import { buildPrompt, cleanOutput } from '../../src/engine/mt.ts';
import { hanging } from '../../src/engine/segmenter.ts';

const data = JSON.parse(fs.readFileSync(path.join(LAB, 'realtalk/es-mx-1.json'), 'utf8')) as {
  pieces: [string, string][];
};
const P = data.pieces.map(p => p[0]),
  SHOWN = data.pieces.map(p => p[1]);
/** pieces that were one sentence, and what its translation must contain */
const GROUPS: { at: number[]; ok: RegExp[]; not?: RegExp }[] = [
  { at: [3, 4, 5], ok: [/三.{0,3}四|三四/, /上线|连线|连上|上来|进来|在线|登/], not: /连上我/ },
  { at: [16, 17], ok: [/是他/, /朋友/] },
  { at: [20, 21], ok: [/声音|嗓音/, /中文|汉语|中国/] },
  {
    at: [24, 25],
    ok: [/不.{0,4}(是|太|怎么|那么|算|像).{0,10}翻译|翻译.{0,8}(不多|没那么|不太)|没那么.{0,6}翻译|不.{0,3}做翻译/],
  },
  { at: [32, 33], ok: [/(另一个|别的|其他)(页面|标签|网页|窗口|分页)/, /开/] },
  { at: [36, 37], ok: [/时间|时候|几点|在线/] },
  { at: [56, 57], ok: [/Steam|steam/] },
  { at: [60, 61, 62], ok: [/吃/, /今天/] },
  { at: [64, 65], ok: [/这几天|最近|这些天/] },
  { at: [77, 78], ok: [/练.{0,6}(语言|外语|中文|西班牙语|口语)|(语言|外语|中文).{0,4}练/] },
  { at: [80, 81], ok: [/明年|来年|今年/, /日本/, /喝/] },
  { at: [88, 89], ok: [/人工智能/] },
];
/** real lines with regional words: [index, must, must not] */
const SLANG: [number, RegExp, RegExp?][] = [
  [71, /高兴|幸会|荣幸|认识|你好|问好|问候/, /赞/],
  [81, /喝/],
  [79, /醉|喝多|喝高|喝嗨/],
  [22, /棒|酷|好|不错|赞|牛/],
  [29, /太好|棒|完美|好极|绝了/],
  [50, /正常|没事|没关系|很正常/, /不对/],
  [93, /坏|不(太)?行|毛病|问题|不好使|故障|不灵|傻|笨/],
  [86, /看|瞧/, /Mira/],
  [58, /不在|没有|不是这|找不到/],
  [15, /兄弟|哥们|老兄|伙计|老铁/],
  [23, /玩意|东西|这个|那个/, /屁/],
];
/** Common Mexican expressions, written by the developer: [sentence, must, must not] */
const MX: [string, RegExp, RegExp?][] = [
  ['¿Qué onda, güey? ¿Cómo te fue?', /怎么样|咋样|最近|嘿|哥们|兄弟|老兄|伙计/, /波|浪/],
  ['No manches, ¿en serio ganaste?', /不会吧|开什么玩笑|真的假的|天哪|不是吧|我去|我的天|别闹/],
  ['Esa película está bien padre.', /好看|很棒|不错|很酷|精彩|超棒|太棒/, /父|爸/],
  ['Me late tu idea, vamos a hacerlo.', /喜欢|不错|好主意|赞成|觉得.{0,4}好|挺好/, /跳/],
  ['Qué hueva ir a trabajar hoy.', /懒|不想|没劲|烦|累|无聊/, /蛋/],
  ['¿Neta? No te creo.', /真的|当真|认真/],
  ['Ahorita vengo, voy por unas chelas.', /啤酒/],
  ['Aguas, viene el profe.', /小心|注意|当心/, /水/],
  ['Necesito chamba, ya no tengo lana.', /钱/, /羊毛/],
  ['Ando bien crudo, ayer tomamos mucho.', /宿醉|难受|头疼|没醒|不舒服/],
  ['Ese vato me cae bien.', /人不错|喜欢|挺好|印象不错|合得来|不错/, /掉|摔/],
  ['Ni modo, ya se acabó.', /没办法|算了|只好|只能|好吧/],
  ['Está cañón ese examen.', /难|不容易|费劲/, /炮|峡谷/],
  ['Qué oso, me caí enfrente de todos.', /丢脸|尴尬|丢人|糗/, /熊/],
  ['¿Qué pedo, carnal?', /怎么了|怎么样|咋了|咋样|兄弟|哥们|啥情况/, /屁/],
  ['No hay pedo, yo te ayudo.', /没问题|没事|没关系|放心/, /屁/],
  ['Me vale, haz lo que quieras.', /不在乎|无所谓|随便|不管|管不着/],
  ['Está bien chido tu avatar.', /酷|好看|棒|不错|帅/],
  ['Ya me voy a jetear, mañana madrugo.', /睡/],
  ['Es bien fresa ese lugar.', /高档|装|做作|讲究|贵|高端|精致/, /草莓/],
  ['¿Mande? No te escuché.', /什么|啥|您说|你说|再说/],
  ['Hay que echarle ganas.', /努力|加油|拼|使劲/],
  ['Estoy bien pedo, ya no puedo más.', /醉|喝多/, /屁/],
  ['Vamos a tomar algo después del trabajo.', /喝/],
];
const FROM = process.env.NOTE ?? '说话的人来自墨西哥，说的是墨西哥西班牙语口语，常用俚语。';
const e = makeEngine((process.argv[2] as 'cpu' | 'auto') ?? 'auto', 'realtalk') as any;
await e.start(['translate']);
const mt = e.mt;
const max = (t: string) => 40 + t.length * 2;
const run = async (prompt: string, src: string) => cleanOutput(await mt.once(prompt, max(src)), src);
/** Hy-MT's own wording for "use this as background, translate only the last part" */
const official = (ctx: string, text: string) =>
  `${ctx}\n参考上面的信息，把下面的文本翻译成中文，注意不需要翻译上文，也不要额外解释：\n${text}`;
const pass = (s: string, ok: RegExp[], not?: RegExp) => ok.every(r => r.test(s)) && !(not && not.test(s));
const out: string[] = [];
const say = (s = '') => {
  console.log(s);
  out.push(s);
};

// 1. the end of every piece: does it look finished?
const last = new Set(GROUPS.flatMap(g => g.at.slice(0, -1)));
const pr: { i: number; p: number; h: boolean; cut: boolean }[] = [];
for (const [i, t] of P.entries()) pr.push({ i, p: await mt.finished(t), h: hanging(t), cut: last.has(i) });
const share = (xs: typeof pr, f: (x: (typeof pr)[number]) => boolean) => `${xs.filter(f).length}/${xs.length}`;
const cut = pr.filter(x => x.cut),
  whole = pr.filter(x => !x.cut);
say('## 1. 停顿处看起来说完了吗');
say(`| | 被切断的 ${cut.length} 处 | 其余 ${whole.length} 处 |`);
say('|---|---|---|');
say(`| 词尾词表判为“没说完” | ${share(cut, x => x.h)} | ${share(whole, x => x.h)} |`);
for (const b of [0.02, 0.05, 0.1, 0.2])
  say(`| 翻译模型给出的结束概率 < ${b} | ${share(cut, x => x.p < b)} | ${share(whole, x => x.p < b)} |`);
say(`| 以上任一（< 0.05 或词表） | ${share(cut, x => x.h || x.p < 0.05)} | ${share(whole, x => x.h || x.p < 0.05)} |`);
say('');
for (const x of cut) say(`- 切断：“${P[x.i]}” p=${x.p.toFixed(3)}${x.h ? '，词表' : ''}`);
say('');

// 2. halves of one sentence
const ways = { shown: 0, ctx: 0, official: 0, joined: 0, joinedFrom: 0 };
say('## 2. 被切开的句子');
for (const g of GROUPS) {
  const parts = g.at.map(i => P[i]),
    joined = parts.join(' ').replace(/\s+([,.?!])/g, '$1'),
    // what the app showed, read one after the other
    shown = g.at.map(i => SHOWN[i]).join(''),
    // today: the earlier halves as context, in the app's own prompt
    ctx: string[] = [],
    off: string[] = [];
  for (const [k, t] of parts.entries()) {
    const before = parts.slice(0, k);
    ctx.push(
      await run(buildPrompt(t, 'zh', before.length ? { context: before.map(b => ({ who: 'A', text: b })) } : {}), t),
    );
    off.push(before.length ? await run(official(before.join(' '), t), t) : ctx[0]);
  }
  const j = await run(buildPrompt(joined, 'zh'), joined),
    jf = await run(buildPrompt(joined, 'zh', { hints: { terms: [], notes: [FROM] } }), joined);
  const r = {
    shown: pass(shown, g.ok, g.not),
    ctx: pass(ctx.join(''), g.ok, g.not),
    official: pass(off.join(''), g.ok, g.not),
    joined: pass(j, g.ok, g.not),
    joinedFrom: pass(jf, g.ok, g.not),
  };
  for (const k of Object.keys(ways) as (keyof typeof ways)[]) if (r[k]) ways[k]++;
  say(`- ${parts.map(p => `“${p}”`).join(' + ')}`);
  say(`  - 当时：${g.at.map(i => SHOWN[i]).join(' / ')} ${r.shown ? '✓' : '✗'}`);
  say(`  - 前半句作上下文：${ctx.join(' / ')} ${r.ctx ? '✓' : '✗'}`);
  say(`  - 模型自带的上下文写法：${off.join(' / ')} ${r.official ? '✓' : '✗'}`);
  say(`  - 合成一句：${j} ${r.joined ? '✓' : '✗'}`);
  say(`  - 合成一句并说明来自墨西哥：${jf} ${r.joinedFrom ? '✓' : '✗'}`);
}
say('');
say(`| 做法 | 意思对（共 ${GROUPS.length} 组） |`);
say('|---|---|');
say(`| 当时应用的结果 | ${ways.shown} |`);
say(`| 前半句作上下文（现在的提示） | ${ways.ctx} |`);
say(`| 模型自带的上下文写法 | ${ways.official} |`);
say(`| 合成一句再翻译 | ${ways.joined} |`);
say(`| 合成一句，说明来自墨西哥 | ${ways.joinedFrom} |`);
say('');

// 3. regional words
let a = 0,
  b = 0,
  c = 0,
  d = 0;
say('## 3. 地方说法');
for (const [i, ok, not] of SLANG) {
  const t = P[i],
    x = await run(buildPrompt(t, 'zh'), t),
    y = await run(buildPrompt(t, 'zh', { hints: { terms: [], notes: [FROM] } }), t);
  if (pass(x, [ok], not)) a++;
  if (pass(y, [ok], not)) b++;
  say(`- “${t}”：当时 ${SHOWN[i]}｜不说明 ${x}｜说明 ${y}`);
}
for (const [t, ok, not] of MX) {
  const x = await run(buildPrompt(t, 'zh'), t),
    y = await run(buildPrompt(t, 'zh', { hints: { terms: [], notes: [FROM] } }), t);
  if (pass(x, [ok], not)) c++;
  if (pass(y, [ok], not)) d++;
  say(`- “${t}”：不说明 ${x}｜说明 ${y}`);
}
say('');
say('| | 真实对话 | 常见说法 |');
say('|---|---|---|');
say(`| 不说明 | ${a}/${SLANG.length} | ${c}/${MX.length} |`);
say(`| 说明来自墨西哥 | ${b}/${SLANG.length} | ${d}/${MX.length} |`);

// 4. a sentence on its own that is not about Mexico must not change for the worse
let same = 0;
const plain = P.filter((_, i) => !last.has(i) && !GROUPS.some(g => g.at.includes(i))).slice(0, 40);
for (const t of plain) {
  const x = await run(buildPrompt(t, 'zh'), t),
    y = await run(buildPrompt(t, 'zh', { hints: { terms: [], notes: [FROM] } }), t);
  if (x === y) same++;
  else say(`- 变了：“${t}”：${x} → ${y}`);
}
say(`其他 ${plain.length} 句中译文完全相同：${same}`);
fs.mkdirSync(path.join(LAB, 'realtalk'), { recursive: true });
fs.writeFileSync(path.join(LAB, 'realtalk/result.md'), out.join('\n'));
await e.stop();
process.exit(0);
