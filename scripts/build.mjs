import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
fs.rmSync('dist', { recursive: true, force: true });
const prod = process.argv.includes('--prod');
const common = {
  bundle: true,
  minify: prod,
  sourcemap: prod ? false : 'linked',
  logLevel: 'warning',
  legalComments: 'none',
};
const node = {
  ...common,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron', 'electron-updater'],
  define: { 'import.meta.url': '__jt_url' },
  banner: { js: "const __jt_url=require('url').pathToFileURL(__filename).href;" },
};
await Promise.all([
  build({
    ...common,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    entryPoints: ['src/preload/overlay.ts'],
    outfile: 'dist/overlay.cjs',
  }),
  build({
    ...common,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    entryPoints: ['src/preload/hud.ts'],
    outfile: 'dist/hud.cjs',
  }),
  build({ ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs' }),
  build({ ...node, entryPoints: ['src/engine/host.ts'], outfile: 'dist/engine.cjs' }),
  build({ ...node, entryPoints: ['src/capture/host.ts'], outfile: 'dist/capture.cjs' }),
  build({
    ...common,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    entryPoints: ['src/preload/preload.ts'],
    outfile: 'dist/preload.cjs',
  }),
  build({
    ...common,
    platform: 'browser',
    format: 'esm',
    target: 'chrome138',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': prod ? '"production"' : '"development"' },
    entryPoints: { ui: 'src/renderer/ui.tsx', hud: 'src/hud/hud.tsx' },
    outdir: 'dist',
  }),
]);
fs.copyFileSync('src/renderer/overlay.html', 'dist/overlay.html');
fs.copyFileSync('src/hud/hud.html', 'dist/hud.html');
fs.copyFileSync('src/renderer/index.html', 'dist/index.html');
fs.copyFileSync('resources/logo.svg', 'dist/logo.svg');
fs.cpSync('resources/voices', 'dist/voices', { recursive: true }); // samples of the generic voices (shared/voices.ts)
console.log(
  'built',
  fs
    .readdirSync('dist')
    .map(f => `${f} ${(fs.statSync(path.join('dist', f)).size / 1024) | 0}K`)
    .join('  '),
);
