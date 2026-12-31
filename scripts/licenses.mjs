// Puts the licence texts that have to travel with the program into resources/licenses: the full Apache-2.0 text once, and every MIT notice with its
// copyright line. Sources are the files that came with each part; nothing is fetched. electron-builder copies the folder into the installation.
//   node scripts/licenses.mjs
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'resources/licenses',
  read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'),
  have = f => fs.existsSync(f);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
// the plain Apache text, as published inside audio.cpp's own licence file (which starts with its copyright line)
const audio = read('resources/native/audio/LICENSE'),
  apache = audio.slice(audio.indexOf('Licensed under') >= 0 ? 0 : 0);
fs.writeFileSync(path.join(OUT, 'audio.cpp.txt'), audio);
const MIT = holder => `Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to
deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
`;
const copies = {
  'llama.cpp.txt': '.lab/src/llama.cpp/LICENSE',
  'qwentts.cpp.txt': '.lab/src/qwentts.cpp/LICENSE',
  'react.txt': 'node_modules/react/LICENSE',
  'nostr-tools.txt': 'node_modules/nostr-tools/LICENSE',
  'noble-hashes.txt': 'node_modules/@noble/hashes/LICENSE',
  'noble-curves.txt': 'node_modules/@noble/curves/LICENSE',
  'noble-ciphers.txt': 'node_modules/@noble/ciphers/LICENSE',
  'electron-updater.txt': 'node_modules/electron-updater/LICENSE',
  'electron.txt': 'node_modules/electron/dist/LICENSE',
};
const missing = [];
for (const [to, from] of Object.entries(copies))
  if (have(from)) fs.writeFileSync(path.join(OUT, to), read(from));
  else missing.push(from);
// parts whose licence file is not on this computer; the copyright lines were read from the published files (docs/research/12-release.md)
fs.writeFileSync(path.join(OUT, 'silero-vad.txt'), MIT('2020-present Silero Team'));
// the table of Chinese pronunciations in src/shared was generated with pypinyin
fs.writeFileSync(path.join(OUT, 'pypinyin.txt'), MIT('2016 mozillazg, 闲耘 <hotoo.cn@gmail.com>'));
fs.writeFileSync(path.join(OUT, 'justchat.txt'), read('NOTICE') + '\n\n' + read('LICENSE'));
// JustChat's core technology (simultaneous interpretation, the paced voice server patch, our own weights): GPL-3.0-or-later or commercial
fs.writeFileSync(path.join(OUT, 'justchat-core.txt'), read('src/core/README.md') + '\n\n' + read('src/core/LICENSE'));
// models are not part of the installation; their licence travels with this note and is shown before they are downloaded
fs.writeFileSync(
  path.join(OUT, 'models.txt'),
  `The AI models are downloaded after installation and are not part of this program. All of them are published under the Apache License 2.0, whose
full text is in justchat.txt (after the notice):
  Qwen3-ASR 1.7B and 0.6B, Qwen3-TTS 12Hz 0.6B Base and its tokenizer: Alibaba Qwen
  Hy-MT3 1.8B: Tencent ("Tencent Hy-MT3 is licensed under Apache-2.0" and adds no restrictions)
  VoxCPM2: OpenBMB. Its model card forbids impersonation, fraud and disinformation and asks that generated speech is labelled as such.
The GGUF conversions by mradermacher and audio-cpp keep the licences of the models they were made from.
Only for "low latency on this computer": JustChat's own paced voices and prefix translator, made by Hankawa from Qwen3-TTS and Hy-MT3, are
dual-licensed, GPL-3.0-or-later (with the permission that each model file is its own source) or a commercial licence: see justchat-core.txt.
`,
);
void apache;
console.log(
  `licences in ${OUT}: ${fs.readdirSync(OUT).length} files${missing.length ? `; missing: ${missing.join(', ')}` : ''}`,
);
if (missing.length) process.exit(1);
