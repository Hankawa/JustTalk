// The browser version, as plain files in dist-web/. Names contain a hash of the contents, so a server may let browsers keep them forever.
//   node scripts/build-web.mjs [--dev]
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const dev = process.argv.includes('--dev'),
  out = 'dist-web',
  version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
fs.rmSync(out, { recursive: true, force: true });
const r = await build({
  entryPoints: { app: 'src/web/main.tsx' },
  outdir: out,
  entryNames: 'a/[name]-[hash]',
  chunkNames: 'a/[name]-[hash]',
  bundle: true,
  splitting: true,
  minify: !dev,
  sourcemap: dev ? 'linked' : false,
  metafile: true,
  platform: 'browser',
  format: 'esm',
  // the oldest browsers with everything a call needs
  target: ['chrome111', 'edge111', 'firefox121', 'safari17'],
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"', __VERSION__: JSON.stringify(version) },
  logLevel: 'warning',
  legalComments: 'none',
});
const main = Object.entries(r.metafile.outputs).find(([, o]) => o.entryPoint === 'src/web/main.tsx'),
  rel = f => path.posix.relative(out, f.replaceAll('\\', '/'));
fs.writeFileSync(
  path.join(out, 'index.html'),
  fs
    .readFileSync('src/web/index.html', 'utf8')
    .replace('%JS%', rel(main[0]))
    .replace(
      / *<link rel="stylesheet"[^>]*>\n/,
      () => `    <link rel="stylesheet" href="./${rel(main[1].cssBundle)}" />\n`,
    ),
);
// the service worker shows pushes only; it needs two texts of every language, not all of them
const swTexts = Object.fromEntries(
  fs
    .readdirSync('src/renderer/locales')
    .map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join('src/renderer/locales', f), 'utf8'))])
    .map(([l, j]) => [l, { msg: j['n.msg'], call: j['n.call'] }]),
);
await build({
  entryPoints: ['src/web/sw.ts'],
  outfile: path.join(out, 'sw.js'),
  bundle: true,
  minify: !dev,
  platform: 'browser',
  format: 'iife',
  target: ['chrome111', 'edge111', 'firefox121', 'safari17'],
  define: { SW_TEXTS: JSON.stringify(swTexts) },
  logLevel: 'warning',
  legalComments: 'none',
});
fs.copyFileSync('resources/logo.svg', path.join(out, 'logo.svg'));
fs.cpSync('resources/voices', path.join(out, 'voices'), { recursive: true }); // samples of the generic voices
fs.copyFileSync('resources/icon.png', path.join(out, 'icon.png'));
fs.copyFileSync('resources/speed.html', path.join(out, 'speed.html'));
fs.copyFileSync('resources/speed.js', path.join(out, 'speed.js')); // where to download from, measured where people are (research 22)
fs.copyFileSync('resources/silero_vad.onnx', path.join(out, 'vad.onnx'));
// what the page delivers to every browser, with its licences
execFileSync(process.execPath, ['scripts/licenses.mjs'], { stdio: 'ignore' });
fs.writeFileSync(
  path.join(out, 'licenses.txt'),
  ['justchat', 'react', 'nostr-tools', 'noble-hashes', 'noble-curves', 'noble-ciphers', 'silero-vad', 'pypinyin']
    .map(n => `==== ${n}\n\n` + fs.readFileSync(`resources/licenses/${n}.txt`, 'utf8'))
    .join('\n\n'),
);
fs.writeFileSync(
  path.join(out, 'manifest.webmanifest'),
  JSON.stringify({
    name: 'JustChat',
    short_name: 'JustChat',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#f1eff5',
    theme_color: '#f1eff5',
    icons: [
      { src: './icon.png', sizes: '256x256', type: 'image/png' },
      { src: './logo.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  }),
);
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version, built: Date.now() }));
const size = Object.entries(r.metafile.outputs)
  .filter(([f]) => !f.endsWith('.map'))
  .reduce((n, [, o]) => n + o.bytes, 0);
console.log(`dist-web ${version}: ${Math.round(size / 1024)} KB of code and styles`);

// the server as one file that needs nothing but Node 22
await build({
  entryPoints: ['server/main.ts'],
  outfile: 'dist-server/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
  legalComments: 'none',
  external: ['bufferutil', 'utf-8-validate'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
// what collects public language knowledge once a day (server/lexicon)
await build({
  entryPoints: ['server/lexicon/collect.ts'],
  outfile: 'dist-server/lexicon.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
  legalComments: 'none',
});
