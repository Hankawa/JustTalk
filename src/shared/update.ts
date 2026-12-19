// What the main process tells the window about new versions.
export type UpdateState =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'current'; at: number }
  | { state: 'error'; reason: 'offline' | 'unavailable' | 'damaged' | 'disk'; at: number; version?: string }
  | {
      state: 'available';
      version: string;
      notes: string;
      bytes: number;
      /** this version no longer works */ must?: boolean;
    }
  | {
      state: 'downloading';
      version: string;
      notes: string;
      /** what has to come over the network: the whole installer, or only its changed parts */ bytes: number;
      percent: number;
      /** over the last few seconds; 0 while nothing is known */ bps: number;
      /** received so far (0.6.5) */ got?: number;
    }
  | { state: 'ready'; version: string; notes: string; must?: boolean };

const TITLES = {
  zh: /^#+\s*(?:简体)?中文/,
  en: /^#+\s*English/i,
  ja: /^#+\s*日本語/,
  ko: /^#+\s*한국어/,
  ru: /^#+\s*Русский/i,
  id: /^#+\s*Bahasa Indonesia/i,
  th: /^#+\s*ไทย/,
  vi: /^#+\s*Tiếng Việt/i,
};
/** Release notes hold one section per language ("## 中文", "## English"...); everybody sees their own, English otherwise. */
export function notesFor(notes: string, lang: keyof typeof TITLES): string[] {
  const text = notes
    .replace(/<(h[1-6])[^>]*>/gi, '\n## ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<(?:\/p|br|\/li|\/h[1-6]|\/ul)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
  const lines = text.split(/\r?\n/).map(l => l.trim());
  const pick = (re: RegExp) => {
    const a = lines.findIndex(l => re.test(l));
    if (a < 0) return undefined;
    const b = lines.findIndex((l, i) => i > a && Object.values(TITLES).some(t => t.test(l)));
    return lines.slice(a + 1, b < 0 ? undefined : b);
  };
  return (pick(TITLES[lang]) ?? pick(TITLES.en) ?? lines)
    .map(l =>
      l
        .replace(/^(?:[-*•]|#+)\s*/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .trim(),
    )
    .filter(l => l && !/^-+$/.test(l))
    .slice(0, 24);
}
