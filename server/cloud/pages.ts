// What the pages behind visual matches say about themselves (0.6.18; research: .lab/internal/notes/2026-12-20-specific-level.md). Lens returns
// pictures that match; their pages usually tell more than their titles: a description, tags, the author, views, a date. Read through the web's
// shared standards that sites publish so their links preview well, never a platform's own API:
//   OpenGraph and Twitter cards, HTML meta and microdata, JSON-LD (schema.org), oEmbed (a page's own link, else the public provider registry,
//   server/cloud/oembed.json, MIT).
// Only public pages Lens already returned, as a link preview reads them: https only, every address checked against private networks (also after
// each redirect, followed by hand), at most 300 KB and a few seconds a page, no cookies of anybody (a site that asks for one first gets one visit
// to its front page, kept in memory). Nothing about the person who asked goes anywhere.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import REGISTRY from './oembed.json' with { type: 'json' };

export interface PageInfo {
  site: string;
  title: string;
  desc: string;
  tags: string[];
  author: string;
  views?: number;
  date?: string;
}
type Resolve = (host: string) => Promise<string[]>;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 JustChat-preview';
const MAX = 300_000,
  TIMEOUT = 7000;
const clip = (s: unknown, n: number) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);
const ent = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');

/** An address no public page may lead to: loopback, private, link-local, carrier-grade NAT, multicast, reserved, IPv6 local. */
export function privateAddress(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v);
}
const dnsResolve: Resolve = async host => (await lookup(host, { all: true })).map(x => x.address);

