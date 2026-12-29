// How captions look wherever they are shown: the call transcript, subtitles over a shared screen, the desktop overlay (0.7.6).
// A chosen font only goes in front of the default stack: characters it does not have still come from a font that has them,
// so a Latin-only font can never leave Chinese, Thai or Korean captions as empty boxes.

export interface CaptionLook {
  /** a font family name, '' = the default for each language */
  font: string;
  /** size relative to the default, 0.8 to 2 */
  scale: number;
  bold: boolean;
}
export const defaultCaptionLook: CaptionLook = { font: '', scale: 1, bold: false };

/** The interface stack (styles.css :root): every script JustChat supports has a font in it on Windows, and system-ui elsewhere. */
export const BASE_STACK =
  "'Segoe UI Variable Text','Segoe UI','Microsoft YaHei UI','Yu Gothic UI','Malgun Gothic','Leelawadee UI',system-ui,sans-serif";

/** A family name as CSS can quote it; anything that could end the quoted name or the declaration is dropped. */
export function cleanFont(name: string): string {
  return name
    .replace(/["'\\;{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}
/** `base` must be a list of fonts (or var() of one): a CSS-wide keyword such as `inherit` is not allowed inside a list and would make the
 * browser drop the whole value, so the chosen font would never show (a 0.7.6 test build did exactly that). */
export function captionFamily(look: Partial<CaptionLook> | undefined, base = BASE_STACK): string {
  const b = /^\s*(inherit|initial|unset|revert|revert-layer)\s*$/i.test(base) ? BASE_STACK : base;
  const f = cleanFont(look?.font ?? '');
  return f ? `"${f}", ${b}` : b;
}
export const clampScale = (n: number) => Math.min(2, Math.max(0.8, Math.round((Number.isFinite(n) ? n : 1) * 20) / 20));
export function normalLook(x: Partial<CaptionLook> | undefined): CaptionLook {
  return {
    font: cleanFont(x?.font ?? ''),
    scale: clampScale(x?.scale ?? 1),
    bold: !!x?.bold,
  };
}

/** Fonts usually present on Windows (and their counterparts elsewhere), with the scripts they were made for. Offered before
 * the fonts of this computer are read, which needs a permission in browsers. */
export const KNOWN_FONTS: { name: string; for: string }[] = [
  { name: 'Microsoft YaHei UI', for: 'zh' },
  { name: 'SimHei', for: 'zh' },
  { name: 'KaiTi', for: 'zh' },
  { name: 'FangSong', for: 'zh' },
  { name: 'Microsoft JhengHei UI', for: 'zh' },
  { name: 'PingFang SC', for: 'zh' },
  { name: 'Noto Sans SC', for: 'zh' },
  { name: 'Yu Gothic UI', for: 'ja' },
  { name: 'Meiryo UI', for: 'ja' },
  { name: 'Hiragino Sans', for: 'ja' },
  { name: 'Malgun Gothic', for: 'ko' },
  { name: 'Apple SD Gothic Neo', for: 'ko' },
  { name: 'Leelawadee UI', for: 'th' },
  { name: 'Segoe UI', for: 'en' },
  { name: 'Arial', for: 'en' },
  { name: 'Verdana', for: 'en' },
  { name: 'Tahoma', for: 'en' },
  { name: 'Georgia', for: 'en' },
  { name: 'Times New Roman', for: 'en' },
  { name: 'Consolas', for: 'en' },
];

/** One short sample per script, to check which ones a font draws itself. */
export const SCRIPT_SAMPLES: Record<string, string> = {
  zh: '你好，准备好了吗',
  ja: 'こんにちは、カタカナ',
  ko: '안녕하세요 준비됐어',
  th: 'สวัสดีครับ พร้อมไหม',
  ru: 'Привет, готовы',
  vi: 'Tiếng Việt đã sẵn sàng',
  en: 'Ready to go?',
};
