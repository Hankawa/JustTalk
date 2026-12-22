// The server behind the browser version. It hands out the page, introduces people to each other (the same encrypted relay as relay/server.mjs) and gives
// out short-lived access to a TURN relay. It knows no accounts and sees no voices, texts or names. The paid translation service, if one is set up, lives
// in cloud/ and is off without keys.
//
// Everything is set with environment variables, see server/example.env. One file, no database: node server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac } from 'node:crypto';
// @ts-expect-error plain JS module
import { createRelay } from '../relay/server.mjs';
import { admin } from './admin.ts';
import type { Gateway } from './cloud/gateway.ts';
import { cloud } from './cloud/setup.ts';
import { Files } from './files.ts';
import { Downloads } from './downloads.ts';
import { Push } from './push.ts';
import { Drop, dropRoutes } from './drop.ts';
import { VoiceSlots } from './voice-sync.ts';
import { Keep, keepRoutes } from './keep.ts';
import { Usage, type About } from './usage.ts';
import { LANG_CODES } from './activity.ts';
import { limiter, log } from './util.ts';
import { lexicon } from './lexicon/serve.ts';
import { Supporters } from './supporters.ts';
import { setLimits, spending } from './lexicon/deepseek.ts';
import { PictureService } from './cloud/picture.ts';
import { NewsBoard } from './news.ts';