/** Reads public pages. `fetch` and `resolve` are given in tests. */
export class PageReader {
  private f: typeof fetch;
  private resolve: Resolve;
  private jar = new Map<string, string>();
  private registry?: { re: RegExp; url: string }[];
  constructor(o: { fetch?: typeof fetch; resolve?: Resolve } = {}) {
    this.f = o.fetch ?? fetch;
    this.resolve = o.resolve ?? dnsResolve;
  }
  /** A URL that may be visited: https, a name (or address) that leads only to public addresses. */
  private async allowed(u: string): Promise<URL | undefined> {
    let x: URL;
    try {
      x = new URL(u);
    } catch {
      return undefined;
    }
    if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443')) return undefined;
    const host = x.hostname.replace(/^\[|\]$/g, '');
    try {
      const ips = isIP(host) ? [host] : await this.resolve(host);
      if (!ips.length || ips.some(privateAddress)) return undefined;
    } catch {
      return undefined;
    }
    return x;
  }
  /** GET with redirects followed by hand, each one checked again. */
  private async get(u: string, accept: string): Promise<Response | undefined> {
    let url = u;
    for (let hop = 0; hop < 4; hop++) {
      const x = await this.allowed(url);
      if (!x) return undefined;
      const h: Record<string, string> = {
        'user-agent': UA,
        accept,
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.7,ja;q=0.5',
      };
      const c = this.jar.get(x.hostname);
      if (c) h.cookie = c;
      const r = await this.f(x, { headers: h, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        url = new URL(r.headers.get('location')!, x).href;
        continue;
      }
      return r;
    }
    return undefined;
  }
  private async text(r: Response) {
    const reader = r.body?.getReader();
    if (!reader) return '';
    const parts: Uint8Array[] = [];
    let n = 0;
    while (n < MAX) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      n += value.length;
    }
    reader.cancel().catch(() => {});
    const buf = Buffer.concat(parts);
    const cs = /charset=["']?(gbk|gb2312|gb18030|big5|euc-kr|shift_jis|euc-jp|windows-1251)/i.exec(
      (r.headers.get('content-type') ?? '') + buf.subarray(0, 3000).toString('latin1'),
    );
    try {
      return new TextDecoder(cs ? cs[1].toLowerCase().replace('gb2312', 'gbk') : 'utf-8').decode(buf);
    } catch {
      return buf.toString('utf8');
    }
  }
  /** What the page says about itself, or undefined. Never throws. */
  async read(url: string): Promise<PageInfo | undefined> {
    try {
      const host = new URL(url).hostname;
      const page = await this.html(url);
      // an app shell names only itself ("X", "Reddit"): no description of this page
      const shell =
        !page?.desc &&
        (!page?.title ||
          (page.title.length < 16 &&
            host
              .replace(/^www\.|\.\w+$/g, '')
              .toLowerCase()
              .includes(page.title.toLowerCase().split(/\s/)[0])));
      if (page && !shell && (page.title || page.desc)) return page;
      return (await this.fromRegistry(url)) ?? page;
    } catch {
      return undefined;
    }
  }
  private async html(url: string): Promise<PageInfo | undefined> {
    let r = await this.get(url, 'text/html');
    const x = new URL(url);
    if (r && [401, 403, 412, 429].includes(r.status) && !this.jar.has(x.hostname)) {
      // one visit to the front page for whatever cookie the site sets, then once more
      const front = await this.get(new URL('/', x).href, 'text/html').catch(() => undefined);
      this.jar.set(x.hostname, (front?.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; '));
      r = await this.get(url, 'text/html');
    }
    if (!r?.ok || !/html/.test(r.headers.get('content-type') ?? '')) return undefined;
    const s = await this.text(r);
    const metas = new Map<string, string[]>();
    for (const m of s.matchAll(/<meta\s[^>]*>/gi)) {
      const k = /(?:property|name|itemprop)=["']([^"']+)["']/i.exec(m[0])?.[1]?.toLowerCase(),
        v = /content=["']([^"']*)["']/i.exec(m[0])?.[1];
      if (k && v) metas.set(k, [...(metas.get(k) ?? []), ent(v)]);
    }
    const one = (k: string) => metas.get(k)?.[0] ?? '';
    const ld: any[] = [];
    for (const m of s.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const walk = (v: any) => {
          if (Array.isArray(v)) return v.forEach(walk);
          if (v && typeof v === 'object') {
            if (v['@graph']) walk(v['@graph']);
            if (v['@type']) ld.push(v);
          }
        };
        walk(JSON.parse(m[1].trim()));
      } catch {
        /* a broken block is left out */
      }
    }
    const nameOf = (a: any): string =>
      Array.isArray(a)
        ? a.map(nameOf).filter(Boolean).join(', ')
        : typeof a === 'string'
          ? a
          : (a?.name ?? a?.alternateName ?? '');
    const main =
      ld.find(i =>
        /VideoObject|SocialMediaPosting|DiscussionForumPosting|Article|ImageObject|CreativeWork|BlogPosting|NewsArticle/.test(
          [i['@type']].flat().join(),
        ),
      ) ?? {};
    const title =
      one('og:title') ||
      one('twitter:title') ||
      nameOf(main.name ?? main.headline) ||
      ent(/<title[^>]*>([^<]*)<\/title>/i.exec(s)?.[1] ?? '');
    const desc = one('og:description') || one('description') || one('twitter:description') || nameOf(main.description);
    const tags = [
      ...(metas.get('article:tag') ?? []),
      ...(metas.get('video:tag') ?? []),
      ...(metas.get('og:video:tag') ?? []),
      ...[one('keywords'), nameOf(main.keywords)].flatMap(k => String(k).split(/[,，、]/)),
    ]
      .map(t => t.trim())
      .filter(t => t && t.length < 40);
    let author = one('author') || one('article:author') || nameOf(main.author) || nameOf(main.creator);
    const oe = /<link[^>]+type=["']application\/json\+oembed["'][^>]*>/i.exec(s),
      href = oe && /href=["']([^"']+)["']/i.exec(oe[0])?.[1];
    if (href && !author)
      try {
        const j: any = await (await this.get(new URL(ent(href), x).href, 'application/json'))?.json();
        author = clip(j?.author_name, 60);
      } catch {
        /* no author then */
      }
    const stat = [main.interactionStatistic]
      .flat()
      .find((v: any) => /watch|view|play/i.test(JSON.stringify(v?.interactionType ?? '')));
    const views = Number(stat?.userInteractionCount) || Number(one('interactioncount')) || undefined,
      date = clip(
        main.uploadDate ||
          main.datePublished ||
          one('uploaddate') ||
          one('datepublished') ||
          one('article:published_time'),
        10,
      );
    return {
      site: clip(one('og:site_name') || x.hostname, 60),
      title: clip(title, 140),
      desc: clip(desc, 360),
      tags: [...new Set(tags)].slice(0, 15),
      author: clip(author, 60),
      ...(views ? { views } : {}),
      ...(date ? { date } : {}),
    };
  }
  /** For pages whose HTML says nothing to a plain visit (X, YouTube, Reddit …): the host's own oEmbed address, from the public registry. */
  private async fromRegistry(url: string): Promise<PageInfo | undefined> {
    this.registry ??= (REGISTRY as unknown as [string[], string][]).flatMap(([schemes, endpoint]) =>
      schemes.map(sc => ({
        re: new RegExp(
          '^' +
            sc
              .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
              .replace(/\*/g, '.*')
              .replace(/^https?:/, 'https?:') +
            '$',
          'i',
        ),
        url: endpoint,
      })),
    );
    const alt = url.replace('://x.com/', '://twitter.com/').replace('://m.youtube.com/', '://www.youtube.com/'),
      p = this.registry.find(r => r.re.test(alt));
    if (!p) return undefined;
    const r = await this.get(
      p.url + (p.url.includes('?') ? '&' : '?') + 'format=json&url=' + encodeURIComponent(alt),
      'application/json',
    );
    if (!r?.ok) return undefined;
    const j: any = await r.json();
    const text = clip(
      ent(
        String(j.html ?? '')
          .replace(/<a [^>]*>[^<]*<\/a>/g, ' ')
          .replace(/<[^>]+>/g, ' '),
      ),
      300,
    );
    return {
      site: clip(j.provider_name || new URL(url).hostname, 60),
      title: clip(j.title, 140),
      desc: text,
      tags: [],
      author: clip(j.author_name, 60),
    };
  }
}
