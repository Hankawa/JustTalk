import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advice, explained, Lexicon, wanted, type Shard } from '../../src/shared/lexicon.ts';
import { plain, section, senses, simplified } from '../../server/lexicon/wikitext.ts';

const games: Shard = {
  v: 1,
  id: 'games',
  made: '',
  source: '',
  titles: [
    { n: { zh: ['星布谷地'], en: ['Starsand Valley'], ja: ['スターサンドバレー'] }, k: 'g', p: 50 },
    { n: { en: ['Control'], zh: ['控制'] }, k: 'g', p: 80, amb: 1 },
    { n: { en: ['VRChat'], zh: ['VRChat'] }, k: 'g', p: 90 },
  ],
};
const mx: Shard = {
  v: 1,
  id: 'slang-es-MX',
  made: '',
  source: '',
  lang: 'es',
  region: 'MX',
  slang: [{ w: 'chela', g: 'beer' }],
};
const zh: Shard = {
  v: 1,
  id: 'slang-zh',
  made: '',
  source: '',
  lang: 'zh',
  slang: [{ w: '擺爛', s: '摆烂', g: 'to give up' }],
};

test('a conversation asks for the knowledge it needs, and nothing more', () => {
  assert.deepEqual(
    wanted({ texts: ['周五一起打 VRChat 和 Steam 游戏'], speakers: [{ lang: 'zh' }, { lang: 'es', from: 'MX' }] }),
    ['fresh-es', 'fresh-es-MX', 'fresh-zh', 'games', 'slang-es', 'slang-es-MX', 'slang-zh'],
  );
  assert.deepEqual(wanted({ texts: ['周末读书会'], speakers: [{ lang: 'zh' }] }), ['fresh-zh', 'slang-zh']);
});
test('titles are found in any language and translated by their official names; everyday words only when the place names them', () => {
  const lex = new Lexicon([games, mx, zh], ['zh', 'en', 'es']);
  const h = lex.find('今晚一起玩星布谷地吗？');
  assert.equal(h.length, 1);
  assert.deepEqual(advice(h[0], 'en').term, ['星布谷地', 'Starsand Valley']);
  assert.equal(lex.find('I lost control of it').length, 0, 'an everyday word is no title');
  assert.equal(new Lexicon([games], ['en', 'zh'], ['我们玩 Control']).find('Control is great').length, 1);
  assert.equal(
    advice(lex.find('vamos por unas chelas, chela fría')[0], 'zh').note,
    '“chela”是西班牙语口语，英文意思是：beer。',
  );
  assert.equal(lex.find('今天又摆烂了')[0].slang?.g, 'to give up', 'simplified spelling of a traditional headword');
  assert.deepEqual(advice(lex.find('VRChat tonight?')[0], 'zh'), {}, 'same name: nothing to say');
});
test('a title that is also an everyday word counts in a sentence about games; numbers match however they are written', () => {
  const g: Shard = {
    ...games,
    titles: [
      { n: { en: ['Diablo'], zh: ['暗黑破坏神'] }, k: 'g', p: 66, amb: 1 },
      { n: { en: ['Dark Souls'], zh: ['黑暗之魂'] }, k: 'g', p: 64 },
      { n: { en: ['Destiny 2'], zh: ['命运2'] }, k: 'g', p: 57 },
      { n: { en: ['Control'], zh: ['控制'] }, k: 'g', p: 80, amb: 1 },
    ],
  };
  const lex = new Lexicon([g], ['zh', 'en']);
  assert.deepEqual(advice(lex.find('Have you played Diablo?')[0], 'zh').term, ['Diablo', '暗黑破坏神']);
  assert.equal(lex.find('Imagine Dark Souls, and Diablo had a baby.').length, 1, 'beside another title is not enough');
  assert.equal(
    lex.find('Imagine Dark Souls, and Diablo had a baby.', 4, t => t.n.en?.[0] === 'Diablo').length,
    2,
    'said a moment ago',
  );
  assert.equal(lex.find('the diablo in the details').length, 0);
  assert.equal(lex.find('Ese juego es un diablo').length, 0, 'not written as a name');
  assert.equal(lex.find('I lost control of it').length, 0);
  assert.equal(lex.find('你开玩笑吧，控制一下').length, 0, '玩笑 is no game');
  assert.equal(lex.find('Control is great', 4, t => t.n.en?.[0] === 'Control').length, 1, 'used a moment ago');
  assert.deepEqual(advice(lex.find('现在命运二依然有很多的中国玩家')[0], 'en').term, ['命运2', 'Destiny 2']);
  assert.equal(lex.find('Destiny Two, one time I was playing')[0].title?.n.en?.[0], 'Destiny 2');
});
test('a Chinese explanation is what the translator reads; an everyday word with a slang sense stays quiet unless the place names it', () => {
  const fresh: Shard = {
    v: 1,
    id: 'fresh-en',
    made: '',
    source: '',
    lang: 'en',
    slang: [
      { w: 'rizz', g: 'charm', z: '撩人的魅力', e: { zh: '魅力值' } },
      { w: 'mute', g: 'a player who does not talk', z: 'VRChat 里不开麦的人', amb: 1 },
    ],
  };
  const lex = new Lexicon([fresh], ['en', 'zh']);
  assert.equal(
    advice(lex.find('he has so much rizz')[0], 'zh').note,
    '“rizz”是英语口语，意思是撩人的魅力，中文里可以说“魅力值”。',
  );
  assert.equal(lex.find('please mute your mic').length, 0);
  assert.equal(new Lexicon([fresh], ['en', 'zh'], ['VRChat 里的 mute 也欢迎']).find('he is a mute').length, 1);
});
test('an everyday word with a slang sense is called up only by the phrases of that sense', () => {
  const mx2: Shard = {
    v: 1,
    id: 'slang-es-MX',
    made: '',
    source: '',
    lang: 'es',
    region: 'MX',
    slang: [{ w: 'crudo', g: 'hungover', z: '宿醉的', amb: 1, c: ['estoy crudo', 'ando bien crudo'] }],
  };
  const lex = new Lexicon([mx2], ['es', 'zh']);
  assert.equal(lex.find('La carne todavía está cruda y el pescado crudo.').length, 0);
  assert.equal(lex.find('Ando bien crudo, ayer tomamos mucho.')[0]?.slang?.z, '宿醉的');
});
test('explanations in a chat are recognised, other sentences are not', () => {
  assert.deepEqual(explained('chela = cerveza'), { w: 'chela', aka: ['cerveza'] });
  assert.deepEqual(explained('pinche means damn'), { w: 'pinche', aka: ['damn'] });
  assert.deepEqual(explained('“摆烂”的意思是破罐子破摔'), { w: '摆烂', aka: ['破罐子破摔'] });
  assert.deepEqual(explained('ぴえんは泣きそうという意味'), { w: 'ぴえん', aka: ['泣きそう'] });
  for (const t of ['1 + 1 = 2', 'what does pinche mean?', '我就是累了', 'hola amigo', 'https://a.b/?x=1'])
    assert.equal(explained(t), undefined, t);
});
test('Wiktionary entries give the senses of a place, in plain words', () => {
  const t = `==English==\n# A [[pincer]].\n==Spanish==\n===Noun===\n# {{lb|es|Mexico|Peru|slang}} [[beer]]\n# {{female equivalent of|es|chelo}}\n`;
  const s = senses(section(t, 'Spanish'));
  assert.deepEqual(s, [{ gloss: 'beer', labels: ['Mexico', 'Peru', 'slang'] }]);
  assert.equal(plain("to {{l|en|strive}} for ''shoddiness'' {{gl|knowingly}}"), 'to strive for shoddiness (knowingly)');
  assert.equal(simplified('{{zh-forms|s=摆烂|lit=to let rot}}'), '摆烂');
});

