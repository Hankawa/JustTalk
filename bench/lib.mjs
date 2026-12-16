// Shared helpers for JustTalk model experiments. Drives the same native runtimes the app ships.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as hreq } from './http.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LAB = path.join(ROOT, '.lab');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const M = p => path.join(LAB, 'models', p).replaceAll('\\', '/');

export async function waitHttp(url, proc, ms = 180000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (proc.exitCode !== null) throw new Error('process exited ' + proc.exitCode);
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error('timeout ' + url);
}
export async function audioServer({ backend, models, port = 18080, threads = 8, args = [], lazy = false }) {
  const cfgFile = path.join(LAB, `server-${port}.json`);
  fs.writeFileSync(
    cfgFile,
    JSON.stringify(
      { host: '127.0.0.1', port, backend, threads, lazy_load: lazy, max_loaded_models: 0, models },
      null,
      1,
    ),
  );
  const dir = path.join(LAB, 'rt', 'audiocpp-' + backend);
  const log = fs.openSync(path.join(LAB, `server-${port}.log`), 'w');
  const p = spawn(path.join(dir, 'audiocpp_server.exe'), ['--config', cfgFile, '--no-ui', ...args], {
    cwd: dir,
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  p.on('exit', (c, s) => {
    if (!p.killedByUs) console.log('!! server exited', port, 'code', c, 'signal', s);
  });
  await waitHttp(`http://127.0.0.1:${port}/health`, p);
  return {
    proc: p,
    port,
    base: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise(r => {
        p.killedByUs = true;
        p.once('exit', r);
        p.kill();
      }),
  };
}
export async function llamaServer({ backend, model, port = 18090, threads = 8, args = [] }) {
  const dir = path.join(LAB, 'rt', 'llama-' + backend);
  const log = fs.openSync(path.join(LAB, `llama-${port}.log`), 'w');
  const p = spawn(
    path.join(dir, 'llama-server.exe'),
    [
      '-m',
      model,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '-c',
      '4096',
      '-np',
      '1',
      '-t',
      String(threads),
      '-ngl',
      backend === 'cpu' ? '0' : '99',
      ...args,
    ],
    { cwd: dir, stdio: ['ignore', log, log], windowsHide: true },
  );
  p.on('exit', (c, s) => {
    if (!p.killedByUs) console.log('!! server exited', port, 'code', c, 'signal', s);
  });
  await waitHttp(`http://127.0.0.1:${port}/health`, p);
  return {
    proc: p,
    port,
    base: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise(r => {
        p.killedByUs = true;
        p.once('exit', r);
        p.kill();
      }),
  };
}
export function fleurs(lang, n, skip = 0) {
  const dir = path.join(LAB, 'data', 'fleurs');
  return fs
    .readFileSync(path.join(dir, lang + '.tsv'), 'utf8')
    .trim()
    .split('\n')
    .slice(skip, skip + n)
    .map(l => {
      const [id, file, raw, norm, , samples, gender] = l.split('\t');
      return { id: +id, file: path.join(dir, lang, 'dev', file), raw, norm, dur: +samples / 16000, gender };
    });
}
const CJK = /[぀-ヿ㐀-鿿가-힯]/;
export function units(s, lang) {
  s = s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, lang === 'en' ? ' ' : '');
  return lang === 'en' ? s.split(/\s+/).filter(Boolean) : [...s.replace(/\s+/g, '')];
}
export function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export const quant = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN;
};
export const mean = xs => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
export function gpuMem() {
  try {
    return +execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString().trim();
  } catch {
    return NaN;
  }
}
export function rssMB(pid) {
  try {
    return Math.round(
      +execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).WorkingSet64`])
        .toString()
        .trim() / 1e6,
    );
  } catch {
    return NaN;
  }
}
export function wavPcm16(f32, rate) {
  const b = Buffer.alloc(44 + f32.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + f32.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(f32.length * 2, 40);
  for (let i = 0; i < f32.length; i++)
    b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767))), 44 + i * 2);
  return b;
}
export function decodeAudio(file, rate = 16000) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], {
    maxBuffer: 1 << 29,
  });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}
export async function transcribe(srv, model, wav, extra = {}) {
  const fd = new FormData();
  fd.append('model', model);
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('file', new Blob([wav]), 'a.wav');
  const q = new Request('http://x', { method: 'POST', body: fd });
  const body0 = Buffer.from(await q.arrayBuffer());
  const t = performance.now();
  const r = await hreq(srv.base + '/v1/audio/transcriptions/details', {
    method: 'POST',
    body: body0,
    headers: { 'content-type': q.headers.get('content-type') },
  });
  const body = await r.text();
  if (!r.ok) throw new Error(r.status + ' ' + body.slice(0, 400));
  return { ...JSON.parse(body), ms: performance.now() - t };
}
