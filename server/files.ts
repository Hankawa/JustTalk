// The page itself. Everything is read once at the start, compressed, and served from memory.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.onnx': 'application/octet-stream',
  '.map': 'application/json',
};
const CSP = [
  "default-src 'self'",
  "script-src 'self' blob:", // blob: the audio worklet
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "connect-src 'self' wss: ws://localhost:* ws://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
/** the download speed test (resources/speed.html, research 22) may reach the places it compares, and nothing else */
const SPEED_CSP = [
  "default-src 'self'",
  "style-src 'unsafe-inline'",
  "connect-src 'self' https://modelscope.cn https://*.modelscope.cn https://cnb.cool https://*.cnb.cool https://speed.cloudflare.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
interface Entry {
  type: string;
  tag: string;
  keep: boolean;
  raw: Buffer;
  br?: Buffer;
  gz?: Buffer;
}
export class Files {
  private map = new Map<string, Entry>();
  constructor(root: string) {
    const walk = (dir: string) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, f.name);
        if (f.isDirectory()) walk(full);
        else {
          const raw = fs.readFileSync(full),
            ext = path.extname(f.name),
            url = '/' + path.relative(root, full).replaceAll('\\', '/'),
            small = ext !== '.png';
          this.map.set(url, {
            type: TYPES[ext] ?? 'application/octet-stream',
            tag: `"${createHash('sha256').update(raw).digest('base64url').slice(0, 20)}"`,
            keep: url.startsWith('/a/'),
            raw,
            ...(small
              ? { br: brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }), gz: gzipSync(raw) }
              : {}),
          });
        }
      }
    };
    walk(root);
    if (!this.map.has('/index.html')) throw new Error('no page in ' + root);
  }
  get count() {
    return this.map.size;
  }
  serve(q: http.IncomingMessage, r: http.ServerResponse, p: string) {
    const f = this.map.get(p === '/' ? '/index.html' : p);
    const common = {
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin',
      'permissions-policy': 'microphone=(self), screen-wake-lock=(self), camera=(), geolocation=(), payment=()',
      'content-security-policy': p === '/speed.html' ? SPEED_CSP : CSP,
    };
    if (!f) {
      r.writeHead(404, { ...common, 'content-type': 'text/plain' });
      return void r.end('Not found');
    }
    const head: Record<string, string> = {
      ...common,
      'content-type': f.type,
      etag: f.tag,
      vary: 'accept-encoding',
      'cache-control': f.keep ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (q.headers['if-none-match'] === f.tag) {
      r.writeHead(304, head);
      return void r.end();
    }
    const can = String(q.headers['accept-encoding'] ?? ''),
      [enc, body] =
        f.br && /\bbr\b/.test(can) ? ['br', f.br] : f.gz && /\bgzip\b/.test(can) ? ['gzip', f.gz] : ['', f.raw];
    if (enc) head['content-encoding'] = enc as string;
    head['content-length'] = String((body as Buffer).length);
    r.writeHead(200, head);
    r.end(q.method === 'HEAD' ? undefined : body);
  }
}
