# Prebuilt programs

Built from source by the scripts in `native/`, kept here so that a checkout can be packaged without a compiler.

| File | Built from | Licence |
|---|---|---|
| `llama/*` | llama.cpp b13335 with `native/patch-llama.mjs` (`native/build-llama.ps1`) | MIT, [licenses/llama.cpp.txt](licenses/llama.cpp.txt) |
| `tts-server.exe` | qwentts.cpp f7e9ad5 with `native/patch-qwentts.mjs` and `native/core/patch-paced.mjs` (`native/build-tts.ps1`) | qwentts.cpp: MIT, [licenses/qwentts.cpp.txt](licenses/qwentts.cpp.txt); the paced text (0.7.8): GPL-3.0-or-later or commercial, [src/core/README.md](../../src/core/README.md), so the program as built is conveyed under GPL-3.0-or-later |
| `capture.exe` | `native/capture` (`native/build-capture.ps1`), uses C++/WinRT headers (MIT) | Apache-2.0, this project |

`resources/silero_vad.onnx` is the Silero VAD model (MIT, © 2020-present Silero Team). All other components and the models are listed in [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
