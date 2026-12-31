# JustChat core technology

Everything in this folder, the paced-text patch of the voice server (`native/core/`) and JustChat's own model weights listed below is
**not** under the project's Apache-2.0 licence. It is dual-licensed by its copyright holder, Hankawa:

- **GPL-3.0-or-later** ([LICENSE](LICENSE)): free for individuals, research, open-source projects and any product, commercial or not, that is
  distributed under the GPL's terms (with its source).
- **A commercial licence** for use in closed-source products or services that do not want the GPL's obligations. Ask Hankawa through the project
  ([github.com/Hankawa/JustChat](https://github.com/Hankawa/JustChat)).

The rest of JustChat (the desktop program, the browser version, the protocol, the server) stays Apache-2.0. The desktop program as distributed
contains this folder, so the program as a whole is conveyed under the GPL as well; leaving this folder out gives a program that is entirely
Apache-2.0.

## What is here

| Part | Where | Licence |
|---|---|---|
| Simultaneous interpretation (when to translate a prefix, what to commit, when the voice starts, how it is paced and ended) | `src/core/simul.ts` | GPL-3.0-or-later OR commercial |
| Paced text in the voice server (text that keeps arriving while the voice speaks) | `native/core/patch-paced.mjs`, applied to qwentts.cpp (MIT) | GPL-3.0-or-later OR commercial; qwentts.cpp keeps its MIT licence |
| Paced voice, Chinese and English (`justchat-simul-voice-zhen-Q8_0.gguf`) | downloaded by the program | GPL-3.0-or-later with the model permission below, OR commercial |
| Paced voice, eight languages (`justchat-simul-voice-ml-Q8_0.gguf`) | downloaded by the program | same |
| Prefix translator, LoRA adapter for Hy-MT3 1.8B (`justchat-simul-mt-prefix4.gguf`) | downloaded by the program | same |

Not licensed and not published: the training code, the training data and its generation, the evaluation sets and judges.

## Model weights: additional permission (GPL-3.0 section 7)

For the three model files above, Hankawa grants this additional permission: the model file itself is its "Corresponding Source" and the
"preferred form of the work for making modifications to it". Whoever conveys the file, changed or not (for example a friend passing it on
inside JustChat), does not have to provide training data, training code or anything else beyond the file, this licence and these notices.
Everything else in the GPL applies: a program that includes or loads the weights and is distributed must be distributed under the GPL with its
source, unless a commercial licence covers it.

The weights are derived works of models under Apache-2.0, whose notices are kept:

- The paced voices: Qwen3-TTS-12Hz-0.6B-Base, © Alibaba Cloud (Qwen team), Apache-2.0, with adapters trained by Hankawa and folded in; texts and
  reference voices from FLEURS (Google, CC BY 4.0).
- The prefix translator: a LoRA adapter for Tencent Hy-MT3 1.8B, © Tencent, Apache-2.0; trained on translations derived from Hy-MT3 7B,
  dialogues generated with DeepSeek (whose terms allow training on outputs) and Tatoeba (CC BY 2.0 FR).
