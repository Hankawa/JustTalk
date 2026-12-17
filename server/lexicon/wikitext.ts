// Reads the few parts of a Wiktionary entry that a translator needs: which senses belong to a place or to slang, and what they mean in English.
// Wiktionary's own definition service drops the labels ("Mexico", "slang"), so the raw entry is read instead.
export interface Sense {
  /** English explanation, short */ gloss: string;
  labels: string[];
}
const HEAD = /^==\s*([^=]+?)\s*==\s*$/;
/** The section of one language. */
export function section(text: string, language: string): string {
  const lines = text.split('\n');
  let on = false;
  const out: string[] = [];
  for (const l of lines) {
    const h = HEAD.exec(l);
    if (h) {
      on = h[1] === language;
      continue;
    }
    if (on) out.push(l);
  }
  return out.join('\n');
}
/** Turns wiki markup into plain words; templates that only point to other forms make the sense useless and return ''. */
export function plain(s: string): string {
  if (
    /\{\{\s*(?:[\w -]*form of|inflection of|alt form|alternative form of|plural of|female equivalent of|abbreviation of|misspelling of|obsolete|archaic)/i.test(
      s,
    )
  )
    return '';
  let t = s.replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, '');
  for (let i = 0; i < 4; i++)
    t = t.replace(/\{\{([^{}]*)\}\}/g, (_, inner: string) => {
      const [name, ...args] = inner.split('|').map(x => x.trim()),
        pos = args.filter(a => !a.includes('='));
      switch (name.toLowerCase()) {
        case 'l':
        case 'm':
        case 'll':
        case 'w':
        case 'vern':
        case 'taxlink':
          return name === 'w' || name === 'vern' || name === 'taxlink' ? (pos[0] ?? '') : (pos[1] ?? '');
        case 'gloss':
        case 'gl':
          return `(${pos[0] ?? ''})`;
        case 'q':
        case 'qual':
        case 'qualifier':
        case 'i':
          return `(${pos.join(', ')})`;
        case 'ng':
        case 'non-gloss definition':
        case 'n-g':
          return pos[0] ?? '';
        default:
          return '';
      }
    });
  t = t
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\(\s*\)/g, '')
    .trim()
    .replace(/^[,;:.\s]+|[,;:\s]+$/g, '');
  return t;
}
/** Definitions of a language section, with their labels. */
export function senses(sec: string): Sense[] {
  const out: Sense[] = [];
  for (const l of sec.split('\n')) {
    if (!/^#\s/.test(l)) continue;
    const labels = [...l.matchAll(/\{\{\s*(?:lb|lbl|label|tlb)\s*\|[^|}]*\|([^}]*)\}\}/g)].flatMap(m =>
      m[1].split('|').map(x => x.trim()),
    );
    const gloss = plain(l.slice(1).replace(/\{\{\s*(?:lb|lbl|label|tlb)\s*\|[^}]*\}\}/g, ''));
    if (gloss && gloss.length >= 2) out.push({ gloss: gloss.slice(0, 140), labels });
  }
  return out;
}
/** Chinese headwords: the simplified form of a traditional entry, from {{zh-forms|s=...}}. */
export function simplified(text: string): string | undefined {
  return /\{\{\s*zh-forms[^}]*\|\s*s\s*=\s*([^|}\s]+)/.exec(text)?.[1];
}
