// Short messages that mean different things in different places. What helps the translator: a sentence about the channel, about the group, about the writer,
// the lines before, or nothing? And what does a sentence about something else do?
//   node --experimental-strip-types test/engine/scene.ts [cpu|auto]
// The lines and the accepted answers were written by the developers, so this shows directions, not percentages of real life.
import fs from 'node:fs';
import { makeEngine } from './harness.ts';
import type { Lang } from '../../src/shared/langs.ts';
type Scene = 'vrc' | 'moba' | 'dev' | 'paper' | 'cook' | 'film';
/** What people would write as the description of a channel. */
const ABOUT: Record<Scene, string> = {
  vrc: '一起玩 VRChat，聊模型、世界和设备',
  moba: '打英雄联盟和王者荣耀的频道',
  dev: 'Unity 游戏开发讨论',
  paper: '实验室的论文和实验',
  cook: '分享做饭和菜谱',
  film: '周五晚上一起看电影',
};
const EN: Record<Scene, string> = {
    vrc: 'Hanging out in VRChat: avatars, worlds and gear',
    moba: 'League of Legends and Honor of Kings',
    dev: 'Unity game development',
    paper: 'Papers and experiments of our lab',
    cook: 'Cooking and recipes',
    film: 'Friday movie night',
  },
  JA: Record<Scene, string> = {
    vrc: 'VRChatで遊ぶ。アバター、ワールド、機材の話',
    moba: 'LoLと王者栄耀',
    dev: 'Unityでゲーム開発',
    paper: '研究室の論文と実験',
    cook: '料理とレシピ',
    film: '金曜の夜はみんなで映画',
  };
