// How translations sound in a real call: the private evaluation set from real calls (.lab/mteval/set.json, built by .lab/mteval/build.cjs) through
// one translation model and one way of asking it. Writes .lab/mteval/out/<name>.json: every output and how long it took. Judged afterwards
// (docs/research/23-how-it-sounds.md). Real conversations stay on this computer.
//   node test/engine/mtstyle.ts <name> <model .gguf> <variant> [gpu=0]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, LAB, sleep } from './harness.ts';
import { buildPrompt, cleanOutput } from '../../src/engine/mt.ts';
import { LANG, speechUnits, type Lang } from '../../src/shared/langs.ts';

const [name, model, variant = 'now', gpu = '0'] = process.argv.slice(2);
if (!name || !model) throw new Error('usage: mtstyle.ts <name> <model> <variant>');
const set = JSON.parse(fs.readFileSync(path.join(LAB, 'mteval', process.env.SET ?? 'set.json'), 'utf8')) as {
  id: string;
  from: Lang;
  to: Lang;
  text: string;
  context: { who: string; text: string }[];
}[];
const port = 18000 + Math.floor(Math.random() * 2000);
const server = spawn(
  path.join(ROOT, 'resources/native/llama/llama-server.exe'),
  [
    '-m',
    path.resolve(model),
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '-c',
    '4096',
    '-np',
    '1',
    '-b',
    '1024',
    '-ub',
    '256',
    '--no-webui',
    ...(process.env.LORA ? ['--lora', path.resolve(process.env.LORA)] : []),
    ...(gpu === 'cpu'
      ? ['-ngl', '0', '--device', 'none', '-t', process.env.THREADS ?? '8']
      : ['-ngl', '99', '--device', `Vulkan${gpu}`]),
  ],
  {
    cwd: path.join(ROOT, 'resources/native/llama'),
    stdio: 'ignore',
    env: { ...process.env, GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM: '1' }, // AGENTS.md: keep the weights in graphics memory
  },
);
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 240; i++) {
  if (
    await fetch(base + '/health').then(
      r => r.ok,
      () => false,
    )
  )
    break;
  await sleep(500);
}
/** the conversation before, as the app gives it: other people's turns only for short lines (src/net/interpreter.ts) */
const context = (x: (typeof set)[number]) => {
  if (speechUnits(x.text) >= 13) return [];
  const ids = [...new Set(x.context.map(c => c.who))];
  return x.context.map(c => ({ who: String.fromCharCode(65 + ids.indexOf(c.who)), text: c.text }));
};
const conv = (c: { who: string; text: string }[]) => c.map(t => `${t.who}：${t.text}`).join('\n');
/** what is asked: the app's way, and ways the model card describes (style, personalization) */
const STYLE =
  '朋友之间的实时语音聊天。译文要像说话人自己用目标语言跟朋友聊天：保持原话的语气、情绪强度、礼貌程度和随意程度，口头禅、俚语、脏话、玩笑和自嘲都用目标语言里同样效果的说法；原话正式就正式，原话生硬就生硬；不要书面化，不要添加或删减意思';
const ask = (x: (typeof set)[number]): string => {
  const to = LANG[x.to].zh,
    c = context(x);
  switch (variant) {
    case 'now':
      return buildPrompt(x.text, x.to, { context: c });
    case 'guard': {
      // the app's prompt plus one register guard (no upgrade, no downgrade)
      const g = '语气、强度和正式程度都和原话一致，不要更正式、更礼貌、更粗俗或更平淡，';
      const p = buildPrompt(x.text, x.to, { context: c });
      return p.includes('保持口语化和说话人的语气，')
        ? p.replace('保持口语化和说话人的语气，', '保持口语化和说话人的语气，' + g)
        : p.replace('注意只需要输出', g + '注意只需要输出');
    }
    case 'style':
      return `请将以下文本翻译为${to}。\n注意翻译的风格要严格符合【${STYLE}】\n\n${x.text}`;
    case 'persona':
      return `【待翻译文本】\n${x.text}\n\n【翻译任务】\n${[
        ...(c.length ? [`这句话之前的对话（只用来理解语境，不要翻译）：\n${conv(c)}`] : []),
        '这是朋友之间的实时语音聊天，原文是说话人的口语，可能有口头禅、俚语、脏话和玩笑',
        '保持原话的语气、情绪强度、礼貌程度和人际距离：随意的译得随意，正式或生硬的照样正式或生硬，不要书面化，也不要变得更礼貌或更粗鲁',
        '用目标语言母语者跟朋友聊天时真会说的话，玩笑、自嘲、夸张和俚语要译出同样的效果，不要按字面直译',
        '不要添加、删减或改变意思，只输出译文',
        `将【待翻译文本】翻译为${to}。`,
      ]
        .map((t, i) => `${i + 1}、${t}`)
        .join('\n')}`;
    case 'act':
      // Suratify's register guard (docs/research/23): the same act at the same register, nothing upgraded or downgraded
      return `【待翻译文本】\n${x.text}\n\n【翻译任务】\n${[
        ...(c.length ? [`这句话之前的对话（只用来理解语境，不要翻译）：\n${conv(c)}`] : []),
        '这是朋友之间实时语音聊天里的一句话，来自语音识别',
        '先弄清这句话在做什么（夸奖、调侃、吐槽、惊叹、提问、道谢、告别……）和语气有多强，再用目标语言母语者在同样场合做同一件事时真会说的话来说',
        '语域和原文一致：随意的就随意，正式或生硬的就保持正式或生硬；不要比原文更粗俗、更礼貌、更夸张或更平淡，原文没有脏话就不要加',
        '不要逐字直译，不要添加或删减意思，只输出译文',
        `将【待翻译文本】翻译为${to}。`,
      ]
        .map((t, i) => `${i + 1}、${t}`)
        .join('\n')}`;
    default:
      throw new Error('variant? ' + variant);
  }
};
const sampling =
  process.env.SAMPLE === 'card' ? { temperature: 0.7, top_p: 0.6, top_k: 20 } : { temperature: 0, top_k: 1 };
const out: Record<string, { out: string; ms: number; inTok?: number; outTok?: number }> = {};
// warm up, then every line once, the way the app asks
await fetch(base + '/v1/chat/completions', {
  method: 'POST',
  body: JSON.stringify({
    messages: [{ role: 'user', content: '将以下文本翻译为英语，注意只需要输出翻译后的结果，不要额外解释：\n\n你好' }],
    max_tokens: 20,
  }),
});
for (const x of set) {
  const t0 = performance.now(),
    r = await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        messages: [{ role: 'user', content: ask(x) }],
        ...sampling,
        repeat_penalty: 1.05,
        max_tokens: Math.ceil(40 + speechUnits(x.text) * 4),
        cache_prompt: true,
      }),
    }).then(r => r.json());
  out[x.id] = {
    out: cleanOutput(r.choices?.[0]?.message?.content ?? '', x.text),
    ms: Math.round(performance.now() - t0),
    inTok: r.usage?.prompt_tokens,
    outTok: r.usage?.completion_tokens,
  };
}
server.kill();
fs.mkdirSync(path.join(LAB, 'mteval/out'), { recursive: true });
fs.writeFileSync(path.join(LAB, 'mteval/out', name + '.json'), JSON.stringify(out, null, 1));
const ms = Object.values(out)
  .map(o => o.ms)
  .sort((a, b) => a - b);
console.log(
  name,
  variant,
  Object.keys(out).length,
  'lines, median',
  ms[ms.length >> 1],
  'ms, p90',
  ms[Math.floor(ms.length * 0.9)],
  'ms',
);
process.exit(0);
