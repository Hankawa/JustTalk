// Announcements from the operator to everybody who uses JustChat (0.6.14): progress, thanks, new features, maintenance. Written on /admin, kept in
// one small file, handed out at /api/news to the desktop program and the browser version alike. No accounts, no tracking: programs fetch the list
// and remember on their own which ones they have read.
//
// How each shows (src/renderer/ui/news.tsx): `note` a card on the home page until closed; `feature` a one-time introduction after the program starts,
// never during a call (with `ver`, the desktop version that brings it: older desktops show it in the update hint instead); `alert` a thin strip at the
// top until closed, never during a call. Texts by language; a program shows its own language, else translates one that is there.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export interface News {
  id: string;
  /** when it was first published */ at: number;
  /** when it was last changed: a changed one shows again */ edited: number;
  level: 'note' | 'feature' | 'alert';
  /** title and text by language (zh, en, ja …) */ title: Record<string, string>;
  text: Record<string, string>;
  /** the desktop version that brings what it introduces */ ver?: string;
  /** a page to read more */ link?: string;
  /** shown until then; none: until withdrawn */ until?: number;
  /** only for the desktop program or only for the browser version */ only?: 'desktop' | 'web';
}
const LEVELS = ['note', 'feature', 'alert'] as const;
const clean = (o: unknown, n: number) => {
  const out: Record<string, string> = {};
  if (o && typeof o === 'object')
    for (const [k, v] of Object.entries(o))
      if (/^[a-z]{2}$/.test(k) && typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, n);
  return out;
};
export class NewsBoard {
  private file: string;
  private items: News[] = [];
  constructor(dir: string) {
    this.file = path.join(dir, 'news.json');
    try {
      this.items = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.items = [];
    }
  }
  private write() {
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.items, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  /** What programs are given: published, not expired, newest first. */
  live(now = Date.now()): News[] {
    return this.items.filter(n => !n.until || n.until > now).sort((a, b) => b.at - a.at);
  }
  /** For /admin: everything, withdrawn ones are gone. */
  all(): News[] {
    return [...this.items].sort((a, b) => b.at - a.at);
  }
  /** Publishes a new one or changes one; a change shows again to those who closed it. */
  save(b: any, now = Date.now()): News {
    const title = clean(b?.title, 120),
      text = clean(b?.text, 2000);
    if (!Object.keys(title).length || !LEVELS.includes(b?.level)) throw new Error('news');
    const old = this.items.find(n => n.id === b?.id),
      until = Number(b?.until),
      n: News = {
        id: old?.id ?? randomBytes(6).toString('hex'),
        at: old?.at ?? now,
        edited: now,
        level: b.level,
        title,
        text,
        ...(/^\d+\.\d+\.\d+$/.test(String(b?.ver ?? '')) ? { ver: String(b.ver) } : {}),
        ...(/^https:\/\/[^\s"<>]+$/.test(String(b?.link ?? '')) ? { link: String(b.link).slice(0, 300) } : {}),
        ...(until > now ? { until } : {}),
        ...(b?.only === 'desktop' || b?.only === 'web' ? { only: b.only } : {}),
      };
    this.items = [n, ...this.items.filter(x => x.id !== n.id)].slice(0, 100);
    this.write();
    return n;
  }
  withdraw(id: string) {
    this.items = this.items.filter(n => n.id !== id);
    this.write();
  }
}