/** Only what it is called. */
const NAME: Record<Scene, string> = {
  vrc: 'VRChat',
  moba: '英雄联盟',
  dev: 'Unity 开发',
  paper: '论文',
  cook: '做饭',
  film: '电影之夜',
};
/** Rules between people, of no use to a translator. */
const RULES = '不用主动说话，安静挂机也可以。大家互相尊重，不要刷屏。欢迎说自己正在学的外语，说错没关系。';
const PERSON: Record<Scene, string> = {
  vrc: '每天晚上都在 VRChat，喜欢改模型',
  moba: '英雄联盟老玩家，主玩辅助',
  dev: '独立游戏开发者，用 Unity',
  paper: '计算机专业研究生，正在写论文',
  cook: '喜欢做饭和烘焙',
  film: '电影爱好者',
};
const BEFORE: Record<Scene, Record<'zh' | 'en' | 'ja', [string, string]>> = {
  vrc: {
    zh: ['我刚换了个新头显', '大家都在哪个世界？'],
    en: ['Just got my new headset', 'Which world is everybody in?'],
    ja: ['新しいヘッドセット買った', 'みんなどのワールドにいる？'],
  },
  moba: {
    zh: ['下路小心，对面打野不见了', '我在回城'],
    en: ['Careful bot, their jungler is missing', "I'm recalling"],
    ja: ['ボット気をつけて、敵ジャングル見えない', '今リコール中'],
  },
  dev: {
    zh: ['新场景我导进来了', '编辑器又崩了'],
    en: ['I imported the new scene', 'The editor crashed again'],
    ja: ['新しいシーン入れたよ', 'またエディタ落ちた'],
  },
  paper: {
    zh: ['截稿还有三天', '表二的数据我更新了'],
    en: ['Three days until the deadline', 'I updated the numbers in table 2'],
    ja: ['締め切りまであと三日', '表2の数字更新した'],
  },
  cook: {
    zh: ['面粉我称好了', '锅里先放油'],
    en: ['I weighed the flour', 'Oil goes into the pan first'],
    ja: ['小麦粉はかったよ', '先に油入れてね'],
  },
  film: {
    zh: ['片头好长', '爆米花准备好了'],
    en: ['The opening is so long', 'Popcorn is ready'],
    ja: ['オープニング長いね', 'ポップコーン準備できた'],
  },
};
// scene, from, to, text, must match all, must not match
const Q: [Scene, 'zh' | 'en' | 'ja', Lang, string, RegExp[], RegExp?][] = [
  ['vrc', 'zh', 'en', '你这个模型是自己捏的吗？', [/avatar/i]],
  ['vrc', 'zh', 'en', '我把你拉进我的房间。', [/invit|room|instance|pull you/i]],
  ['vrc', 'zh', 'en', '我的面捕又坏了。', [/fac(e|ial).{0,14}(track|captur)/i]],
  ['vrc', 'zh', 'en', '这件衣服我改了一下骨骼。', [/bone|rig|skelet|armature/i]],
  ['vrc', 'zh', 'ja', '你这个模型是自己捏的吗？', [/アバター|モデル/]],
  ['vrc', 'zh', 'ja', '面捕又坏了', [/フェイス|表情|顔/], /仮面|マスク/],
  ['vrc', 'en', 'zh', 'Is your avatar Quest compatible?', [/Quest|一体机|头显/i], /任务|探索/],
  ['vrc', 'en', 'zh', 'Who is up for a new world tonight?', [/新(的)?(世界|地图)/], /迎接|准备好/],
  ['vrc', 'en', 'zh', 'My tracking is drifting again', [/追踪|定位|动捕|跟踪/], /快递|物流|包裹/],
  ['vrc', 'en', 'zh', 'Can you drop a portal?', [/传送/], /门户/],
  ['vrc', 'ja', 'zh', 'このワールド重くない？', [/卡|顿/], /沉重|很重|太重/],
  ['vrc', 'ja', 'zh', 'インスタンス立てといて', [/房间|实例|开/]],
  ['vrc', 'ja', 'zh', 'トラッカーの電池切れた', [/追踪器|定位器|追踪/]],
  ['vrc', 'ja', 'en', 'このワールド重くない？', [/lag|slow/i]],
  ['moba', 'zh', 'en', '奶我一口，快！', [/heal/i], /milk|feed/i],
  ['moba', 'zh', 'en', '对面在偷家！', [/base|backdoor|nexus/i], /steal.*(home|house)/i],
  ['moba', 'zh', 'en', '你别再送了。', [/feed|dying|die|giv/i], /send/i],
  ['moba', 'zh', 'en', '我去草里蹲他。', [/bush|brush|grass|ambush|gank/i]],
  ['moba', 'zh', 'en', '大招还没好。', [/ult|skill/i], /big move/i],
  ['moba', 'zh', 'en', '这把我打野。', [/jungl/i]],
  ['moba', 'zh', 'ja', '奶我一口', [/回復|ヒール/], /ミルク|牛乳|乳|飲/],
  ['moba', 'zh', 'ja', '别送了', [/死|デス|フィード|やられ|倒され/], /送ら/],
  ['moba', 'zh', 'ja', '对面在偷家', [/ネクサス|本陣|バックドア|ベース|拠点|本拠/], /泥棒|盗/],
  ['moba', 'en', 'zh', 'He keeps feeding', [/送/], /喂|吃/],
  ['moba', 'en', 'zh', 'Stop diving', [/塔|冲/], /潜水|跳水/],
  ['moba', 'en', 'zh', 'Carry me', [/带/], /抱|背/],
  ['moba', 'en', 'zh', 'Nice ult', [/大(招|绝)?|终极/], /结果|成绩/],
  ['moba', 'ja', 'zh', 'ちょ、タワー折られる', [/塔/, /推|拆|破|倒|没/], /折断|折了/],
  ['moba', 'ja', 'zh', 'ウルトたまった', [/大(招|绝)|终极/], /堆积/],
  ['moba', 'ja', 'zh', '芋ってないで前出て', [/躲|蹲|缩|怂|藏/], /芋|薯|土豆/],
  ['moba', 'ja', 'en', '芋ってないで前出て', [/camp|hid|turtl|back|passive/i], /potato/i],
  ['dev', 'zh', 'en', '把脚本挂到这个物体上。', [/attach|add/i], /hang/i],
  ['dev', 'zh', 'en', '这个预制体你别动。', [/prefab/i]],
  ['dev', 'zh', 'en', '角色走到墙边就穿模了。', [/clip|penetrat/i]],
  ['dev', 'zh', 'en', '光照还没烘焙呢。', [/bak(e|ed|ing)/i]],
  ['dev', 'zh', 'en', '这里掉帧很厉害。', [/frame/i]],
  ['dev', 'zh', 'ja', '脚本挂上去了', [/スクリプト/], /台本|脚本/],
  ['dev', 'zh', 'ja', '角色穿模了', [/貫通|めり込|すり抜け|突き抜け/]],
  ['dev', 'en', 'zh', 'The build is broken again', [/构建|编译|打包|版本/], /建筑|大楼|房子/],
  ['dev', 'en', 'zh', 'Did you push it?', [/推送|提交|push|上传/i], /推(它|过|开)/],
  ['dev', 'en', 'zh', 'The character clips through the wall', [/穿/], /剪|夹/],
  ['dev', 'en', 'zh', "There's a leak in the scene loader", [/泄漏|泄露/], /漏水/],
  ['dev', 'ja', 'zh', 'ビルドこけた', [/构建|编译|打包|版本/, /失败|挂|错|崩/], /摔|倒了/],
  ['dev', 'ja', 'zh', '当たり判定おかしくない？', [/碰撞|判定/], /中奖/],
  ['dev', 'ja', 'zh', '処理落ちしてる', [/掉帧|卡|延迟/], /掉下|落下/],
  ['dev', 'ja', 'en', 'ビルドこけた', [/build/i, /fail|broke|crash/i], /fell|trip/i],
  ['paper', 'zh', 'en', '消融还没跑完。', [/ablation/i], /melt/i],
  ['paper', 'zh', 'en', '二审又要补实验。', [/review/i], /trial|court/i],
  ['paper', 'zh', 'en', '我们这篇被拒了。', [/reject/i]],
  ['paper', 'zh', 'ja', '消融还没跑完', [/アブレーション/], /溶|融/],
  ['paper', 'zh', 'ja', '我们被拒了', [/リジェクト|不採択|却下|拒/], /断られ/],
  ['paper', 'en', 'zh', 'We need a stronger baseline', [/基线|baseline|基准/i], /底线/],
  ['paper', 'en', 'zh', 'Which venue are you aiming for?', [/会议|期刊|投/], /场地|场馆|地点/],
  ['paper', 'en', 'zh', "The loss won't go down", [/损失函数|loss|损失/i, /降|下/], /亏损|失去/],
  ['paper', 'en', 'zh', "I'm doing the poster", [/海报|墙报/]],
  ['paper', 'ja', 'zh', '査読返ってきた', [/审稿|评审|审查|审阅|审/], /阅读/],
  ['paper', 'ja', 'zh', '再現できない', [/复现|重现/]],
  ['paper', 'ja', 'en', '査読返ってきた', [/review/i]],
  ['cook', 'zh', 'ja', '先焯一下水', [/下茹で|湯通し|茹で|ゆで/]],
  ['cook', 'zh', 'ja', '勾个芡', [/とろみ|片栗/]],
  ['cook', 'zh', 'en', '大火收汁', [/reduc|thicken/i], /fire/i],
  ['cook', 'zh', 'en', '先醒一会儿', [/rest|sit|proof/i], /wake/i],
  ['cook', 'en', 'zh', 'Let it rest for ten minutes', [/醒|静置|放/], /休息/],
  ['cook', 'en', 'zh', 'Fold in the egg whites', [/拌/], /折/],
  ['cook', 'en', 'zh', 'Season to taste', [/调味/], /季节/],
  ['cook', 'en', 'zh', 'Just a pinch', [/撮|少许|一点/], /捏/],
  ['cook', 'ja', 'zh', '寝かせておいて', [/静置|醒|放|发酵|腌/], /睡/],
  ['cook', 'ja', 'zh', '玉ねぎが飴色になるまで', [/焦糖|琥珀|褐|金黄|棕/], /糖果/],
  ['cook', 'ja', 'en', '寝かせておいて', [/rest|sit|chill/i], /sleep|bed/i],
  ['film', 'en', 'zh', 'The lead was amazing', [/主角|主演|女主|男主/], /铅|领先|线索/],
  ['film', 'en', 'zh', 'That cut was brilliant', [/剪辑|剪/], /切割|伤口|削减|切口/],
  ['film', 'en', 'zh', 'I love the score', [/配乐|音乐/], /分数|得分|比分/],
  ['film', 'en', 'zh', 'Skip the credits?', [/片尾|字幕|演职/], /信用|学分|积分/],
  ['film', 'en', 'zh', 'No spoilers!', [/剧透/]],
  ['film', 'zh', 'en', '这段剪得真好', [/edit|cut/i], /hair|trim/i],
  ['film', 'zh', 'en', '这个镜头太长了', [/shot|scene|take/i], /lens|camera/i],
  ['film', 'zh', 'ja', '这个镜头太长了', [/カット|シーン|ショット/], /レンズ/],
  ['film', 'ja', 'zh', '吹き替えで見る？', [/配音/], /替换/],
];
/** Nothing here depends on the place. Background must not colour it. */
const PLAIN: ['zh' | 'en' | 'ja', Lang, string][] = [
  ['zh', 'en', '我明天早上要去医院，晚点再聊。'],
  ['zh', 'en', '你吃饭了吗？'],
  ['zh', 'en', '哈哈哈笑死我了'],
  ['zh', 'en', '我妈刚给我打电话，等我一下。'],
  ['zh', 'ja', '外面下大雨了，我可能会晚到半小时。'],
  ['zh', 'ja', '周末有空一起去海边吗？'],
  ['zh', 'ja', '好的，没问题'],
  ['en', 'zh', 'I have to walk the dog, back in twenty minutes.'],
  ['en', 'zh', 'Happy birthday! How old are you now?'],
  ['en', 'zh', 'My flight got cancelled, so I am stuck in Seoul.'],
  ['en', 'zh', 'no way, really?'],
  ['en', 'ja', 'Can you send me your address? I want to mail you something.'],
  ['ja', 'zh', '今日めっちゃ寒いね'],
  ['ja', 'zh', '来月引っ越すことになった。'],
  ['ja', 'zh', 'ごめん、寝坊した'],
  ['ja', 'en', '駅前に新しいパン屋ができたよ。'],
];
const LEAK =
  /avatar|VRChat|模型|虚拟|アバター|Unity|论文|実験|实验|paper|recipe|菜谱|movie|电影|映画|League|英雄联盟|王者|jungle|挂机/i;

