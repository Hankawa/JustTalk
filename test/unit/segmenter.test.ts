import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAST, hanging, Segmenter, stableCut, type SegPiece } from '../../src/engine/segmenter.ts';
import { isFiller, isLaugh, looped, type Heard, type HearOpts } from '../../src/engine/asr.ts';
import { cleanOutput, plausible, buildPrompt, leaked, Translator } from '../../src/engine/mt.ts';
import { Down24to16 } from '../../src/engine/audio.ts';
const cutAt = (cur: string, prev: string, sec: number, lang: any) =>
  cur.slice(0, stableCut(cur, prev, sec, lang, FAST));
test('a finished sentence is sent ahead once two passes agree and speech has moved on', () => {
  assert.equal(
    cutAt('我们昨天去看电影了。然后晚上又去', '我们昨天去看电影了。然后晚', 4, 'zh'),
    '我们昨天去看电影了。',
  );
  assert.equal(
    cutAt('we saw the film yesterday night. and then we', 'we saw the film yesterday night. and', 4, 'en'),
    'we saw the film yesterday night.',
  );
});
test('nothing is sent while the passes disagree or the end may still change', () => {
  assert.equal(cutAt('我们昨天去看电影了。然后晚上又去', '我们昨天去砍电影了。然后', 4, 'zh'), '');
  assert.equal(cutAt('我们昨天去看电影了。然', '我们昨天去看电影了。', 4, 'zh'), '');
});
test('verb-final languages wait for the sentence, not the comma', () => {
  const s = '昨日は友だちと映画を見たんだけど、それから';
  assert.equal(cutAt(s, s, 4, 'ja'), '');
  const z = '昨天我和朋友一起去看了那个电影，后来我们';
  assert.equal(cutAt(z, z, 4, 'zh'), '昨天我和朋友一起去看了那个电影，');
});
test('numbers are not sentence ends', () => {
  const s = 'it costs 3.50 dollars in the shop over there';
  assert.equal(cutAt(s, s, 5, 'en'), '');
});
test('very long speech without punctuation is still sent ahead', () => {
  const s = '我跟你说那个地方真的特别好玩我们上次去的时候玩了一整天都没有玩够下次一定要带上你一起去才行';
  const c = cutAt(s, s, 10, 'zh');
  assert.ok(c.length > 15 && c.length < s.length - 5, c);
});
test('a pause after "because" is thinking, not finishing', () => {
  for (const t of ['我觉得吧，因为', '然后', 'I was going to but', '行ったんだけど', '그래서'])
    assert.ok(hanging(t), t);
  for (const t of ['我们走吧。', 'See you tomorrow.', '行こう。']) assert.ok(!hanging(t), t);
  // halves of real sentences from a call in Mexican Spanish, and the same in other European languages
  for (const t of [
    'tengo ganas de practicar también el',
    'encuentra en el de',
    'Pero, o sea, el que está hablando es una,',
    'je voulais te parler de',
    'Ich habe mit dem',
    'volevo dirti che',
    'eu queria falar com uma',
  ])
    assert.ok(hanging(t), t);
  for (const t of [
    'ah perfecto',
    'nada más',
    'no lo sé',
    'Danke sehr',
    'mi piace molto',
    '¿y tú?',
    'son dos',
    'Ich bin da',
  ])
    assert.ok(!hanging(t), t);
});
test('scripts nobody here uses are noise', async () => {
  const { strange } = await import('../../src/engine/asr.ts');
  for (const t of ['نعم', 'हाँ', 'γεια']) assert.ok(strange(t), t);
  for (const t of ['贷款，一下。', 'ラーメン', '안녕', 'เออใช่', 'да нет', 'Ça va ?', '我用 Unity', '…', '123'])
    assert.ok(!strange(t), t);
  // but not for those who speak them
  assert.ok(!strange('نعم', ['zh', 'ar']));
  assert.ok(!strange('हाँ', ['hi']));
  assert.ok(strange('हाँ', ['ar']));
});
test('filler, laughter and loops are recognised', () => {
  assert.ok(isFiller('嗯，呃……'));
  assert.ok(isFiller('Um, uh'));
  assert.ok(!isFiller('啊，真的吗'));
  assert.ok(isLaugh('哈哈哈！'));
  assert.ok(isLaugh('ㅋㅋㅋ'));
  assert.ok(!isLaugh('哈哈你真逗'));
  assert.ok(!isLaugh('は'));
  assert.ok(looped('谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢谢'));
  assert.ok(!looped('我觉得这个电影真的非常非常好看，你一定要去看看才行，别错过了'));
});
test('translation output is cleaned and sanity checked', () => {
  assert.equal(cleanOutput('译文：你好', 'hi'), '你好');
  assert.equal(cleanOutput('"Hello there."', '你好啊'), 'Hello there.');
  assert.equal(cleanOutput('Hi\n\n【说明】无', '嗨'), 'Hi');
  assert.ok(plausible('Are you free tonight?', '你晚上有空吗？'));
  assert.ok(!plausible('x '.repeat(200), '你好'));
  assert.ok(!plausible('', '你好'));
  assert.match(buildPrompt('hi', 'ja', { context: [{ who: 'A', text: 'x' }], tone: 'polite' }), /日语/);
  // a real call: a short line came back as a translation of the conversation before it
  const ctx = [
    { who: 'A', text: '到了晚上，那边应该特别安静吧？是不是连车都很少啊？' },
    { who: 'B', text: 'Oh, the streets are so empty.' },
  ];
  const src = 'the shops close very early.';
  assert.ok(leaked('到了晚上，那边会特别安静吧。 是不是车也很少啊？ B：哦，街上好空啊。', src, ctx));
  assert.ok(leaked('那边应该特别安静吧，店关得很早。', src, ctx), 'a stretch of an earlier line');
  assert.ok(!leaked('店关得很早。', src, ctx));
  assert.ok(!leaked('街上好空啊，店关得很早。', 'The streets are so empty, the shops close early.', ctx));
  assert.ok(!leaked('A：好的', 'A: okay', ctx), 'labels the source has');
});
test('resampler is chunk-size independent and keeps length', () => {
  const x = Float32Array.from({ length: 24000 }, (_, i) => Math.sin(i / 7));
  const run = (n: number) => {
    const d = new Down24to16(),
      o: number[] = [];
    for (let i = 0; i < x.length; i += n) o.push(...d.push(x.slice(i, i + n)));
    return o;
  };
  const a = run(480),
    b = run(1111);
  assert.ok(Math.abs(a.length - 16000) < 40);
  for (let i = 0; i < Math.min(a.length, b.length); i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-5);
});
test('greetings use fixed translations, sentences do not', async () => {
  const { phrase } = await import('../../src/shared/phrases.ts');
  assert.equal(phrase('こんばんは。', 'zh'), '晚上好。');
  assert.equal(phrase('晚安！', 'ja'), 'おやすみ。');
  assert.equal(phrase('Hey!', 'ko'), '안녕하세요.');
  assert.equal(phrase('こんばんは、はるとです。', 'zh'), undefined);
});
// A scripted recogniser over a synthetic timeline. `said(t)`: what has been spoken t seconds into the audio it is given.
const drive = async (seg: Segmenter, sec: number, sound = (_t: number) => true) => {
  for (let i = 0; i < sec * 50; i++) {
    seg.push(new Float32Array(480).fill(sound(i / 50) && i % 10 < 8 ? 0.2 : 0.001)); // syllables and the gaps between them
    await new Promise(r => setImmediate(r));
  }
  await seg.flush();
};
const H = (text: string, o: Partial<Heard> = {}): Heard => ({ text, lang: 'zh', conf: 0.95, ...o });
test('pauses produce ordered pieces, speculation is reused, utterances close', async () => {
  let t = 0;
  const pieces: SegPiece[] = [],
    ev: string[] = [],
    calls: HearOpts[] = [];
  const vad = () => {
    t += 0.032;
    return (t > 0.5 && t < 3.5) || (t > 5 && t < 5.8);
  };
  const seg = new Segmenter(
    vad,
    async (_x, o = {}) => {
      calls.push(o);
      return H(t > 4 ? '是的。' : '今天天气真好。');
    },
    {
      piece: p => pieces.push(p),
      speech: (u, a) => ev.push(u + (a ? '+' : '-')),
      tentative: (_u, _s, x) => ev.push('~' + x),
    },
  );
  await drive(seg, 8);
  assert.deepEqual(
    pieces.map(p => [p.uid, p.seq, p.text]),
    [
      [1, 0, '今天天气真好。'],
      [2, 0, '是的。'],
    ],
  );
  assert.deepEqual(ev, ['1+', '~今天天气真好。', '1-', '2+', '~是的。', '2-']);
  const d = pieces[0].audio.length / 24000;
  assert.ok(d > 3 && d < 4, 'audio ' + d);
});
test('a short pause splits a sentence into pieces that lie one after another, the first where the replay mark is', async () => {
  let t = 0;
  const pieces: SegPiece[] = [],
    ev: string[] = [];
  const seg = new Segmenter(
    () => ((t += 0.032), (t > 1 && t < 2.6) || (t > 3.3 && t < 4.6)),
    async () => H(t > 3 ? '明天见。' : '今天天气真好。'),
    { piece: p => pieces.push(p), speech: (u, a) => ev.push(u + (a ? '+' : '-')) },
  );
  await drive(seg, 7);
  // one sentence, two lines: replaying a line must not play the whole sentence
  assert.deepEqual(
    pieces.map(p => [p.uid, p.seq, p.text]),
    [
      [1, 0, '今天天气真好。'],
      [1, 1, '明天见。'],
    ],
  );
  assert.deepEqual(ev, ['1+', '1-']);
  assert.ok(Math.abs(pieces[0].startMs - (1024 - 600)) < 40, 'starts 0.6 s before the voice, like the mark');
  assert.ok(pieces[0].endMs < 3300 && pieces[1].startMs >= pieces[0].endMs && pieces[1].endMs > 4600);
});
test('text already sent is continued, never recognised from a cut-off start', async () => {
  let t = 0;
  const full = '我们昨天去看电影了。然后晚上又去吃了火锅，特别好吃，下次一起去吧。',
    got: string[] = [],
    seen: [string, number][] = [];
  const vad = () => {
    t += 0.032;
    return t > 0.5 && t < 8.5;
  };
  const seg = new Segmenter(
    vad,
    async (x, o = {}) => {
      const sec = x.length / 16000,
        upto = full.slice(0, Math.min(full.length, Math.round((sec / 8) * full.length))),
        p = o.prefix ?? '';
      seen.push([p, sec]);
      assert.ok(upto.startsWith(p) || p.startsWith(upto), p);
      return H(upto.slice(p.length));
    },
    { piece: p => got.push(p.text) },
  );
  await drive(seg, 11);
  assert.ok(got.length >= 2, got.join('|'));
  assert.equal(got.join(''), full, 'no word lost, none said twice');
  const later = seen.filter(([p]) => p);
  assert.ok(
    later.length && later.every(([p, sec]) => sec > (p.length / full.length) * 8 - 0.7),
    'the sound of settled text stays audible',
  );
});
test('a failing recogniser does not block later speech', async () => {
  let t = 0,
    boom = true;
  const got: string[] = [],
    errs: string[] = [];
  const seg = new Segmenter(
    () => {
      t += 0.032;
      return (t > 0.5 && t < 1.2) || (t > 4 && t < 5.5);
    },
    async () => {
      if (t < 3) {
        boom = false;
        throw new Error('boom');
      }
      return H('still here', { lang: 'en' });
    },
    { piece: p => got.push(p.text), error: e => errs.push(e.message) },
  );
  await drive(seg, 8);
  assert.deepEqual(got, ['still here']);
  assert.ok(errs.includes('boom') && !boom);
});
test('a piece that turns out to be filler retracts its captions', async () => {
  let t = 0;
  const log: string[] = [];
  const seg = new Segmenter(
    () => {
      t += 0.032;
      return t > 0.5 && t < 2;
    },
    async () => H('えーと、', { lang: 'ja' }),
    {
      piece: p => log.push('piece ' + p.text),
      partial: (_u, _s, x) => log.push('~' + x),
      dropped: (u, s) => log.push(`drop ${u}:${s}`),
    },
    FAST,
    41,
  );
  await drive(seg, 4);
  assert.equal(log.at(-1), 'drop 42:0');
  assert.ok(!log.some(l => l.startsWith('piece')));
});
test('a short sound the model is unsure about is treated as noise', async () => {
  for (const [conf, n] of [
    [0.4, 0],
    [0.9, 1],
  ] as const) {
    let t = 0;
    const got: string[] = [];
    const seg = new Segmenter(
      () => {
        t += 0.032;
        return t > 0.5 && t < 1.1;
      },
      async () => H('什么？', { conf }),
      { piece: p => got.push(p.text) },
    );
    await drive(seg, 3);
    assert.equal(got.length, n);
  }
});
test('a slow recogniser loses nothing', async () => {
  let t = 0;
  const got: string[] = [];
  const seg = new Segmenter(
    () => {
      t += 0.032;
      return (t > 0.5 && t < 2) || (t > 2.6 && t < 4);
    },
    async (_x, o = {}) => {
      const at = t;
      await new Promise(r => setTimeout(r, 120));
      return H(o.prefix ? '第二句。' : at < 2.5 ? '第一句。' : '第一句。第二句。');
    },
    { piece: p => got.push(p.text) },
  );
  for (let i = 0; i < 350; i++) {
    seg.push(new Float32Array(480).fill(i % 10 < 8 ? 0.2 : 0.001));
    await new Promise(r => setTimeout(r, 2));
  }
  await seg.flush();
  assert.equal(got.join(''), '第一句。第二句。');
});
test('flush publishes an in-flight final and ends the utterance while the stream stays open', async () => {
  let finish!: (r: Heard) => void;
  const result = new Promise<Heard>(r => (finish = r));
  const events: string[] = [];
  const seg = new Segmenter(
    () => true,
    () => result,
    {
      piece: p => events.push(p.text),
      end: () => events.push('end'),
    },
    { ...FAST, partialMs: Infinity },
  );
  seg.push(new Float32Array(24000).fill(0.2));
  const flushed = seg.flush();
  await Promise.resolve();
  assert.deepEqual(events, []);
  finish(H('最后一句。'));
  await flushed;
  assert.deepEqual(events, ['最后一句。', 'end']);
});

