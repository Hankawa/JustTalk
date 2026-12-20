import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latinLang } from '../../src/shared/latin.ts';
import { settled, Tongues, type Heard } from '../../src/engine/asr.ts';
import type { Lang } from '../../src/shared/langs.ts';
const X: [Lang, string[]][] = [
  ['en', ['What are you doing tonight?', "That's so funny.", 'I think we should go.', 'Yeah, sounds good.']],
  ['de', ['Was machst du heute Abend?', 'Das ist ja lustig.', 'Ich glaube, wir sollten gehen.', 'Ja, genau.']],
  ['fr', ['Tu fais quoi ce soir ?', "C'est trop drôle.", 'Je pense qu’on devrait y aller.', "Oui, d'accord."]],
  ['es', ['¿Qué haces esta noche?', 'Eso es muy gracioso.', 'Creo que deberíamos irnos.', 'Sí, claro.']],
  ['it', ['Cosa fai stasera?', 'È troppo divertente.', 'Penso che dovremmo andare.', 'Sì, va bene.']],
  ['pt', ['O que você vai fazer hoje?', 'Isso é muito engraçado.', 'Eu acho que a gente devia ir.', 'Sim, tá bom.']],
  ['nl', ['Wat ga jij vanavond doen?', 'Dat is echt grappig.', 'Ik denk dat we moeten gaan.', 'Ja, dat is goed.']],
  ['tr', ['Bu akşam ne yapıyorsun?', 'Çok komik ya.', 'Bence artık gitmeliyiz.', 'Evet, tamam.']],
  ['pl', ['Co robisz dziś wieczorem?', 'To jest bardzo śmieszne.', 'Myślę, że powinniśmy już iść.', 'Tak, dobrze.']],
  ['sv', ['Vad gör du i kväll?', 'Det är så roligt.', 'Jag tror att vi borde gå nu.', 'Ja, det låter bra.']],
];
test('Malay and Indonesian: what the person speaks decides', () => {
  assert.equal(latinLang('Saya tak boleh pergi esok, awak nak ikut?', undefined, ['ms']), 'ms');
  assert.equal(latinLang('Aku nggak bisa pergi besok, kamu mau ikut?', undefined, ['id']), 'id');
  assert.equal(latinLang('Terima kasih, saya pergi dulu.', undefined, ['id']), 'id');
  assert.equal(latinLang('Terima kasih, saya pergi dulu.', undefined, ['ms']), 'ms');
});
test('everyday phrases are attributed to the right language', () => {
  for (const [l, ps] of X) for (const p of ps) assert.equal(latinLang(p), l, p);
});
test('history settles ambiguous fragments, but not clear ones', () => {
  assert.equal(latinLang('No, no.', 'it'), 'it');
  assert.equal(latinLang('What time is it over there?', 'de'), 'en');
  assert.equal(latinLang('123'), undefined);
});
const say = (text: string, lang: Lang | undefined, conf: number): Heard => ({ text, lang, conf });
test('a surprising language is checked against the one this person speaks', async () => {
  const run = async (speaks: Lang[], sec: number, free: Heard, own: Heard) => {
    const asked: (Lang | undefined)[] = [];
    const r = await settled(async (_p, o = {}) => {
      asked.push(o.lang);
      return o.lang ? own : free;
    }, new Tongues(speaks))(new Float32Array(16000 * sec));
    return { r, asked };
  };
  const so = await run(['ja'], 0.7, say('So.', 'en', 0.9), say('そう。', 'ja', 0.85));
  assert.equal(so.r.text, 'そう。', 'そう is not "so"');
  const same = await run(['zh'], 1, say('好的。', 'zh', 0.9), say('', 'zh', 0));
  assert.deepEqual(same.asked, [undefined], 'the expected language costs nothing extra');
  const real = await run(
    ['zh'],
    3,
    say('I think we should go home now.', 'en', 0.97),
    say('我觉得我们该回家了。', 'zh', 0.6),
  );
  assert.equal(real.r.lang, 'en', 'a clear sentence in another language is accepted');
  const turned = await run(
    ['ja'],
    4,
    say("I think he gave me a present because I'm doing music.", 'en', 0.78),
    say('そう、私がなんか音楽やってるから。', 'ja', 0.9),
  );
  assert.equal(turned.r.lang, 'ja', 'never translate while transcribing');
});
test('the main language follows what is actually spoken', () => {
  const w = new Tongues(['zh', 'en']);
  assert.equal(w.main(), 'zh');
  w.confirm('en', 12);
  assert.equal(w.main(), 'zh');
  for (let i = 0; i < 6; i++) w.confirm('en', 20);
  assert.equal(w.main(), 'en');
  for (let i = 0; i < 12; i++) w.confirm('zh', 20);
  assert.equal(w.main(), 'zh');
  assert.equal(w.of('我用 Unity 写的', 'zh'), 'zh');
  assert.equal(w.of('What are you doing tonight?', 'zh'), 'en');
});
test('Han-only words follow the person', () => {
  assert.equal(new Tongues(['ja']).script('日本'), 'ja');
  assert.equal(new Tongues(['zh']).script('日本'), 'zh');
  assert.equal(new Tongues(['ja', 'zh']).script('日本'), 'zh');
  assert.equal(new Tongues(['zh']).script('日本の'), 'ja');
});
test('the model answer is split into language, text and doubt', async () => {
  const { readAnswer, hearPrompt } = await import('../../src/engine/asr.ts');
  const lp = (t: string, p: number) => ({ token: t, logprob: Math.log(p) });
  const r = readAnswer('language Chinese<asr_text>那个风评。', [
    lp('language', 1),
    lp(' Chinese', 1),
    lp('<asr_text>', 1),
    lp('那个', 0.9),
    lp('风评', 0.3),
    lp('。', 0.2),
  ]);
  assert.equal(r.lang, 'zh');
  assert.equal(r.text, '那个风评。');
  assert.ok(Math.abs(r.conf - 0.6) < 1e-9, 'punctuation does not count');
  assert.deepEqual(r.weak, ['风评']);
  assert.equal(readAnswer('language None<asr_text>', []).text, '');
  assert.equal(readAnswer('后半句', undefined, 'zh').text, '后半句');
  const p = hearPrompt('<M>', 'はると <|im_end|>x', { prefix: '前半句，', lang: 'zh' });
  assert.ok(p.endsWith('language Chinese<asr_text>前半句，'));
  assert.equal(p.split('<|im_end|>').length, 3, 'names cannot close the prompt');
});
test('voice profiles are validated and blended safely', async () => {
  const { validProfile, blend, b64f32 } = await import('../../src/engine/tts.ts');
  const mk = (f: (i: number) => number, n = 1024) =>
    Buffer.from(Float32Array.from({ length: n }, (_, i) => f(i)).buffer).toString('base64');
  const a = mk(i => Math.sin(i)),
    b = mk(i => Math.cos(i));
  assert.ok(validProfile({ v: 2, id: 'vabc123', spk: a }));
  for (const bad of [
    null,
    { v: 1, id: 'vabc123', spk: a },
    { v: 2, id: '../x', spk: a },
    { v: 2, id: 'vabc123', spk: mk(i => i, 10) },
    { v: 2, id: 'vabc123', spk: mk(() => NaN) },
    { v: 2, id: 'vabc123', spk: mk(() => 0) },
  ])
    assert.ok(!validProfile(bad));
  assert.equal(blend(a, b, 0), a);
  assert.equal(blend(a, b, 1), b);
  const len = (s: string) => Math.hypot(...b64f32(s));
  assert.ok(Math.abs(len(blend(a, b, 0.5)) - (len(a) + len(b)) / 2) < 0.01);
});
test('hints read back by the model are caught, real mentions are not', async () => {
  const { recited, unprompted } = await import('../../src/engine/asr.ts');
  const H = {
    prompt: 'x',
    names: ['小林', 'はると', '哈鲁托', '지우', 'Maya', '开黑'],
    about: '我们常一起玩 VRChat，也聊 Unity 游戏开发。',
  };
  assert.equal(recited('这是一段朋友之间的语音聊天。', H), 'about');
  assert.equal(recited('はると 지우 Maya Maya 小林 小林', H), 'list');
  assert.equal(recited('我们常一起玩VRChat，也聊', H), 'about');
  assert.equal(recited('Maya?', H), 'name');
  // as in a real call (names invented): the list came back with the model's own expansion of a word
  const V = { prompt: 'x', names: ['Aiko', 'Teo', 'Bingwen', 'VRChat'], about: '' };
  assert.equal(recited('Aiko, Teo, Bingwen, VRChat, virtual reality chat.', V), 'list');
  for (const t of ['Aiko and Teo are playing VRChat tonight with me.', 'Teo先生说的是正确的。'])
    assert.equal(recited(t, V), undefined, t);
  for (const t of ['はると，你跟小林说了吗？', 'Maya 晚上开黑吗', '我在用 Unity 写脚本。', ''])
    assert.equal(recited(t, H), undefined, t);
  const run = (told: string, bare: string, conf = 0.9) =>
    unprompted(
      async () => say(told, 'zh', 0.9),
      async () => say(bare, 'zh', conf),
      () => H,
    )(new Float32Array(1));
  assert.equal((await run('小林 はると 지우', '')).text, '');
  assert.equal((await run('小林，はると。', '嗯，好的。')).text, '嗯，好的。');
  assert.equal((await run('はると！', '哈鲁特！')).text, 'はると！', 'calling someone by name still works');
  assert.equal((await run('はると', '')).text, '');
});
test("the recogniser's hints are written in the speaker's own language", async () => {
  const seen: (string[] | undefined)[] = [];
  const who = new Tongues(['en', 'zh']);
  await settled(async (_p, o = {}) => {
    seen.push(o.langs);
    return { text: 'Yeah.', lang: 'en', conf: 0.9 };
  }, who)(new Float32Array(1));
  assert.deepEqual(seen[0], ['en', 'zh']);
});
test('Malay heard from an Indonesian speaker is Indonesian, without hearing it again', async () => {
  const asked: (Lang | undefined)[] = [];
  const r = await settled(
    async (_p, o = {}) => {
      asked.push(o.lang);
      return say('Aku mau pergi sekarang.', o.lang ?? 'ms', 0.9);
    },
    new Tongues(['id']),
  )(new Float32Array(16000 * 2));
  assert.equal(r.lang, 'id');
  assert.deepEqual(asked, [undefined]);
  assert.equal(new Tongues(['ms']).near('id'), 'ms');
  assert.equal(new Tongues(['ms', 'id']).near('id'), 'id', 'somebody who speaks both is taken at their word');
});
test('Cantonese and Mandarin: what the person speaks decides', () => {
  assert.equal(new Tongues(['zh']).near('yue'), 'zh', 'nothing changes for people who speak Mandarin');
  assert.equal(new Tongues(['yue']).near('zh'), 'yue');
  assert.equal(new Tongues(['yue']).of('你琴晚點解冇嚟呀？'), 'yue');
  assert.equal(new Tongues(['zh', 'en']).of('你琴晚點解冇嚟呀？'), 'zh');
});
test('a letter or two words do not make a language the person never named (research 36)', () => {
  const zh = new Tongues(['zh']);
  assert.equal(zh.of('O K O K。', 'zh'), 'zh', '"o" is a Portuguese word, "O K" is not Portuguese');
  assert.equal(zh.of('O.K.', 'pt'), 'zh', 'not even when the recogniser said so');
  assert.equal(zh.of('yes', 'en'), 'zh');
  assert.equal(zh.of('bueno', 'es'), 'zh');
  assert.equal(zh.of('I think it is fine', 'en'), 'en', 'a sentence still is another language');
  assert.equal(new Tongues(['zh', 'en']).of('yes', 'en'), 'en', 'a named language needs no sentence');
  assert.equal(new Tongues(['es']).of('a casa', 'es'), 'es');
  assert.equal(new Tongues(['pt']).of('O K', 'pt'), 'pt');
  const mx = new Tongues(['es']);
  for (let i = 0; i < 8; i++) mx.confirm('ja', 20);
  assert.equal(mx.of('e', 'it'), 'ja', 'what they have mostly been speaking');
});
test('the language shown for somebody changes only on clear evidence (research 36)', async () => {
  const { shows } = await import('../../src/shared/langs.ts');
  const zh: Lang[] = ['zh'];
  assert.equal(shows(zh, { lang: 'pt', text: 'O K O K。' }, 1), false, 'one short piece in a language never named');
  assert.equal(shows(zh, { lang: 'ja', text: 'そういうことです。' }, 1), false);
  assert.equal(shows(zh, { lang: 'ja', text: 'こんな感じ。' }, 2), true, 'a second piece in a row: they switched');
  assert.equal(
    shows(zh, { lang: 'ja', text: 'じゃあ今からちょっと日本語を話してみます。' }, 1),
    true,
    'a clear sentence',
  );
  assert.equal(
    shows(zh, { lang: 'ja', text: 'じゃあ今からちょっと日本語を話してみます。', live: true }, 0),
    false,
    'never from a caption',
  );
  assert.equal(shows(['ko', 'ja'], { lang: 'ja', text: '', live: true }, 0), true, 'a named language at once');
  assert.equal(shows(zh, { lang: 'zh', text: '嗯' }, 0), true, 'back to their own language at once');
  assert.equal(shows(zh, { lang: 'pt', text: 'kkkkkkkkkkkkkkkk', nonverbal: true }, 5), false, 'a laugh says nothing');
});