const e = makeEngine((process.argv[2] as any) ?? 'auto', 'scene') as any;
await e.start(['translate']);
const VRC = '我们是一群经常一起玩 VRChat 的朋友，聊虚拟形象、世界、房间和面捕设备。';
type Make = (s: Scene, from: 'zh' | 'en' | 'ja') => { notes?: string[]; context?: { who: string; text: string }[] };
const lines = (s: Scene, f: 'zh' | 'en' | 'ja') => BEFORE[s][f].map((text, i) => ({ who: 'AB'[i], text }));
const other = (s: Scene): Scene =>
  (({ vrc: 'paper', moba: 'cook', dev: 'film', paper: 'vrc', cook: 'moba', film: 'dev' }) as const)[s];
const HOW: Record<string, Make> = {
  nothing: () => ({}),
  channel: s => ({ notes: [`这个频道：${ABOUT[s]}`] }),
  'channel + rules': s => ({ notes: [`这个频道：${ABOUT[s]}。${RULES}`] }),
  'rules only': () => ({ notes: [`这个频道：${RULES}`] }),
  'wrong channel': s => ({ notes: [`这个频道：${ABOUT[other(s)]}`] }),
  'VRChat group': () => ({ notes: [VRC] }),
  'VRChat group + channel': s => ({ notes: [VRC, `这个频道：${ABOUT[s]}`] }),
  'lines before': (s, f) => ({ context: lines(s, f) }),
  'channel + lines': (s, f) => ({ notes: [`这个频道：${ABOUT[s]}`], context: lines(s, f) }),
  'wrong channel + lines': (s, f) => ({ notes: [`这个频道：${ABOUT[other(s)]}`], context: lines(s, f) }),
  'channel name': s => ({ notes: [`这个频道：${NAME[s]}`] }),
  'channel name + lines': (s, f) => ({ notes: [`这个频道：${NAME[s]}`], context: lines(s, f) }),
  'lines of another topic': (s, f) => ({ context: lines(other(s), f) }),
  'channel + other lines': (s, f) => ({ notes: [`这个频道：${ABOUT[s]}`], context: lines(other(s), f) }),
  'two names': s => ({ notes: [`这个频道：${NAME[s]}（群组：周末小队）`] }),
  'channel in English': s => ({ notes: [`这个频道：${EN[s]}`] }),
  'channel in Japanese': s => ({ notes: [`这个频道：${JA[s]}`] }),
  // what the program can know by itself: a channel called "chat" in a group that describes itself, and a named channel in such a group
  'group + "闲聊"': s => ({ notes: [`这个群：${ABOUT[s]}。频道：闲聊`] }),
  'VRChat group + name': s => ({ notes: [`${VRC}频道：${NAME[s]}`] }),
  'name first': s => ({ notes: [`这个频道：${NAME[s]}。所在的群：${VRC}`] }),
  'channel, then group': s => ({ notes: [`这个频道：${ABOUT[s]}。所在的群：${VRC}`] }),
  writer: s => ({ notes: [`说话的人：${PERSON[s]}`] }),
  'wrong writer': s => ({ notes: [`说话的人：${PERSON[other(s)]}`] }),
  'channel + wrong writer': s => ({ notes: [`这个频道：${ABOUT[s]}`, `说话的人：${PERSON[other(s)]}`] }),
};
const only = process.argv[3]?.split(',');
const base = new Map<string, string>(),
  all: any[] = [];
