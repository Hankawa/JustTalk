// Collects experiment audio into demo/samples/index.html for listening side by side. Local only: RAVDESS-derived clips are non-commercial.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const O = '.lab/out',
  D = 'demo/samples';
fs.rmSync(D, { recursive: true, force: true });
fs.mkdirSync(D, { recursive: true });
let n = 0;
const add = f => {
  if (!fs.existsSync(f)) return '';
  const o = `${++n}.mp3`;
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-i',
    f,
    '-ac',
    '1',
    '-af',
    'loudnorm=I=-18:TP=-2',
    '-ar',
    '24000',
    '-b:a',
    '64k',
    path.join(D, o),
  ]);
  return `<audio controls preload="none" src="${o}"></audio>`;
};
const N = { zh: '中文', ja: '日语', ko: '韩语', en: '英语' },
  T = {
    zh: '昨天我去看了那个电影，真的很好看。',
    ja: '昨日その映画を見に行ったけど、本当に面白かったよ。',
    ko: '어제 그 영화 보러 갔는데 정말 재미있었어.',
    en: 'I went to see that movie yesterday, it was really good.',
  };
const rows = [
  ['jaf', 'zh'],
  ['enm', 'zh'],
  ['kof', 'zh'],
  ['zhf', 'ja'],
  ['zhm', 'ko'],
  ['zhf', 'en'],
]
  .map(
    ([v, l]) =>
      `<tr><th>${N[v.slice(0, 2)]}${v[2] === 'f' ? '女声' : '男声'} → ${N[l]}<small lang="${l}">${T[l]}</small></th>${[`${O}/anchor/${v}.wav`, `${O}/qtts/xvec_${v}_to_${l}_2.wav`, `${O}/anchor/out_${v}_to_${l}_2.wav`, `${O}/qtts/icl_${v}_to_${l}_2.wav`, `${O}/big/cosyvoice3_${v}_${l}_1.wav`, `${O}/big/voxcpm2_${v}_${l}_1.wav`].map(f => `<td>${add(f) || '<i>无</i>'}</td>`).join('')}</tr>`,
  )
  .join('');
const E = { happy: '高兴', sad: '悲伤', angry: '愤怒', fearful: '恐惧', neutral: '平静' };
const actors = [
  ...new Set(
    fs
      .readdirSync(`${O}/emotion`)
      .map(f => f.match(/^(\d+)-neutral\.wav$/)?.[1])
      .filter(Boolean),
  ),
].slice(0, 2);
const emo = actors
  .flatMap(a =>
    Object.keys(E).map(
      e =>
        `<tr><th>演员 ${a}，${E[e]}</th>${[`${O}/emotion/${a}-${e}.wav`, `${O}/emotion/${a}-${e}-zh-static.wav`, `${O}/emotion/${a}-${e}-zh-dyn.wav`, `${O}/emotion/${a}-${e}-zh-xcur.wav`].map(f => `<td>${add(f) || '<i>无</i>'}</td>`).join('')}</tr>`,
    ),
  )
  .join('');
fs.writeFileSync(
  path.join(D, 'index.html'),
  `<!doctype html><html lang="zh"><meta charset="utf-8"><title>JustTalk 音色与情绪对比</title><style>body{font:15px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif;color:#17262b;background:#f3f6f6;margin:40px auto;max-width:1320px;padding:0 24px}h1{font-size:26px}h2{font-size:19px;margin-top:44px}p{max-width:68ch;color:#55696f}table{border-collapse:collapse;width:100%}th,td{padding:9px 10px;border-bottom:1px solid #cdd7d9;text-align:left;font-weight:500;vertical-align:middle}thead th{font-size:13px;color:#55696f}th small{display:block;color:#55696f;font-weight:400}audio{width:176px;height:34px}.pick{background:#e2ebe6}i{color:#93a6ab}div{overflow-x:auto}</style><h1>同一个人，换一种语言</h1><p>左边是真人原声（说的是另一句话），右边各列是不同方案让这个人说出目标语言。绿色底是 JustTalk 采用的方案。评分见 docs/research/1-models.md。</p><div><table><thead><tr><th>方向</th><th>真人原声</th><th class="pick">仅声纹（采用）</th><th>语言锚点</th><th>外语录音作参考</th><th>CosyVoice3</th><th>VoxCPM2</th></tr></thead>${rows.replaceAll(/(<\/th><td>.*?<\/td>)<td>/g, '$1<td class="pick">')}</table></div><h2>情绪能不能带过去</h2><p>演员用英语说 “Kids are talking by the door” 或 “Dogs are sitting by the door”，译成中文。固定声纹每次都一样平；逐句声纹会跟着原话变。JustTalk 平静时以固定声纹为主，情绪越强越接近最右一列。</p><div><table><thead><tr><th></th><th>英语原声</th><th>固定声纹</th><th>锚点 + 逐句声纹</th><th class="pick">只用逐句声纹</th></tr></thead>${emo}</table></div><p>语音来源：FLEURS（Google，CC-BY-4.0）；RAVDESS（Livingstone 与 Russo，CC BY-NC-SA 4.0，仅供非商业使用，请勿随产品分发）。</p></html>`,
);
console.log(n, 'clips ->', D);
