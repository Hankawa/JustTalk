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
