import http from 'node:http';
// One connection per request: the native servers drop idle keep-alive sockets, and a reused dead socket looks like a crash.
/** requests under way per server (`http://host:port`), until their answer has been read to the end: a server that is being replaced is stopped only
 *  when nothing it is doing is still wanted (engine.ts, move) */
const active = new Map<string, number>();
export const underway = (base: string) => active.get(base) ?? 0;
export interface Res {
  ok: boolean;
  status: number;
  body: http.IncomingMessage;
  text(): Promise<string>;
  json<T = any>(): Promise<T>;
}
export function request(
  url: string,
  o: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const origin = new URL(url).origin;
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      const n = (active.get(origin) ?? 1) - 1;
      if (n > 0) active.set(origin, n);
      else active.delete(origin);
    };
    active.set(origin, (active.get(origin) ?? 0) + 1);
    const headers: Record<string, string | number> = { ...o.headers };
    if (o.body !== undefined) {
      headers['content-length'] = Buffer.byteLength(o.body);
      headers['content-type'] ??= 'application/json';
    }
    const q = http.request(
      url,
      { method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), headers, agent: false, signal: o.signal },
      r => {
        r.once('close', end);
        r.once('end', end);
        const text = async () => {
          const p: Buffer[] = [];
          for await (const c of r) p.push(c as Buffer);
          return Buffer.concat(p).toString('utf8');
        };
        resolve({
          ok: (r.statusCode ?? 500) < 400,
          status: r.statusCode ?? 500,
          body: r,
          text,
          json: async () => JSON.parse(await text()),
        });
      },
    );
    if (o.timeoutMs) q.setTimeout(o.timeoutMs, () => q.destroy(new Error('timeout')));
    q.on('error', e => {
      end();
      reject(e);
    });
    q.setNoDelay(true);
    q.end(o.body);
  });
}
/** Builds a multipart body without touching disk. */
export function multipart(
  fields: Record<string, string>,
  file: { name: string; data: Buffer },
): { body: Buffer; type: string } {
  const b = '----jt' + Math.random().toString(16).slice(2);
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields))
    parts.push(Buffer.from(`--${b}\r\ncontent-disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(
    Buffer.from(
      `--${b}\r\ncontent-disposition: form-data; name="file"; filename="${file.name}"\r\ncontent-type: audio/wav\r\n\r\n`,
    ),
    file.data,
    Buffer.from(`\r\n--${b}--\r\n`),
  );
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${b}` };
}