test('everyday phrases of a real call are no titles; short names must look like names, films need a sentence about films', () => {
  const s: Shard = {
    ...games,
    titles: [
      { n: { en: ['Hang-On', 'Hang On'], zh: ['超級摩托車'] }, k: 'g', p: 51 },
      { n: { en: ['The Elder Scrolls Online', 'ESO'], zh: ['上古卷轴OL'] }, k: 'g', p: 60 },
      { n: { en: ['Kinds of Kindness', 'And'], es: ['And'], zh: ['怜悯的种类'] }, k: 'f', p: 61 },
      { n: { en: ['The Call', 'Call'], zh: ['危情来电'] }, k: 'f', p: 62 },
      { n: { en: ['Star Trek: Voyager', 'VOY'], zh: ['星际旅行：航海家号'] }, k: 't', p: 69 },
      { n: { en: ['Amélie'], ja: ['アメリ'], zh: ['天使爱美丽'] }, k: 'f', p: 70 },
      { n: { en: ['Elden Ring'], zh: ['艾尔登法环'] }, k: 'g', p: 80 },
      { n: { en: ['Crimson Desert'], zh: ['红色沙漠'] }, k: 'g', p: 50 },
    ],
  };
  const lex = new Lexicon([s], ['zh', 'en', 'es', 'ja']);
  for (const [l, t] of [
    ['en', 'Hang on. Just can we just slow down?'],
    ['en', 'The hang on.'],
    ['en', "Yeah, I'm gonna call Hankawa."],
    ['en', 'But it doesn’t stick to one voice, and that’s fine.'],
    ['es', 'voy a comer y eso es todo'],
    ['ja', 'アメリカに行きたい'],
    ['en', 'I watched The Call yesterday? No, I called him'],
  ] as const)
    assert.deepEqual(
      lex.find(t, 4, undefined, l).map(h => h.said),
      l === 'en' && t.startsWith('I watched') ? ['The Call'] : [],
      t,
    );
  assert.equal(lex.find('Have you played ESO?', 4, undefined, 'en')[0]?.said, 'ESO');
  assert.equal(lex.find('It is like Elden Ring of Diablos.', 4, undefined, 'en')[0]?.said, 'Elden Ring');
  assert.equal(
    lex.find('Crimson desert.', 4, undefined, 'en')[0]?.said,
    'Crimson Desert',
    'long names may start a sentence',
  );
  assert.equal(lex.find('Did you see the movie And?', 4, undefined, 'en')[0]?.said, 'And');
  assert.equal(lex.find('昨天看了电影《天使爱美丽》', 4, undefined, 'zh')[0]?.said, '天使爱美丽');
  assert.equal(lex.find('天使爱美丽', 4, undefined, 'zh').length, 0, 'a film without a sentence about films');
});
