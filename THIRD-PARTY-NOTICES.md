# Third-party components

## Shipped inside the installer

| Component | Version | Licence | Source |
|---|---|---|---|
| llama.cpp / ggml (speech recognition and translation servers, Vulkan and CPU back ends; the server is modified: see `native/patch-llama.mjs`) | b13335 | MIT | github.com/ggml-org/llama.cpp |
| qwentts.cpp (voice server, modified: see `native/patch-qwentts.mjs`) | f7e9ad5 | MIT | github.com/ServeurpersoCom/qwentts.cpp |
| audio.cpp / ggml (server for the extra voices, Vulkan) | v0.9.8 | see `resources/native/audio/LICENSE` in the installation | github.com/0xShug0/audio.cpp |
| electron-updater | 6 | MIT | github.com/electron-userland/electron-builder |
| Pronunciation table for Chinese characters, generated with pypinyin | – | MIT | github.com/mozillazg/python-pinyin |
| Silero VAD model | v4/v5 ONNX | MIT | github.com/snakers4/silero-vad |
| Electron, Chromium | 45 | MIT, BSD and others (`LICENSES.chromium.html`) | electronjs.org |
| Mean speaker description, 1024 numbers computed from 89 recordings of FLEURS (Google) | – | CC BY 4.0 | huggingface.co/datasets/google/fleurs |
| C++/WinRT (headers used by our capture program) | Windows SDK 10.0.26100 | MIT | github.com/microsoft/cppwinrt |
| React | 19 | MIT | react.dev |
| nostr-tools, @noble/hashes, @noble/curves, @noble/ciphers | – | Unlicense / MIT | github.com/nbd-wtf/nostr-tools |
| LLVM OpenMP runtime | – | Apache-2.0 with LLVM exception | llvm.org |
| Microsoft Visual C++ runtime | 14.x | Microsoft redistributable terms | microsoft.com |

## Delivered by the browser version

React, nostr-tools, @noble/* and the Silero VAD model, under the licences above. The server uses `ws` (MIT) and nostr-tools. The temporary public address uses Cloudflare's `cloudflared` (Apache-2.0), downloaded onto the server and not distributed.

## Public language knowledge, collected by our server

The server (`server/lexicon`) collects names and word explanations once a day and hands them to the programs as files under `https://justchat.party/k/`. Nothing about users goes into them.

| Source | What | Licence |
|---|---|---|
| [Wikidata](https://www.wikidata.org) | names of games, films, series and anime in several languages | CC0 1.0 |
| [Wiktionary](https://en.wiktionary.org) | senses of words marked as regional, slang or internet slang, with their English glosses | CC BY-SA 4.0; the files carry the source category and are shared under the same licence |
| Steam store | the names under which games are sold in each language (only the names) | facts, used for lookup |

## Models, downloaded after installation

They come from the sites below, or, with consent on both sides, from a friend's computer. Passing them on is redistribution; all of them allow it under the Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0). The files are unmodified copies of the published GGUF conversions.

| Model | Licence | Source |
|---|---|---|
| Qwen3-ASR 1.7B and 0.6B (Alibaba Qwen), GGUF conversion by mradermacher | Apache-2.0 | huggingface.co/Qwen/Qwen3-ASR-1.7B, huggingface.co/mradermacher/Qwen3-ASR-1.7B-GGUF |
| Hy-MT3 1.8B (Tencent Hunyuan) | Apache-2.0 | huggingface.co/tencent/Hy-MT3-1.8B |
| Qwen3-TTS 12Hz 0.6B Base and tokenizer (Alibaba Qwen) | Apache-2.0 | huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base |
| VoxCPM2 (OpenBMB), GGUF conversion by audio-cpp; optional | Apache-2.0 | huggingface.co/openbmb/VoxCPM2, huggingface.co/audio-cpp/audio.cpp-gguf |

## Used only for evaluation during development, never shipped

FLEURS (CC-BY-4.0, Google); MagicData-RAMC (CC BY-NC-ND 4.0, Magic Data); MagicData multi-stream Chinese and Japanese spontaneous conversation (Apache-2.0); ASCEND (CC BY-SA 4.0, HKUST); WenetSpeech test set (CC BY 4.0); RAVDESS (CC BY-NC-SA 4.0, Livingstone & Russo); WeSpeaker ResNet293 speaker model; sherpa-onnx (Apache-2.0), only to check before 0.4.0 that our own speech detector decides the same.