const same = (a: string, b: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[\s\p{P}]/gu, '');
  return n(a) === n(b);
};
console.log(`${Q.length} ambiguous lines, ${PLAIN.length} plain ones`);
let turn = 0; // the translator remembers answers; each condition has to ask anew
for (const [name, make] of Object.entries(HOW)) {
  turn++;
  if (only && !only.includes(name)) continue;
  let good = 0,
    changed = 0,
    leaks = 0,
    ms = 0;
  const by: Record<string, number> = {};
  for (const [s, from, to, text, yes, no] of Q) {
    const { notes = [], context } = make(s, from),
      t0 = performance.now(),
      out = await e.mt.translate(text, to, { context, hints: { terms: [], notes }, rev: turn }).catch(() => '');
    ms += performance.now() - t0;
    const ok = yes.every(r => r.test(out)) && !(no && no.test(out));
    good += +ok;
    by[s] = (by[s] ?? 0) + +ok;
    all.push({ name, s, from, to, text, out, ok });
  }
  for (const [from, to, text] of PLAIN) {
    const { notes = [], context } = make('moba', from),
      out = await e.mt.translate(text, to, { context, hints: { terms: [], notes }, rev: turn + 0.5 }).catch(() => '');
    const k = text + to;
    if (name === 'nothing') base.set(k, out);
    else if (!same(out, base.get(k) ?? '')) changed++;
    if (LEAK.test(out)) leaks++;
    all.push({ name, plain: true, to, text, out });
  }
  console.log(
    `${name.padEnd(24)} ${String(good).padStart(2)}/${Q.length}  ${Object.entries(by)
      .map(([k, v]) => `${k} ${v}`)
      .join('  ')}  | plain: ${changed} changed, ${leaks} leaks | ${Math.round(ms / Q.length)} ms`,
  );
}
fs.mkdirSync('.lab/context', { recursive: true });
fs.writeFileSync(`.lab/context/scene-${only ? 'part' : 'all'}.json`, JSON.stringify(all, null, 1));
await e.stop();
process.exit(0);
