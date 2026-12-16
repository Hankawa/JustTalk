// One connection per request: native servers close idle keep-alive sockets, and reusing one looks like a crash.
import http from 'node:http';
export function request(url, { method = 'GET', headers = {}, body, signal } = {}) {
  return new Promise((res, rej) => {
    const q = http.request(
      url,
      {
        method,
        headers: body
          ? { 'content-length': Buffer.byteLength(body), 'content-type': 'application/json', ...headers }
          : headers,
        agent: false,
        signal,
      },
      r => {
        const text = async () => {
          const p = [];
          for await (const c of r) p.push(c);
          return Buffer.concat(p).toString('utf8');
        };
        res({
          ok: r.statusCode < 400,
          status: r.statusCode,
          body: r,
          text,
          json: async () => JSON.parse(await text()),
        });
      },
    );
    q.on('error', rej);
    q.setNoDelay(true);
    q.end(body);
  });
}
