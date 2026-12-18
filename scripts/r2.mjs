// Cloudflare R2 through its S3 interface, for releases (scripts/deploy.mjs) only. The keys are read from JustChat-R2.env.r2.local, which git ignores;
// they are never printed. Plain AWS Signature V4, so nothing has to be installed. docs/research/22-china-downloads.md
import fs from 'node:fs';
import { createHash, createHmac } from 'node:crypto';

const ENV = 'JustChat-R2.env.r2.local';
export function r2Config() {
  if (!fs.existsSync(ENV)) return undefined;
  const v = Object.fromEntries(
    fs
      .readFileSync(ENV, 'utf8')
      .split(/\r?\n/)
      .map(l => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map(m => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
  for (const k of ['R2_BUCKET', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_PUBLIC_URL'])
    if (!v[k]) throw new Error(`${ENV} lacks ${k}`);
  return {
    bucket: v.R2_BUCKET,
    endpoint: v.R2_ENDPOINT.replace(/\/+$/, ''),
    key: v.R2_ACCESS_KEY_ID,
    secret: v.R2_SECRET_ACCESS_KEY,
    public: v.R2_PUBLIC_URL.replace(/\/+$/, ''),
  };
}
const sha = b => createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
/** One signed request. `key`: the object, or '' for the bucket; `query`: e.g. { cors: '' } */
export async function r2(c, method, key, { body, headers = {}, query = {} } = {}) {
  const url = new URL(`${c.endpoint}/${c.bucket}${key ? '/' + key.split('/').map(enc).join('/') : ''}`),
    now = new Date(),
    date = now.toISOString().replace(/[-:]|\.\d{3}/g, ''),
    day = date.slice(0, 8),
    hash = sha(body ?? ''),
    qs = Object.keys(query)
      .sort()
      .map(k => `${enc(k)}=${enc(query[k])}`)
      .join('&');
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])) };
  h.host = url.host;
  h['x-amz-date'] = date;
  h['x-amz-content-sha256'] = hash;
  const names = Object.keys(h).sort(),
    canonical = [
      method,
      url.pathname,
      qs,
      names.map(n => `${n}:${h[n].trim()}\n`).join(''),
      names.join(';'),
      hash,
    ].join('\n'),
    scope = `${day}/auto/s3/aws4_request`,
    toSign = ['AWS4-HMAC-SHA256', date, scope, sha(canonical)].join('\n'),
    k = hmac(hmac(hmac(hmac('AWS4' + c.secret, day), 'auto'), 's3'), 'aws4_request'),
    sig = createHmac('sha256', k).update(toSign).digest('hex');
  h.authorization = `AWS4-HMAC-SHA256 Credential=${c.key}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}`;
  delete h.host;
  const r = await fetch(url.href + (qs ? '?' + qs : ''), { method, headers: h, body });
  return r;
}
export async function put(c, key, file, contentType, cacheControl) {
  const b = fs.readFileSync(file),
    r = await r2(c, 'PUT', key, { body: b, headers: { 'content-type': contentType, 'cache-control': cacheControl } });
  if (!r.ok) throw new Error(`R2 PUT ${key}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return b.length;
}
export async function list(c, prefix) {
  const r = await r2(c, 'GET', '', { query: { 'list-type': '2', prefix } });
  if (!r.ok) throw new Error(`R2 list: ${r.status} ${(await r.text()).slice(0, 200)}`);
  const x = await r.text();
  return [
    ...x.matchAll(/<Key>([^<]+)<\/Key>[\s\S]*?<LastModified>([^<]+)<\/LastModified>[\s\S]*?<Size>(\d+)<\/Size>/g),
  ].map(m => ({
    key: m[1],
    at: Date.parse(m[2]),
    size: +m[3],
  }));
}
export async function del(c, key) {
  const r = await r2(c, 'DELETE', key);
  if (!r.ok && r.status !== 404) throw new Error(`R2 DELETE ${key}: ${r.status}`);
}
