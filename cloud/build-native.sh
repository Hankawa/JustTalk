#!/bin/bash
# Builds the two native servers for Linux + CUDA from the same pinned sources and patches as the Windows programs (native/bin/README.md).
# Runs in a function with many cores (modal_app.py::build): the image builder has one, which made this take hours.
set -euo pipefail
SRC=/tmp/src OUT="${OUT:-/opt/jt/native-linux/llama}" ARCH="${CUDA_ARCH:-89}"
mkdir -p "$SRC" "$OUT"
git clone -q --depth 1 --branch b13335 https://github.com/ggml-org/llama.cpp "$SRC/llama.cpp"
node /opt/jt/native/patch-llama.mjs "$SRC/llama.cpp"
cmake -S "$SRC/llama.cpp" -B "$SRC/b-llama" -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES="$ARCH" \
  -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DLLAMA_CURL=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_BUILD_WEBUI=OFF >/dev/null
echo "cores: $(nproc), CUDA architectures: $ARCH"
cmake --build "$SRC/b-llama" --target llama-server -j"$(nproc)" | grep -E "^\[ *[0-9]+%\]" | awk 'NR % 20 == 0'
cp "$SRC/b-llama/bin/llama-server" "$OUT/llama-server.bin"
git clone -q https://github.com/ServeurpersoCom/qwentts.cpp "$SRC/qwentts.cpp"
git -C "$SRC/qwentts.cpp" checkout -q f7e9ad5
node /opt/jt/native/patch-qwentts.mjs "$SRC/qwentts.cpp"
cmake -S "$SRC/qwentts.cpp" -B "$SRC/b-tts" -DCMAKE_BUILD_TYPE=Release -DGGML_SOURCE_DIR="$SRC/llama.cpp/ggml" -DGGML_CUDA=ON \
  -DCMAKE_CUDA_ARCHITECTURES="$ARCH" -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF >/dev/null
cmake --build "$SRC/b-tts" --target tts-server -j"$(nproc)" | grep -E "^\[ *[0-9]+%\]" | awk 'NR % 20 == 0'
cp "$(find "$SRC/b-tts" -type f -name tts-server -perm -u+x | head -1)" "$OUT/tts-server.bin"
rm -rf "$SRC"
cp /opt/jt/cloud/bin/*.exe "$OUT/" && chmod +x "$OUT"/*.exe "$OUT"/*.bin
ls -la "$OUT"
