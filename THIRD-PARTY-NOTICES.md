# Third-party components

## Shipped inside the installer

| Component | Version | Licence | Source |
|---|---|---|---|
| llama.cpp / ggml (speech recognition and translation servers, Vulkan and CPU back ends) | b13335 | MIT | github.com/ggml-org/llama.cpp |
| qwentts.cpp (voice server, modified: see `native/patch-qwentts.mjs`) | f7e9ad5 | MIT | github.com/ServeurpersoCom/qwentts.cpp |
| Pronunciation table for Chinese characters, generated with pypinyin | – | MIT | github.com/mozillazg/python-pinyin |
| sherpa-onnx (voice activity detection runtime, includes ONNX Runtime, MIT) | 2.0.4 | Apache-2.0 | github.com/k2-fsa/sherpa-onnx |
| Silero VAD model | v4/v5 ONNX | MIT | github.com/snakers4/silero-vad |
| Electron, Chromium | 45 | MIT, BSD and others (`LICENSES.chromium.html`) | electronjs.org |
| React | 19 | MIT | react.dev |
| nostr-tools, @noble/hashes, @noble/curves, @noble/ciphers | – | Unlicense / MIT | github.com/nbd-wtf/nostr-tools |
| LLVM OpenMP runtime | – | Apache-2.0 with LLVM exception | llvm.org |
| Microsoft Visual C++ runtime | 14.x | Microsoft redistributable terms | microsoft.com |

## Downloaded by the user from the publisher, not redistributed

| Model | Licence | Source |
|---|---|---|
| Qwen3-ASR 1.7B and 0.6B (Alibaba Qwen), GGUF conversion by mradermacher | Apache-2.0 | huggingface.co/Qwen/Qwen3-ASR-1.7B, huggingface.co/mradermacher/Qwen3-ASR-1.7B-GGUF |
| Hy-MT3 1.8B (Tencent Hunyuan) | Apache-2.0 | huggingface.co/tencent/Hy-MT3-1.8B |
| Qwen3-TTS 12Hz 0.6B Base and tokenizer (Alibaba Qwen) | Apache-2.0 | huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base |

## Used only for evaluation during development, never shipped

FLEURS (CC-BY-4.0, Google); MagicData-RAMC (CC BY-NC-ND 4.0, Magic Data); MagicData multi-stream Chinese and Japanese spontaneous conversation (Apache-2.0); ASCEND (CC BY-SA 4.0, HKUST); WenetSpeech test set (CC BY 4.0); RAVDESS (CC BY-NC-SA 4.0, Livingstone & Russo); WeSpeaker ResNet293 speaker model (via sherpa-onnx).
