// Does public knowledge from the server (server/lexicon) help where the model cannot know? Through the engine's real path, with and without it:
//   1. games, mostly recent ones, named in a sentence: is the official name of the listener's language used?
//   2. Mexican slang, from a real call and common expressions: is the meaning right?
//   node --experimental-strip-types test/engine/lexicon.ts <folder with the files, e.g. .lab/lexicon>
// The sentences are templates and the accepted answers were set by the developer: a direction, not a rate of real life.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { LAB, makeEngine } from './harness.ts';
import type { Shard } from '../../src/shared/lexicon.ts';
import type { Lang } from '../../src/shared/langs.ts';

const dir = path.resolve(process.argv[2] ?? path.join(LAB, 'lexicon'));
const load = (id: string): Shard =>
  JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, id + '.json.gz'))).toString());
const games = load('games'),
  mx = load('slang-es-MX'),
  es = fs.existsSync(path.join(dir, 'slang-es.json.gz')) ? [load('slang-es')] : [];
const e = makeEngine('auto', 'lexicon') as any;
await e.start(['translate']);
await e.setLore({ people: [], words: [], about: '', langs: ['zh', 'en', 'es'] });
const norm = (s: string) => s.toLowerCase().replace(/[\s:：·・\-–—'’!！?？.,，、"“”「」『』《》()（）]/g, '');
const tr = (text: string, to: Lang, src: Lang, from?: string) =>
  e.translate(text, to, { src, ...(from ? { from: { region: from, lang: src } } : {}) }) as Promise<string>;

// 1. titles whose Chinese and English names differ, newest first, then the best known
const pick = games
  .titles!.filter(
    t =>
      t.n.zh?.[0] && t.n.en?.[0] && norm(t.n.zh[0]) !== norm(t.n.en[0]) && !t.amb && /\p{Script=Han}/u.test(t.n.zh[0]),
  )
  .sort((a, b) => (b.y ?? 2030) - (a.y ?? 2030) || b.p - a.p)
  .slice(0, 40);
const score = { zhen: [0, 0], enzh: [0, 0] };
for (const known of process.argv.includes('--no-titles') ? [] : [false, true]) {
  e.setKnown(known ? [games] : [], []);
  for (const t of pick) {
    const zh = t.n.zh![0],
      en = t.n.en![0];
    const a = await tr(`今晚一起玩《${zh}》吗？我刚买的。`, 'en', 'zh'),
      b = await tr(`Want to play ${en} tonight? I just bought it.`, 'zh', 'en');
    if (t.n.en!.some(n => norm(a).includes(norm(n)))) score.zhen[+known]++;
    if (t.n.zh!.some(n => norm(b).includes(norm(n)))) score.enzh[+known]++;
    if (known) console.log(`${zh} / ${en}: ${a} | ${b}`);
  }
}
console.log(`\n| | 不用 | 用服务器的资料 |\n|---|---|---|`);
console.log(`| 中→英，用了官方英文名（${pick.length} 个游戏） | ${score.zhen[0]} | ${score.zhen[1]} |`);
console.log(`| 英→中，用了官方中文名 | ${score.enzh[0]} | ${score.enzh[1]} |`);

// 2. Mexican slang: the kinds of sentences research 15 saw in a real call (invented here), and common slang
const fresh = ['fresh-es-MX', 'fresh-es'].filter(id => fs.existsSync(path.join(dir, id + '.json.gz'))).map(load);
const SLANG: [string, RegExp, RegExp?][] = [
  ['un gusto a tu amigo de mi parte', /高兴|幸会|荣幸|认识|你好|问好|问候/, /赞/],
  ['El viernes salimos y vamos a tomar juntos, ¿va?', /喝/],
  ['¡Con madre, quedó perfecto!', /太好|棒|完美|好极|绝了/],
  ['Mi compu ya está malita.', /坏|不(太)?行|毛病|问题|不好使|故障|不灵/],
  ['Mi primo dice que ese pedo está bien cool', /玩意|东西|这个|那个/, /屁/],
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
];
const ok = (s: string, re: RegExp, not?: RegExp) => re.test(s) && !(not && not.test(s));
const way: Record<string, number> = { none: 0, region: 0, both: 0 };
for (const [name, shards, from] of [
  ['none', [], undefined],
  ['region', [], 'MX'],
  ['both', [mx, ...es, ...fresh], 'MX'],
] as const) {
  e.setKnown([...shards] as Shard[], []);
  for (const [t, re, not] of SLANG) {
    const out = await tr(t, 'zh', 'es', from);
    if (ok(out, re, not)) way[name]++;
    if (name === 'both') console.log(`${t} → ${out}`);
  }
}
console.log(`\n| | 墨西哥说法（${SLANG.length} 句）译对 |\n|---|---|`);
console.log(`| 不说明 | ${way.none} |\n| 说明来自墨西哥 | ${way.region} |\n| 再加上服务器的俚语资料 | ${way.both} |`);

// 3. the same words in their everyday sense must keep it: knowledge helps where it is meant, and stays quiet elsewhere
const PLAIN: [string, RegExp, RegExp?][] = [
  ['Mi padre trabaja en un banco.', /父亲|爸爸|老爸|爸/, /酷|不错/],
  ['Mi madre cocina muy bien.', /母亲|妈妈|妈/],
  ['La carne todavía está cruda.', /生/, /宿醉/],
  ['Este suéter es de lana.', /羊毛|毛/, /钱/],
  ['Compré fresas en el mercado.', /草莓/, /装|做作/],
  ['Visitamos el Gran Cañón el verano pasado.', /峡谷/, /难|厉害/],
  ['Fuimos a la feria del libro.', /书展|博览会|集市|展|会/, /钱/],
  ['Siento mucha pena por él.', /难过|同情|遗憾|心疼|可怜/, /丢脸|尴尬/],
  ['El agua del río está muy fría.', /水/, /小心/],
  ['Escuchamos música en la radio.', /音乐/],
  ['Ese chavo es muy alto.', /孩子|男孩|小伙|年轻人|家伙|男生|小孩/],
  ['Necesito una camioneta para la mudanza.', /车|卡车|皮卡|货车/],
];
const plain: Record<string, number> = { none: 0, both: 0 };
for (const [name, shards, from] of [
  ['none', [], undefined],
  ['both', [mx, ...es, ...fresh], 'MX'],
] as const) {
  e.setKnown([...shards] as Shard[], []);
  for (const [t, re, not] of PLAIN) {
    const out = await tr(t, 'zh', 'es', from);
    if (ok(out, re, not)) plain[name]++;
    else console.log(`  ✗ ${name}: ${t} → ${out}`);
  }
}
console.log(
  `\n| 普通用法（${PLAIN.length} 句）没被带偏 | |\n|---|---|\n| 不用资料 | ${plain.none} |\n| 墨西哥 + 俚语资料 | ${plain.both} |`,
);
await e.stop();
process.exit(0);