export interface Options {
  port: number;
  host: string;
  root: string;
  /** coturn with `use-auth-secret`: addresses and the shared secret */ turn?: { urls: string[]; secret: string };
  /** more relays for everybody who uses the page */ relays?: string[];
  /** which header holds the visitor's address; only behind our own proxy */ ipHeader?: string;
  /** the paid service, see cloud/ */ cloud?: Gateway;
  /** for /admin; the page does not exist without it */ adminToken?: string;
  /** the desktop program for download and as the update feed, see downloads.ts */ downloads?: string;
  /** where mail for people who are offline is kept (relay/mailbox.mjs); none: the relay keeps nothing */ mailbox?: string;
  /** web push (push.ts): its keys and subscriptions live here */ pushDir?: string;
  /** counts for the operator (usage.ts); none: nothing is counted */ usageDir?: string;
  /** count programs under test and pages on this computer too: only the tests' own servers (test/e2e/browser.mjs) */ countTests?: boolean;
  /** public language knowledge made by lexicon/collect.ts, handed out under /k/ */ lexicon?: string;
  /** files that wait for somebody who is offline (drop.ts), and how much of them may be kept at most */ drop?: {
    dir: string;
    capBytes?: number;
  };
  voiceDir?: string;
  /** sealed copies of identity cards that people chose to keep here (keep.ts) */ keep?: {
    dir: string;
    capBytes?: number;
  };
  /** pictures explained by a vision model, with a fund of its own (cloud/picture.ts) */ pictures?: PictureService;
  /** announcements to everybody, written on /admin (news.ts) */ news?: NewsBoard;
  /** where feedback from inside the app goes: the developer's public key, checked by every client against the hash it carries (renderer/research.ts) */
  feedback?: string;
  /** thanks for gifts on Ko-fi (supporters.ts): where they are kept, and the token Ko-fi's webhook carries */ supporters?: {
    dir: string;
    kofiToken: string;
  };
}
export async function start(o: Options) {
  const files = new Files(o.root),
    usage = o.usageDir ? new Usage(o.usageDir, undefined, o.feedback) : undefined,
    // the number matters: minutes, not one more call (before 0.6.4 every minute count was a count of calls)
    count = (k: string, n?: number) => usage?.count(k, n),
    downloads = o.downloads ? new Downloads(o.downloads, count) : undefined,
    push = o.pushDir ? new Push(o.pushDir) : undefined,
    drop = o.drop ? new Drop(o.drop.dir, o.drop.capBytes) : undefined,
    slots = o.voiceDir ? new VoiceSlots(o.voiceDir) : undefined,
    voiceLimit = limiter(120, 60e3),
    voiceCreates = limiter(20, 3600e3),
    keep = o.keep ? new Keep(o.keep.dir, o.keep.capBytes) : undefined,
    supporters = o.supporters ? new Supporters(o.supporters.dir, o.supporters.kofiToken) : undefined,
    relay = createRelay({
      maxConnections: 3000,
      mailbox: o.mailbox,
      onMail: push ? (pk: string, e: unknown, urgent: boolean) => push.letter(pk, e, urgent) : undefined,
      watch: usage && {
        // who is counted as a person: not programs under test (they say so), nor pages served from a computer of one's own
        kind: (q: http.IncomingMessage) =>
          !o.countTests && (/[?&]uncounted\b/.test(q.url ?? '') || localOrigin(q.headers.origin))
            ? undefined
            : /^https?:/.test(String(q.headers.origin ?? ''))
              ? 'web'
              : 'desktop',
        seen: (pk: string, kind: 'web' | 'desktop', about?: About) => usage.seen(pk, kind, about),
        // what the program says about itself in the address it connects to: its version, and that a new identity came by a link
        about: (q: http.IncomingMessage): About => {
          const p = new URL(q.url ?? '/', 'http://x').searchParams;
          return { v: p.get('v') ?? undefined, ...(p.get('via') === 'link' ? { via: 'link' as const } : {}) };
        },
        fact: (pk: string, f: unknown) => usage.fact(pk, f),
        place: (tag: string) => usage.place(tag),
        said: (pk: string) => usage.said(pk),
        count: (k: string, n?: number) => usage.count(k, n),
        connections: (n: number) => usage.connections(n),
      },
    }),
    ask = limiter(30, 60e3),
    // a person looks at a few pictures a minute; a program that asks more is stopped here, the fund stops everything else
    pics = limiter(20, 60e3),
    pieces = limiter(12 * 30, 60e3),
    visits = limiter(60, 60e3),
    manage = o.adminToken
      ? admin(o.adminToken, {
          gateway: o.cloud,
          ...(supporters ? { supporters: () => supporters.report() } : {}),
          ...(o.pictures ? { pictures: o.pictures } : {}),
          ...(o.news ? { news: o.news } : {}),
          ...(o.lexicon
            ? {
                curator: {
                  report: () => spending(o.lexicon!),
                  limit: (l: { day: number; month: number }) => setLimits(o.lexicon!, l),
                },
              }
            : {}),
          usage: () => {
            const u = usage?.report({
              connections: relay.clients.size,
              mail: relay.box?.size ?? 0,
              push: push?.subscriptions ?? 0,
              keep: keep?.size ?? 0,
              dataDir: o.usageDir ?? '.',
            });
            // what the knowledge collector made last (lexicon/collect.ts)
            let lexicon: unknown;
            try {
              const ix = JSON.parse(fs.readFileSync(path.join(o.lexicon ?? '', 'index.json'), 'utf8'));
              lexicon = {
                made: ix.made,
                files: Object.entries(ix.shards ?? {}).map(([id, s]: [string, any]) => ({
                  id,
                  n: s.n,
                  size: s.size,
                  made: s.made,
                })),
              };
            } catch {
              lexicon = undefined;
            }
            return u && { ...u, lexicon };
          },
        })
      : undefined,
    began = Date.now(),
    // without a place for it, the list of what is known is empty: the page asks anyway
    known = lexicon(o.lexicon ?? path.join(o.root, '..', 'no-lexicon'), count);
  if (push) push.count = count;
  const address = (q: http.IncomingMessage) =>
    (o.ipHeader &&
      String(q.headers[o.ipHeader] ?? '')
        .split(',')[0]
        .trim()) ||
    q.socket.remoteAddress ||
    '';
  const json = (r: http.ServerResponse, code: number, v: unknown) => {
    r.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    r.end(JSON.stringify(v));
  };
  const own = (q: http.IncomingMessage) => {
    const tls = q.headers['x-forwarded-proto'] === 'https' || (q.headers['cf-visitor'] ?? '').includes('https');
    return `${tls ? 'wss' : 'ws'}://${q.headers.host}/relay`;
  };
  const pathOf = (q: http.IncomingMessage) => {
    try {
      return new URL(q.url ?? '/', 'http://x').pathname;
    } catch {
      return '/?';
    }
  };
  // the community cloud said no: how often a day, by reason (once per person and reason)
  if (o.cloud && usage) o.cloud.purse.onRefuse = why => usage.count('cloud.no.' + why);
  const server = http.createServer(async (q, r) => {
    const p = pathOf(q);
    if (manage && p.startsWith('/admin') && (await manage(q, r, p, address(q)))) return;
    if (await dropRoutes(drop, q, r, p, address(q))) return;
    if (
      await keepRoutes(keep, q, r, p, address(q), k => {
        if (o.countTests || !(/[?&]uncounted\b/.test(q.url ?? '') || localOrigin(q.headers.origin))) count(k);
      })
    )
      return;
    if (p === '/api/push' && q.method === 'POST' && push) {
      if (!ask(address(q))) return json(r, 429, { error: 'slow-down' });
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 8192) return json(r, 413, { error: 'too-large' });
      }
      try {
        const res = push.subscribe(JSON.parse(body));
        return json(r, res.ok ? 200 : 400, res);
      } catch {
        return json(r, 400, { ok: false });
      }
    }
    if (p === '/api/kofi' && q.method === 'POST' && supporters) {
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 32768) return json(r, 413, {});
      }
      return json(r, supporters.kofi(body) ? 200 : 403, {});
    }
    if (p === '/api/supporter' && q.method === 'POST' && supporters) {
      r.setHeader('access-control-allow-origin', '*'); // the desktop program asks too, from a page without an origin
      if (!ask(address(q))) return json(r, 429, { ok: false, why: 'slow-down' });
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 4096) return json(r, 413, {});
      }
      try {
        const res = supporters.ask(JSON.parse(body));
        return json(r, res.ok ? 200 : 400, res);
      } catch {
        return json(r, 400, { ok: false });
      }
    }
    if (p === '/api/pool' && q.method === 'GET') {
      r.setHeader('access-control-allow-origin', '*'); // the desktop program shows it too
      return json(r, 200, o.cloud ? o.cloud.pool() : { on: false });
    }
    if (p === '/api/badges' && q.method === 'GET') {
      r.setHeader('access-control-allow-origin', '*');
      if (!visits(address(q))) return json(r, 429, []);
      const pks = (new URL(q.url ?? '/', 'http://x').searchParams.get('pk') ?? '').split(',');
      return json(r, 200, supporters ? supporters.badges(pks) : []);
    }
    if (p === '/api/stat' && q.method === 'POST') {
      // a call ended: how long, how many, which languages, how much was translated by another computer. No identity, no names, no words.
      r.setHeader('access-control-allow-origin', '*');
      if (!ask(address(q)) || !usage) return json(r, usage ? 429 : 200, {});
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 1024) return json(r, 413, {});
      }
      try {
        const b = JSON.parse(body);
        // 0.6.4 and later: one call from all its reports (activity.ts); before: one count per report, kept apart as such
        if (o.countTests || !(b?.uncounted || localOrigin(q.headers.origin)))
          if (usage!.stat(b) === false) callStat(b, count);
      } catch {
        /* ignored */
      }
      return json(r, 200, {});
    }
    if (p === '/api/rate' && q.method === 'POST') {
      // how a call was, as one of three, chosen by the person after it ended (0.6.1). No identity, no call, no words: a count of the day.
      r.setHeader('access-control-allow-origin', '*');
      if (!ask(address(q)) || !usage) return json(r, usage ? 429 : 200, {});
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 256) return json(r, 413, {});
      }
      try {
        const b = JSON.parse(body);
        if (o.countTests || !(b?.uncounted || localOrigin(q.headers.origin))) rateStat(b, count);
      } catch {
        /* ignored */
      }
      return json(r, 200, {});
    }
    // the community's Google Lens searches left this month, for the "?" beside pictures; nothing asked of who looks
    if (p === '/api/lens' && q.method === 'GET') {
      r.setHeader('access-control-allow-origin', '*');
      r.setHeader('cache-control', 'public, max-age=60');
      return json(r, 200, { lens: (await o.pictures?.lensNow()) ?? null });
    }
    // announcements: the same list for everybody, nothing asked of who fetches it
    if (p === '/api/news' && q.method === 'GET') {
      r.setHeader('access-control-allow-origin', '*');
      r.setHeader('cache-control', 'public, max-age=300');
      return json(r, 200, { items: o.news?.live() ?? [] });
    }
    if (p === '/api/voice-sync' && q.method === 'POST' && slots) {
      r.setHeader('access-control-allow-origin', '*');
      r.setHeader('cache-control', 'no-store');
      if (!voiceLimit(address(q))) return json(r, 429, {});
      let raw = '';
      for await (const part of q) {
        raw += part;
        if (raw.length > 14000) return json(r, 413, {});
      }
      try {
        const data = JSON.parse(raw);
        if (data?.op === 'enable' && !data.rev && !voiceCreates(address(q))) return json(r, 429, {});
        const result = slots.request(data);
        return json(r, !result ? 400 : 'conflict' in result ? 409 : 200, result ?? {});
      } catch {
        return json(r, 400, {});
      }
    }
    if (p === '/api/picture' && q.method === 'POST' && o.pictures) {
      r.setHeader('access-control-allow-origin', '*'); // the desktop program asks from its own page
      let body = '';
      for await (const c of q) {
        body += c;
        if (body.length > 1_400_000) return json(r, 413, { ok: false, e: 'bad' });
      }
      let a, b;
      try {
        b = JSON.parse(body);
        // a picture counts once, not once per piece; pieces have a limit of their own
        if (!(b?.n ? (b.i ? pieces(address(q)) : pics(address(q))) : pics(address(q))))
          return json(r, 429, { ok: false, e: 'slow-down' });
        a = await o.pictures.ask(b);
      } catch {
        return json(r, 400, { ok: false, e: 'bad' });
      }
      // what happened, for the operator's counts: never what was asked or answered
      const n = 'n' in a ? a.n : undefined;
      if ('n' in a) delete a.n;
      if (
        (!a.ok || !('more' in a)) &&
        (o.countTests || !(/[?&]uncounted\b/.test(q.url ?? '') || localOrigin(q.headers.origin)))
      )
        count('meaning.' + (!a.ok ? 'no.' + a.e : (n ?? 'ask')));
      return json(r, 200, a);
    }
    if (q.method === 'OPTIONS' && (p === '/api/stat' || p === '/api/rate' || p === '/api/picture')) {
      r.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST',
        'access-control-allow-headers': 'content-type',
      });
      return r.end();
    }
    if (q.method !== 'GET' && q.method !== 'HEAD') return json(r, 405, { error: 'method' });
    if (p === '/config.json') {
      count('visits');
      r.setHeader('access-control-allow-origin', '*'); // the desktop program reads what the community cloud offers
      return json(r, 200, {
        relays: [own(q), ...(o.relays ?? [])],
        ice: !!o.turn,
        cloud: o.cloud?.public,
        ...(push ? { push: push.vapid } : {}),
        ...(drop ? { drop: true } : {}),
        ...(slots ? { voiceSync: true } : {}),
        ...(keep ? { keep: true } : {}),
        ...(o.feedback ? { feedback: o.feedback } : {}),
        ...(o.pictures?.ready ? { pic: true } : {}),
      });
    }
    if (p === '/api/ice') {
      if (!ask(address(q))) return json(r, 429, { error: 'slow-down' });
      count('ice');
      // the desktop program asks for it too, from a page without an origin
      r.setHeader('access-control-allow-origin', '*');
      return json(r, 200, { servers: o.turn ? [turn(o.turn)] : [] });
    }
    if (p === '/health')
      return json(r, 200, { ok: true, up: Math.round((Date.now() - began) / 1000), people: relay.clients.size });
    if (downloads?.serve(q, r, p)) return;
    if (known(q, r, p)) return;
    // the desktop program on the community cloud detects speech with the page's model; it asks from a page without an origin
    if (p === '/vad.onnx') r.setHeader('access-control-allow-origin', '*');
    files.serve(q, r, p);
  });
  server.on('upgrade', (q, socket, head) => {
    const p = pathOf(q);
    socket.on('error', () => {});
    if (p === '/relay') relay.wss.handleUpgrade(q, socket, head, (ws: unknown) => relay.wss.emit('connection', ws, q));
    else if (p === '/cloud' && o.cloud && visits(address(q))) o.cloud.accept(q, socket, head, address(q));
    else socket.destroy();
  });
  await new Promise<void>((ok, no) => {
    server.once('error', no);
    server.listen(o.port, o.host, ok);
  });
  const port = (server.address() as { port: number }).port;
  log('listening', { host: o.host, port, files: files.count, cloud: o.cloud?.public.by ?? 'off', admin: !!manage });
  return {
    port,
    relay,
    close: () =>
      new Promise<void>(ok => {
        relay.close();
        push?.close();
        drop?.close();
        slots?.close();
        keep?.close();
        usage?.close();
        o.cloud?.close();
        server.closeAllConnections();
        server.close(() => ok());
      }),
  };
}
/** A page served from this computer or a private network: tests and development, not people using the service. */
export function localOrigin(origin: unknown) {
  if (typeof origin !== 'string' || !/^https?:/.test(origin)) return false;
  try {
    const h = new URL(origin).hostname;
    return (
      h === 'localhost' ||
      /\.(localhost|test)$/.test(h) ||
      h === '[::1]' ||
      /^(127|10)\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    );
  } catch {
    return true;
  }
}
/** One ended call, as counts of the day. Every number is clamped; languages must be ours. */
export function callStat(b: any, count: (k: string, n?: number) => void) {
  const n = (x: unknown, hi: number) =>
      typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(hi, Math.round(x))) : 0,
    min = n(b?.min, 600);
  if (!min) return;
  count('call');
  count(b?.web ? 'call.web' : 'call.desktop');
  count('call.min', min);
  count('call.helped.min', n(b?.helped, min));
  count('call.served.min', n(b?.served, min * 20));
  const people = n(b?.people, 50);
  count(people >= 3 ? 'call.group' : 'call.two');
  const langs = Array.isArray(b?.langs)
    ? [...new Set(b.langs.filter((l: unknown) => typeof l === 'string' && LANG_CODES.has(l)))].slice(0, 8)
    : [];
  if (langs.length > 1) count('call.mixed');
  for (const l of langs) count('lang.' + l);
}
/** One rating: 1 poor, 2 fine, 3 good; and whether it came from a browser. */
export function rateStat(b: any, count: (k: string, n?: number) => void) {
  const r = b?.r;
  if (r !== 1 && r !== 2 && r !== 3) return;
  // and by the version that was rated, from 0.6.4
  if (typeof b?.v === 'string' && /^\d+\.\d+\.\d+$/.test(b.v)) count(`v.${b.v}.rate.${r}`);
  count('rate.' + r);
  if (b?.web) count('rate.web.' + r);
}
/** The usual scheme of coturn: the name is the time it ends, the password its signature. Nobody can use it for long, and nothing has to be stored. */
export function turn(t: { urls: string[]; secret: string }, now = Date.now()) {
  const username = `${Math.floor(now / 1000) + 6 * 3600}:jt`;
  return { urls: t.urls, username, credential: createHmac('sha1', t.secret).update(username).digest('base64') };
}
export function fromEnv(e: NodeJS.ProcessEnv): Options {
  const list = (s?: string) => (s ?? '').split(/[\s,]+/).filter(Boolean);
  return {
    port: +(e.PORT ?? 8787),
    host: e.HOST ?? '127.0.0.1',
    root: path.resolve(e.WEB_ROOT ?? 'dist-web'),
    relays: list(e.RELAYS),
    ipHeader: e.IP_HEADER?.toLowerCase(),
    cloud: cloud(e),
    adminToken: e.ADMIN_TOKEN && e.ADMIN_TOKEN.length >= 20 ? e.ADMIN_TOKEN : undefined,
    ...(e.DOWNLOAD_DIR ? { downloads: path.resolve(e.DOWNLOAD_DIR) } : {}),
    ...(e.DATA_DIR
      ? {
          mailbox: path.join(path.resolve(e.DATA_DIR), 'mailbox.db'),
          lexicon: path.join(path.resolve(e.DATA_DIR), 'lexicon'),
          pushDir: path.resolve(e.DATA_DIR),
          ...(e.DROP === 'off'
            ? {}
            : {
                drop: {
                  dir: path.join(path.resolve(e.DATA_DIR), 'drop'),
                  capBytes: (+(e.DROP_GB ?? 5) || 5) * 1024 ** 3,
                },
              }),
          ...(e.VOICE_SYNC === 'on' ? { voiceDir: path.join(path.resolve(e.DATA_DIR), 'voice-sync') } : {}),
          ...(e.KEEP === 'off'
            ? {}
            : {
                keep: {
                  dir: path.join(path.resolve(e.DATA_DIR), 'keep'),
                  capBytes: (+(e.KEEP_GB ?? 4) || 4) * 1024 ** 3,
                },
              }),
          ...(e.USAGE === 'off' ? {} : { usageDir: path.resolve(e.DATA_DIR) }),
        }
      : {}),
    ...(/^[0-9a-f]{64}$/.test(e.FEEDBACK_PK ?? '') ? { feedback: e.FEEDBACK_PK } : {}),
    ...(e.DATA_DIR ? { news: new NewsBoard(path.resolve(e.DATA_DIR)) } : {}),
    // its own key, not the curator's (lexicon.env): pictures are people's, the curator only sends public words
    ...(e.DATA_DIR && (e.PICTURE_KEY ?? '').length > 10
      ? {
          pictures: new PictureService({
            key: e.PICTURE_KEY!,
            base: e.PICTURE_BASE_URL,
            file: path.join(path.resolve(e.DATA_DIR), 'pictures.db'),
            limits: {
              day: +(e.PIC_USD_DAY ?? 0.5),
              month: +(e.PIC_USD_MONTH ?? 5),
              personDay: +(e.PIC_USD_PERSON_DAY ?? 0.05),
            },
            // the community's Google Lens searches: SerpApi's free plan, shared; without a key pictures are not named
            ...((e.SERPAPI_KEY ?? '').length > 10
              ? {
                  lens: {
                    key: e.SERPAPI_KEY!,
                    base: e.SERPAPI_BASE,
                    month: +(e.LENS_MONTH ?? 250),
                    personDay: +(e.LENS_PERSON_DAY ?? 5),
                  },
                }
              : {}),
          }),
        }
      : {}),
    ...(e.TURN_SECRET && e.TURN_URLS ? { turn: { urls: list(e.TURN_URLS), secret: e.TURN_SECRET } } : {}),
    ...(e.DATA_DIR && (e.KOFI_VERIFICATION_TOKEN ?? '').length >= 8
      ? { supporters: { dir: path.resolve(e.DATA_DIR), kofiToken: e.KOFI_VERIFICATION_TOKEN! } }
      : {}),
  };
}
export { Gateway } from './cloud/gateway.ts';
export { Purse } from './cloud/purse.ts';
export { PictureService } from './cloud/picture.ts';
export { NewsBoard } from './news.ts';
export { Chat } from './cloud/chat.ts';
export { AlibabaEar, AlibabaMouth } from './cloud/alibaba.ts';
export { SonioxEar, SonioxMouth } from './cloud/soniox.ts';
export { OwnEar, OwnMind, OwnMouth } from './cloud/own.ts';
if (process.env.JT_SERVER) {
  const s = await start(fromEnv(process.env));
  for (const sig of ['SIGTERM', 'SIGINT'] as const)
    process.on(sig, () => {
      log('stopping');
      setTimeout(() => process.exit(0), 3000).unref();
      void s.close().then(() => process.exit(0));
    });
}