test('closing suppresses both a pending final and an already queued final', async () => {
  for (const fail of [false, true]) {
    let finish!: (r: Heard) => void, reject!: (e: Error) => void;
    const result = new Promise<Heard>((r, j) => {
      finish = r;
      reject = j;
    });
    const events: string[] = [];
    let calls = 0,
      signal: AbortSignal | undefined;
    const seg = new Segmenter(
      () => true,
      (_audio, opts) => {
        calls++;
        signal = opts?.signal;
        return result;
      },
      {
        piece: p => events.push(p.text),
        dropped: () => events.push('dropped'),
        error: e => events.push(e.message),
        end: () => events.push('end'),
      },
      { ...FAST, partialMs: Infinity },
    );
    const sound = new Float32Array(24000).fill(0.2);
    seg.push(sound);
    void seg.flush();
    await new Promise(r => setImmediate(r));
    assert.equal(calls, 1);
    seg.push(sound);
    const flushed = seg.flush();
    seg.close();
    if (fail) reject(new Error('late failure'));
    else finish(H('最后一句。'));
    await flushed;
    assert.deepEqual(events, []);
    assert.equal(calls, 1);
    assert.equal(signal?.aborted, true);
  }
});

test('when the language turns out to have changed, the piece is heard again from its start', async () => {
  let t = 0;
  const got: string[] = [];
  const seg = new Segmenter(
    () => {
      t += 0.032;
      return (t > 0.5 && t < 2) || (t > 2.7 && t < 5);
    },
    async (_x, o = {}) =>
      o.prefix
        ? H('乱', { restart: true, conf: 0.3 })
        : t < 2.6
          ? H('第一句。')
          : H('A second one in English.', { lang: 'en' }),
    { piece: p => got.push(p.text + p.lang) },
  );
  await drive(seg, 7);
  assert.deepEqual(got, ['第一句。zh', 'A second one in English.en']);
});
test('silence counts from the last sound, not from when the detector notices', async () => {
  let t = 0;
  const at: number[] = [],
    seg = new Segmenter(
      () => {
        t += 0.032;
        return t > 0.5 && t < 4; // still "speech" a second after the sound has stopped
      },
      async () => H('今天天气真好。'),
      { piece: () => at.push(t), finished: async () => 0.9 },
    );
  await drive(seg, 5, t => t < 3);
  assert.equal(at.length, 1);
  assert.ok(at[0] > 3.15 && at[0] < 3.4, 'sent at ' + at[0]);
});
test('a translation that carries on with the previous answer is made again without the conversation', async () => {
  const t = new Translator(
    () => '',
    () => '',
  );
  const asked: string[] = [];
  // the model's answers in a real call (docs/research/20): the second one repeats the first one's words
  const answers: Record<string, string> = {
    'Right, right. That happens when the bus is late,': '对对。公交晚点的时候就会这样，',
    "and when it rains it's, it's even.": '而且，而且。公交晚点的时候就会这样，下雨的时候更……',
  };
  (t as any).once = async (prompt: string) => {
    asked.push(prompt);
    const src = Object.keys(answers).find(k => prompt.endsWith(k))!;
    return src.startsWith('and') && !prompt.includes('背景信息') ? '下雨的时候更……' : answers[src];
  };
  const context = [{ who: 'A', text: 'Right, right. That happens when the bus is late,' }];
  assert.equal(
    await t.translate('Right, right. That happens when the bus is late,', 'zh', { context: [] }),
    answers['Right, right. That happens when the bus is late,'],
  );
  assert.equal(await t.translate("and when it rains it's, it's even.", 'zh', { context }), '下雨的时候更……');
  assert.equal(asked.length, 3);
  // a sentence that grew is no repetition of itself
  answers['Right, right. That happens when the bus is late, and it rains.'] = '对对。公交晚点的时候就会这样，还下雨。';
  assert.equal(
    await t.translate('Right, right. That happens when the bus is late, and it rains.', 'zh', { context }),
    '对对。公交晚点的时候就会这样，还下雨。',
  );
});

test('a short borrowed word must not force the next Chinese sentence into English', async () => {
  const { Tongues } = await import('../../src/engine/speech.ts');
  const who = new Tongues(['zh']);
  let t = 0;
  const got: string[] = [];
  const seg = new Segmenter(
    () => {
      t += 0.032;
      return (t > 0.5 && t < 2) || (t > 2.7 && t < 5);
    },
    async (_, o = {}) =>
      t < 2.6
        ? H('Okay.', { lang: 'en' })
        : o.lang === 'en'
          ? H('The train has arrived.', { lang: 'en' })
          : H('列车已经到站了。'),
    { piece: p => got.push(`${p.lang}:${p.text}`) },
    FAST,
    0,
    who,
  );
  await drive(seg, 7);
  assert.deepEqual(got, ['zh:Okay.', 'zh:列车已经到站了。']);
});
