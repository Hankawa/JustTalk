// Hands out what server/lexicon/collect.ts made: /k/index.json and /k/<file>.json, compressed, cacheable, to the page and to desktop programs alike.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type http from 'node:http';

const NAME = /^\/k\/([a-z]+(?:-[a-z]{2}(?:-[A-Z]{2})?)?)\.json$/;
export function lexicon(dir: string, count?: (k: string) => void) {
  return (q: http.IncomingMessage, r: http.ServerResponse, p: string): boolean => {
    if (!p.startsWith('/k/')) return false;
    r.setHeader('access-control-allow-origin', '*'); // desktop programs ask from a page without an origin
    const file = p === '/k/index.json' ? 'index.json' : NAME.exec(p) ? NAME.exec(p)![1] + '.json.gz' : undefined,
      f = file && path.join(dir, file);
    let st: fs.Stats | undefined;
    try {
      st = f ? fs.statSync(f) : undefined;
    } catch {
      st = undefined;
    }
    if (!f || !st?.isFile()) {
      // nothing collected yet: an empty list, so pages have nothing to complain about
      if (p === '/k/index.json') {
        r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' });
        r.end('{"v":1,"made":"","shards":{}}');
      } else {
        r.writeHead(404, { 'content-type': 'application/json' });
        r.end('{}');
      }
      return true;
    }
    const tag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`;
    if (q.headers['if-none-match'] === tag) {
      r.writeHead(304, { etag: tag });
      r.end();
      return true;
    }
    count?.(file === 'index.json' ? 'lexicon-index' : 'lexicon');
    const body = fs.readFileSync(f),
      gz = file!.endsWith('.gz'),
      zip = gz && /\bgzip\b/.test(String(q.headers['accept-encoding'] ?? ''));
    r.writeHead(200, {
      'content-type': 'application/json',
      etag: tag,
      vary: 'accept-encoding',
      'cache-control': file === 'index.json' ? 'public, max-age=600' : 'public, max-age=86400',
      ...(zip ? { 'content-encoding': 'gzip' } : {}),
    });
    r.end(q.method === 'HEAD' ? undefined : gz && !zip ? zlib.gunzipSync(body) : body);
    return true;
  };
}
