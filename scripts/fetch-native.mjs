// Assembles resources/native from pinned upstream releases plus our patched TTS server.
//   node scripts/fetch-native.mjs [--build-tts] [--build-llama] [--build-capture]
// --build-tts rebuilds tts-server.exe from source (needs Visual Studio C++ and git); otherwise native/bin/tts-server.exe is used.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  CACHE = path.join(ROOT, '.lab/dl'),
  OUT = path.join(ROOT, 'resources/native');
fs.mkdirSync(CACHE, { recursive: true });
const PINS = {
  llama: {
    tag: 'b13335',
    file: 'llama-vulkan.zip',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13335/llama-b13335-bin-win-vulkan-x64.zip',
    sha256: 'fa8d292503cb37e6962828649550eeef45418c5ebb31a8503a1fef11199174cf',
  },
  audio: {
    tag: 'v0.9.8',
    file: 'audio-vulkan.zip',
    url: 'https://github.com/0xShug0/audio.cpp/releases/download/v0.9.8/audio-v0.9.8-bin-windows-x64-vulkan.zip',
    sha256: 'e070fedd88dd7c109d2782aa0e74f8f4b186034cf9528c1aed712f0a833a5624',
  },
};
const QWENTTS = 'f7e9ad5';
const SERVER = ['llama-server.exe', 'llama-server-impl.dll', 'llama.dll', 'llama-common.dll', 'mtmd.dll'];
for (const p of Object.values(PINS)) {
  const f = path.join(CACHE, p.file);
  if (!fs.existsSync(f)) {
    console.log('download', p.url);
    fs.writeFileSync(f, Buffer.from(await (await fetch(p.url)).arrayBuffer()));
  }
  const h = createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  if (h !== p.sha256) throw new Error(`${p.file}: sha256 ${h} != ${p.sha256}`);
}
const unzip = (z, d) => {
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-xf', z, '-C', d]);
};
const tmp = path.join(ROOT, '.lab/stage');
unzip(path.join(CACHE, PINS.llama.file), path.join(tmp, 'llama'));
unzip(path.join(CACHE, PINS.audio.file), path.join(tmp, 'audio'));
fs.rmSync(OUT, { recursive: true, force: true });
const copy = (from, to, keep) => {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from))
    if (keep(f)) fs.cpSync(path.join(from, f), path.join(to, f), { recursive: true });
};
copy(path.join(tmp, 'llama'), path.join(OUT, 'llama'), f =>
  /^(llama-server(-impl)?\.(exe|dll)|llama(-common)?\.dll|mtmd\.dll|libomp\.dll|ggml(-base|-vulkan|-cpu-.*)?\.dll|LICENSE.*)$/.test(
    f,
  ),
);
// The second voice model (Indonesian, Thai, Vietnamese) runs in audio.cpp.
copy(path.join(tmp, 'audio'), path.join(OUT, 'audio'), f => /^(audiocpp_server\.exe|LICENSE.*|.*140.*\.dll)$/.test(f));
fs.mkdirSync(path.join(OUT, 'audio/model_specs'));
fs.copyFileSync(path.join(tmp, 'audio/model_specs/voxcpm2.json'), path.join(OUT, 'audio/model_specs/voxcpm2.json'));
// The other servers need the same Visual C++ runtime, which that release brings along.
copy(path.join(tmp, 'audio'), path.join(OUT, 'llama'), f => /^(msvcp|vcruntime)140.*\.dll$/.test(f));
// Our build of the llama.cpp server: the same version plus native/patch-llama.mjs. The ggml libraries stay those of the official release.
const server = path.join(ROOT, 'native/bin/llama');
if (process.argv.includes('--build-llama')) {
  const src = path.join(ROOT, '.lab/src'),
    to = path.join(src, 'llama-jt');
  fs.mkdirSync(src, { recursive: true });
  fs.rmSync(to, { recursive: true, force: true });
  execFileSync(
    'git',
    ['clone', '--depth', '1', '--branch', PINS.llama.tag, 'https://github.com/ggml-org/llama.cpp.git', to],
    { stdio: 'inherit' },
  );
  execFileSync(process.execPath, [path.join(ROOT, 'native/patch-llama.mjs'), to], { stdio: 'inherit' });
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'native/build-llama.ps1'), src],
    { stdio: 'inherit' },
  );
  for (const f of SERVER) fs.copyFileSync(path.join(src, 'build-llama/bin', f), path.join(server, f));
}
if (!SERVER.every(f => fs.existsSync(path.join(server, f))))
  throw new Error(
    'native/bin/llama is missing: run "node scripts/fetch-native.mjs --build-llama" (needs Visual Studio C++)',
  );
copy(server, path.join(OUT, 'llama'), f => SERVER.includes(f));
const bin = path.join(ROOT, 'native/bin/tts-server.exe');
if (process.argv.includes('--build-tts')) {
  const src = path.join(ROOT, '.lab/src');
  fs.mkdirSync(src, { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: src, stdio: 'inherit' });
  if (!fs.existsSync(path.join(src, 'qwentts.cpp'))) {
    git('clone', 'https://github.com/ServeurpersoCom/qwentts.cpp.git');
    execFileSync('git', ['checkout', QWENTTS], { cwd: path.join(src, 'qwentts.cpp') });
  }
  if (!fs.existsSync(path.join(src, 'llama.cpp')))
    git('clone', '--depth', '1', '--branch', PINS.llama.tag, 'https://github.com/ggml-org/llama.cpp.git');
  execFileSync(process.execPath, [path.join(ROOT, 'native/patch-qwentts.mjs'), path.join(src, 'qwentts.cpp')], {
    stdio: 'inherit',
  });
  // paced text (0.7.8): JustChat core technology, GPL-3.0-or-later OR commercial (src/core/README.md)
  execFileSync(process.execPath, [path.join(ROOT, 'native/core/patch-paced.mjs'), path.join(src, 'qwentts.cpp')], {
    stdio: 'inherit',
  });
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'native/build-tts.ps1'), src],
    { stdio: 'inherit' },
  );
  fs.mkdirSync(path.dirname(bin), { recursive: true });
  fs.copyFileSync(path.join(src, 'build-qtts/tts-server.exe'), bin);
}
fs.copyFileSync(bin, path.join(OUT, 'llama/tts-server.exe'));
if (process.argv.includes('--build-capture'))
  execFileSync(
    'powershell',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'native/build-capture.ps1')],
    { stdio: 'inherit' },
  );
fs.copyFileSync(path.join(ROOT, 'native/bin/capture.exe'), path.join(OUT, 'capture.exe'));
fs.writeFileSync(
  path.join(OUT, 'versions.json'),
  JSON.stringify(
    { llama: PINS.llama.tag + '+justtalk', audio: PINS.audio.tag, qwentts: QWENTTS + '+justtalk' },
    null,
    1,
  ),
);
const size = d =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log('native runtime', (size(OUT) / 1e6).toFixed(0), 'MB in', OUT);
