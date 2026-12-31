// Pinned model files. Hashes are the publishers' own LFS object ids; a download that does not match is discarded.
/** `world`: the extra voice for the languages the first voice model does not speak (LANG[x].world); everybody else never needs it. */
/** `simul`: simultaneous interpretation (experimental, 0.7.8): the prefix translator and the voice that speaks text still arriving, in two variants
 *  (Chinese and English; the other languages). Only those who switch it on download them. */
export type Stage = 'hear' | 'translate' | 'speak' | 'world' | 'simul';
export interface ModelFile {
  id: string;
  stage: Stage;
  file: string;
  /** recognition comes in two sizes: the small one for computers without a suitable graphics card */ lite?: boolean;
  bytes: number;
  sha256: string;
  urls: string[];
  title: string;
  source: string;
  license: string;
}
const at = (file: string, hf: string, ms: string, msFile = file.slice(file.lastIndexOf('/') + 1)) => [
  // Two independent networks: Hugging Face is fast in most of the world, ModelScope in and around China. The copies on ModelScope are byte for byte the
  // same files (found by SHA-256); whoever uploaded them does not matter, because every piece is checked against src/shared/pieces.ts.
  `https://huggingface.co/${hf}/resolve/main/${file}`,
  `https://modelscope.cn/models/${ms}/resolve/master/${msFile}`,
];
/** JustChat's own simultaneous-interpretation weights: published on our server and as assets of a release of the public repository; dual-licensed
 *  (GPL-3.0-or-later with a model permission, or commercial), see src/core/README.md */
