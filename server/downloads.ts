// The desktop program, for download and as the update feed of installed programs (electron-updater, generic provider).
// The files lie in one folder that scripts/deploy.mjs fills: JustChat-Setup-<version>.exe, its .blockmap and latest.yml. They are sent from disk,
// The installer itself also lies on R2 (models.justchat.party), where it comes faster for most people, from mainland China too: latest.yml then names it
// there, and /download/direct/ is the same feed with everything from this server (latest-direct.yml), for programs that cannot reach R2.
// never held in memory (the installer is ~300 MB and the service may use 512 MB), and a download that broke off can go on where it stopped.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { once } from 'node:events';

const NAME = /^[A-Za-z0-9][\w.-]*$/;
/** what a page in each language says; the language comes from the browser's Accept-Language */
const TEXT: Record<
  string,
  [title: string, get: string, info: string, check: string, web: string, none: string, other: string]
> = {
  zh: [
    '下载 JustChat',
    '下载 Windows 版',
    '64 位 Windows 10 和 11，处理器需要 AVX2。安装后会自动更新。',
    '校验值（SHA-256）',
    '不想安装？直接在浏览器里使用',
    '暂时没有可下载的版本。',
    '下载不了？从另一个地址下载',
  ],
  en: [
    'Download JustChat',
    'Download for Windows',
    '64-bit Windows 10 and 11, a processor with AVX2. It updates itself once installed.',
    'Checksum (SHA-256)',
    'Rather not install anything? Use it in your browser',
    'Nothing to download yet.',
    'Not working? Download from another address',
  ],
  ja: [
    'JustChat のダウンロード',
    'Windows 版をダウンロード',
    '64 ビットの Windows 10・11、AVX2 対応のプロセッサーが必要です。インストール後は自動で更新されます。',
    'チェックサム（SHA-256）',
    'インストールせずにブラウザーで使う',
    'ダウンロードできるバージョンはまだありません。',
    'ダウンロードできないときは別のアドレスから',
  ],
  ko: [
    'JustChat 다운로드',
    'Windows용 다운로드',
    '64비트 Windows 10·11, AVX2를 지원하는 프로세서가 필요합니다. 설치 후에는 자동으로 업데이트됩니다.',
    '체크섬(SHA-256)',
    '설치하지 않고 브라우저에서 쓰기',
    '아직 내려받을 수 있는 버전이 없습니다.',
    '다운로드가 안 되나요? 다른 주소에서 받기',
  ],
  ru: [
    'Скачать JustChat',
    'Скачать для Windows',
    '64-битная Windows 10 и 11, процессор с AVX2. После установки обновляется сама.',
    'Контрольная сумма (SHA-256)',
    'Не хотите ничего устанавливать? Откройте в браузере',
    'Пока нечего скачивать.',
    'Не скачивается? Скачать с другого адреса',
  ],
  id: [
    'Unduh JustChat',
    'Unduh untuk Windows',
    'Windows 10 dan 11 64-bit, prosesor dengan AVX2. Setelah dipasang, aplikasi memperbarui dirinya sendiri.',
    'Checksum (SHA-256)',
    'Tidak ingin memasang apa pun? Pakai di browser',
    'Belum ada yang bisa diunduh.',
    'Tidak bisa? Unduh dari alamat lain',
  ],
  th: [
    'ดาวน์โหลด JustChat',
    'ดาวน์โหลดสำหรับ Windows',
    'Windows 10 และ 11 แบบ 64 บิต โปรเซสเซอร์ที่รองรับ AVX2 ติดตั้งแล้วจะอัปเดตเอง',
    'ค่าตรวจสอบ (SHA-256)',
    'ไม่อยากติดตั้ง? ใช้ในเบราว์เซอร์ได้เลย',
    'ยังไม่มีเวอร์ชันให้ดาวน์โหลด',
    'ดาวน์โหลดไม่ได้? ดาวน์โหลดจากที่อยู่อื่น',
  ],
  vi: [
    'Tải JustChat',
    'Tải cho Windows',
    'Windows 10 và 11 bản 64 bit, bộ xử lý hỗ trợ AVX2. Sau khi cài, phần mềm tự cập nhật.',
    'Mã kiểm tra (SHA-256)',
    'Không muốn cài? Dùng ngay trên trình duyệt',
    'Chưa có phiên bản để tải.',
    'Không tải được? Tải từ địa chỉ khác',
  ],
};
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export class Downloads {
  private sums = new Map<string, { key: string; sum: Promise<string> }>();
  private dir: string;
  private count: (k: string) => void;
  constructor(dir: string, count: (k: string) => void = () => {}) {
    this.dir = dir;
    this.count = count;
  }
  /** handles /download and /download/…; false for anything else */
  serve(q: http.IncomingMessage, r: http.ServerResponse, p: string): boolean {
    if (p !== '/download' && !p.startsWith('/download/')) return false;
    if (p === '/download') {
      r.writeHead(301, { location: '/download/' });
      return (void r.end(), true);
    }
    let name = p.slice('/download/'.length);
    if (!name) return (this.count('download.page'), void this.page(q, r), true);
    // everything from this server, not from R2: the feed new programs fall back to, and the page's other address
    const direct = name.startsWith('direct/');
    if (direct) name = name.slice('direct/'.length);
    const disk =
      direct && name === 'latest.yml' && fs.existsSync(path.join(this.dir, 'latest-direct.yml'))
        ? 'latest-direct.yml'
        : name;
    const f = path.join(this.dir, disk);
    let st: fs.Stats | undefined;
    try {
      st = NAME.test(disk) ? fs.statSync(f) : undefined;
    } catch {
      /* not there */
    }
    if (!st?.isFile()) {
      r.writeHead(404, { 'content-type': 'text/plain' });
      return (void r.end('Not found'), true);
    }
    const tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`,
      head: Record<string, string> = {
        'content-type': name.endsWith('.yml') ? 'text/yaml; charset=utf-8' : 'application/octet-stream',
        'accept-ranges': 'bytes',
        etag: tag,
        // latest.yml says what is current and changes; everything else carries its version in the name
        'cache-control': name.endsWith('.yml') ? 'no-cache' : 'public, max-age=86400',
        'x-content-type-options': 'nosniff',
      };
    if (q.headers['if-none-match'] === tag) {
      r.writeHead(304, head);
      return (void r.end(), true);
    }
    // one range is sent as asked (a broken download goes on); several in one answer (multipart/byteranges) are how an installed program fetches
    // only the parts of a new installer that changed: 1 to 3 MB instead of 150, which matters most where the line to us is slow
    const ranges = parseRanges(String(q.headers.range ?? ''), st.size);
    if (ranges === 'bad') {
      r.writeHead(416, { 'content-range': `bytes */${st.size}` });
      return (void r.end(), true);
    }
    const from = ranges?.[0][0] ?? 0;
    // installed programs ask for latest.yml when they look for updates; a download is counted where it begins, an update by its parts
    if (name === 'latest.yml') this.count('update.check');
    else if (name.endsWith('.exe') && q.method !== 'HEAD')
      this.count(ranges && ranges.length > 1 ? 'update.parts' : from === 0 ? 'download' : 'download.resumed');
    if (ranges && ranges.length > 1) {
      const b = 'jt' + Math.random().toString(36).slice(2, 14),
        heads = ranges.map(
          ([a, z]) =>
            `--${b}\r\ncontent-type: ${head['content-type']}\r\ncontent-range: bytes ${a}-${z}/${st.size}\r\n\r\n`,
        ),
        tail = `--${b}--\r\n`;
      head['content-type'] = `multipart/byteranges; boundary=${b}`;
      head['content-length'] = String(
        ranges.reduce((n, [a, z], i) => n + Buffer.byteLength(heads[i]) + (z - a + 1) + 2, Buffer.byteLength(tail)),
      );
      r.writeHead(206, head);
      if (q.method === 'HEAD') return (void r.end(), true);
      void (async () => {
        try {
          for (const [i, [a, z]] of ranges.entries()) {
            if (r.destroyed) return;
            r.write(heads[i]);
            for await (const c of fs.createReadStream(f, { start: a, end: z })) if (!r.write(c)) await once(r, 'drain');
            r.write('\r\n');
          }
          r.end(tail);
        } catch {
          r.destroy();
        }
      })();
      return true;
    }
    const to = ranges?.[0][1] ?? st.size - 1;
    if (ranges) head['content-range'] = `bytes ${from}-${to}/${st.size}`;
    head['content-length'] = String(to - from + 1);
    r.writeHead(ranges ? 206 : 200, head);
    if (q.method === 'HEAD') return (void r.end(), true);
    const s = fs.createReadStream(f, { start: from, end: to });
    s.on('error', () => r.destroy());
    r.on('close', () => s.destroy());
    s.pipe(r);
    return true;
  }
  /** what latest.yml says: the installer, its size, its date */
  private latest() {
    try {
      const y = fs.readFileSync(path.join(this.dir, 'latest.yml'), 'utf8'),
        v = /^version:\s*(\S+)/m.exec(y)?.[1],
        file = /^path:\s*(\S+)/m.exec(y)?.[1],
        date = /^releaseDate:\s*'?([^'\n]+)/m.exec(y)?.[1];
      if (!v || !file || !NAME.test(file)) return undefined;
      const st = fs.statSync(path.join(this.dir, file)),
        far = /^\s*-?\s*url:\s*(https:\/\/[^\s/]+\/[^\s]*?)([^/\s]+)\s*$/m.exec(y);
      return {
        v,
        file,
        size: st.size,
        date: date?.slice(0, 10),
        key: `${file}:${st.size}:${st.mtimeMs}`,
        // the same installer on R2, fetched there in several parts at once (resources/get.html)
        fast: far && far[2] === file ? `${far[1]}get.html#${file}` : undefined,
      };
    } catch {
      return undefined;
    }
  }
  private sha256(file: string, key: string) {
    let s = this.sums.get(file);
    if (!s || s.key !== key) {
      const h = createHash('sha256'),
        sum = new Promise<string>((ok, no) =>
          fs
            .createReadStream(path.join(this.dir, file))
            .on('data', c => h.update(c))
            .on('end', () => ok(h.digest('hex')))
            .on('error', no),
        );
      sum.catch(() => this.sums.delete(file));
      this.sums.set(file, (s = { key, sum }));
    }
    return s.sum;
  }
  private async page(q: http.IncomingMessage, r: http.ServerResponse) {
    const want = String(q.headers['accept-language'] ?? '')
        .toLowerCase()
        .split(',')
        .map(x => x.trim().slice(0, 2)),
      lang = want.find(l => TEXT[l]) ?? 'en',
      [title, get, info, check, web, none, other] = TEXT[lang],
      l = this.latest(),
      sum = l ? await this.sha256(l.file, l.key).catch(() => '') : '';
    const body = l
      ? `<a class="get" href="${esc(l.fast ?? '/download/' + l.file)}">${esc(get)}</a>
<p class="sub">JustChat ${esc(l.v)} · ${Math.round(l.size / 1048576)} MB${l.date ? ' · ' + esc(l.date) : ''}</p>
<p>${esc(info)}</p>
${l.fast ? `<p><a href="/download/direct/${esc(l.file)}">${esc(other)}</a></p>` : ''}
${sum ? `<p class="sum">${esc(check)}<br><code>${sum}</code></p>` : ''}`
      : `<p>${esc(none)}</p>`;
    const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="icon" href="/icon.png">
<style>
:root{color-scheme:light dark;--bg:#f4f2f7;--panel:#fff;--ink:#2d2438;--dim:#6f6680;--brand:oklch(72% .17 38);--brand-ink:oklch(24% .05 300)}
@media (prefers-color-scheme:dark){:root{--bg:#1c1724;--panel:#26202f;--ink:#efecf3;--dim:#a49cb0}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,"Segoe UI","Microsoft YaHei",sans-serif}
main{background:var(--panel);border-radius:16px;padding:36px 40px;max-width:520px;margin:24px;box-shadow:0 8px 30px #0001}
h1{margin:0 0 20px;font-size:26px;display:flex;align-items:center;gap:12px}h1 img{width:40px;height:40px}
.get{display:inline-block;background:var(--brand);color:var(--brand-ink);text-decoration:none;font-weight:600;padding:12px 22px;border-radius:12px}
.sub,.sum,p{color:var(--dim)}.sub{margin:8px 0 18px}code{font-size:12px;word-break:break-all}a{color:inherit}
</style></head><body><main>
<h1><img src="/logo.svg" alt="">${esc(title)}</h1>
${body}
<p><a href="/">${esc(web)}</a> · <a href="/licenses.txt">Licenses</a></p>
</main></body></html>`;
    r.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      'content-security-policy':
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    r.end(q.method === 'HEAD' ? undefined : html);
  }
}

/** `Range: bytes=…`: undefined for none or one we do not understand (the whole file), 'bad' for nothing inside the file, else the parts in order.
 *  At most 400 parts, as the updater asks for (it splits bigger requests); more is answered with the whole file. */
export function parseRanges(h: string, size: number): [number, number][] | 'bad' | undefined {
  const m = /^bytes=([\d\s,-]+)$/.exec(h.trim());
  if (!m) return undefined;
  const out: [number, number][] = [];
  for (const p of m[1].split(',')) {
    const x = /^\s*(\d*)-(\d*)\s*$/.exec(p);
    if (!x || (!x[1] && !x[2])) return undefined;
    const a = x[1] ? +x[1] : Math.max(0, size - +x[2]),
      z = x[1] && x[2] ? Math.min(+x[2], size - 1) : size - 1;
    if (x[1] && x[2] && +x[2] < +x[1]) return undefined;
    if (a < size && a <= z) out.push([a, z]);
  }
  if (!out.length) return 'bad';
  return out.length > 400 ? undefined : out;
}