const SIMUL_AT = (file: string) => [
  `https://justchat.party/download/${file}`,
  `https://github.com/Hankawa/JustTalk/releases/download/simul-models-1/${file}`,
];
const SIMUL_LICENSE = 'GPL-3.0-or-later (model permission) OR commercial, see src/core/README.md';
const SIMUL_SOURCE = 'github.com/Hankawa/JustTalk/blob/main/src/core/README.md';
export const CATALOG: ModelFile[] = [
  {
    id: 'asr',
    stage: 'hear',
    lite: false,
    file: 'Qwen3-ASR-1.7B.Q4_K_M.gguf',
    bytes: 1282435552,
    sha256: '3893b8926065bbff3da7586d21d8711a9b4fa4fa8f12cd0cefad58e31b2660b6',
    urls: at('Qwen3-ASR-1.7B.Q4_K_M.gguf', 'mradermacher/Qwen3-ASR-1.7B-GGUF', 'daisen/Qwen3-ASR-1.7B-GGUF'),
    title: 'Qwen3-ASR 1.7B',
    source: 'huggingface.co/Qwen/Qwen3-ASR-1.7B',
    license: 'Apache-2.0',
  },
  {
    id: 'asr-audio',
    stage: 'hear',
    lite: false,
    file: 'Qwen3-ASR-1.7B.mmproj-Q8_0.gguf',
    bytes: 355709472,
    sha256: '780b5b48dfbc23c219cc9d3da9fdaccc7da567fa661b3724d19bda50fbcfc8c3',
    urls: at('Qwen3-ASR-1.7B.mmproj-Q8_0.gguf', 'mradermacher/Qwen3-ASR-1.7B-GGUF', 'daisen/Qwen3-ASR-1.7B-GGUF'),
    title: 'Qwen3-ASR 1.7B (audio)',
    source: 'huggingface.co/Qwen/Qwen3-ASR-1.7B',
    license: 'Apache-2.0',
  },
  {
    id: 'asr-lite',
    stage: 'hear',
    lite: true,
    file: 'Qwen3-ASR-0.6B.Q4_K_M.gguf',
    bytes: 484216288,
    sha256: '40d27969c614b4492f330baa41fcc8d00e25264aebbe3f16eaf5e4bd5af35cd5',
    urls: at(
      'Qwen3-ASR-0.6B.Q4_K_M.gguf',
      'mradermacher/Qwen3-ASR-0.6B-GGUF',
      'lightstudio/Qwen3-ASR-0.6B-Q4_K_M-GGUF',
    ),
    title: 'Qwen3-ASR 0.6B',
    source: 'huggingface.co/Qwen/Qwen3-ASR-0.6B',
    license: 'Apache-2.0',
  },
  {
    id: 'asr-lite-audio',
    stage: 'hear',
    lite: true,
    file: 'Qwen3-ASR-0.6B.mmproj-Q8_0.gguf',
    bytes: 214392608,
    sha256: '0138afe958883431cffc177cbb24b2ec2f2f56c2766d2cf7f02157d707b684ad',
    urls: at(
      'Qwen3-ASR-0.6B.mmproj-Q8_0.gguf',
      'mradermacher/Qwen3-ASR-0.6B-GGUF',
      'lightstudio/Qwen3-ASR-0.6B-Q4_K_M-GGUF',
    ),
    title: 'Qwen3-ASR 0.6B (audio)',
    source: 'huggingface.co/Qwen/Qwen3-ASR-0.6B',
    license: 'Apache-2.0',
  },
  {
    id: 'mt',
    stage: 'translate',
    file: 'Hy-MT3-1.8B-Q4_K_M.gguf',
    bytes: 1348432160,
    sha256: 'bae6e591103654ff43ef0de7d1492f6e6df1f955505f6bb2cc52e86fc399a942',
    urls: at('Hy-MT3-1.8B-Q4_K_M.gguf', 'tencent/Hy-MT3-1.8B-GGUF', 'Tencent-Hunyuan/Hy-MT3-1.8B-GGUF'),
    title: 'Tencent Hy-MT3 1.8B',
    source: 'huggingface.co/tencent/Hy-MT3-1.8B',
    license: 'Apache-2.0',
  },
  {
    id: 'tts',
    stage: 'speak',
    file: 'qwen-talker-0.6b-base-Q8_0.gguf',
    bytes: 992615488,
    sha256: 'd54dbaf10591421fa764ed630d764efa717ae40cd959bd48c66d4eb1af226426',
    urls: [
      ...at('qwen-talker-0.6b-base-Q8_0.gguf', 'Serveurperso/Qwen3-TTS-GGUF', 'lechaochao/Qwen3-TTS-GGUF_Q8'),
      'https://modelscope.cn/models/tardigrade4ai/Qwen3-TTS-GGUF/resolve/master/qwen-talker-0.6b-base-Q8_0.gguf',
    ],
    // Q4_K_M never emits end-of-speech when cloning: see docs/research/1-models.md
    title: 'Qwen3-TTS 0.6B',
    source: 'huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base',
    license: 'Apache-2.0',
  },
  {
    id: 'tts-codec',
    stage: 'speak',
    file: 'qwen-tokenizer-12hz-Q8_0.gguf',
    bytes: 291150624,
    sha256: '1883beeed99348fc35e23dd225e9082f93f6f8c109330a33d935baa8acdbfd94',
    urls: [
      ...at('qwen-tokenizer-12hz-Q8_0.gguf', 'Serveurperso/Qwen3-TTS-GGUF', 'lechaochao/Qwen3-TTS-GGUF_Q8'),
      'https://modelscope.cn/models/tardigrade4ai/Qwen3-TTS-GGUF/resolve/master/qwen-tokenizer-12hz-Q8_0.gguf',
    ],
    title: 'Qwen3-TTS codec',
    source: 'huggingface.co/Qwen/Qwen3-TTS-Tokenizer-12Hz',
    license: 'Apache-2.0',
  },
  {
    id: 'tts-world',
    stage: 'world',
    file: 'voxcpm2-q8_0.gguf',
    bytes: 2955007488,
    sha256: '8df1faf274e1bdeedef1fd9ddd6aba6632536f66f2e080991d2352af35ceef72',
    urls: at(
      'VoxCPM2-GGUF/voxcpm2-q8_0.gguf',
      'audio-cpp/audio.cpp-gguf',
      'audio-cpp/audio.cpp-gguf',
      'VoxCPM2-GGUF/voxcpm2-q8_0.gguf',
    ),
    title: 'VoxCPM2',
    source: 'huggingface.co/openbmb/VoxCPM2',
    license: 'Apache-2.0',
  },
  // Simultaneous interpretation (experimental, 0.7.8): JustChat's own weights from the low-latency research, published by the owner for this option
  // under the core technology's dual licence (not Apache-2.0).
  // The two voices are Qwen3-TTS 0.6B Base with the paced adapters folded in (converted and quantised like the first voice model); the
  // translator part is a LoRA adapter on Hy-MT3 1.8B, loaded beside the translation model only while the option is on.
  {
    id: 'simul-mt',
    stage: 'simul',
    file: 'justchat-simul-mt-prefix4.gguf',
    bytes: 38828064,
    sha256: 'f645cb04d9a73abfa75b445fe580b60e64bca0aea3cf35940c642615d6fef4ae',
    urls: SIMUL_AT('justchat-simul-mt-prefix4.gguf'),
    title: 'JustChat prefix translator (Hy-MT3 adapter)',
    source: SIMUL_SOURCE,
    license: SIMUL_LICENSE,
  },
  {
    id: 'simul-voice-zhen',
    stage: 'simul',
    file: 'justchat-simul-voice-zhen-Q8_0.gguf',
    bytes: 992615488,
    sha256: '3112aaf8641fd7c7d459769b45c8401339c223c026b9b9ac2b5701d50956020f',
    urls: SIMUL_AT('justchat-simul-voice-zhen-Q8_0.gguf'),
    title: 'JustChat paced voice (Chinese, English)',
    source: SIMUL_SOURCE,
    license: SIMUL_LICENSE,
  },
  {
    id: 'simul-voice-ml',
    stage: 'simul',
    file: 'justchat-simul-voice-ml-Q8_0.gguf',
    bytes: 992615488,
    sha256: '4578c626f8a12aba477a80a4ae7d5f14508611deae106401ec0ebfc0fc725dc8',
    urls: SIMUL_AT('justchat-simul-voice-ml-Q8_0.gguf'),
    title: 'JustChat paced voice (eight languages)',
    source: SIMUL_SOURCE,
    license: SIMUL_LICENSE,
  },
];
export type PackId = 'full' | 'captions';
export interface Pack {
  id: PackId;
  stages: Stage[];
  minRamGB: number;
}
export const PACKS: Pack[] = [
  { id: 'full', stages: ['hear', 'translate', 'speak'], minRamGB: 12 },
  { id: 'captions', stages: ['hear', 'translate'], minRamGB: 8 },
];
export const filesFor = (stages: Stage[], lite = false) =>
  CATALOG.filter(m => stages.includes(m.stage) && (m.lite === undefined || m.lite === lite));
export const packBytes = (p: Pack, lite = false) => filesFor(p.stages, lite).reduce((n, m) => n + m.bytes, 0);
/** Files of earlier versions that nothing uses any more; removed once their replacement is in place. */
export const RETIRED = ['sensevoice-small-q8.gguf', 'cohere-transcribe-2.0-nano-q8_0.gguf'];
