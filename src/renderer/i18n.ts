// One file per language in locales/. Missing texts fall back to English, so a new translation can start small.
import zh from './locales/zh.json' with { type: 'json' };
import en from './locales/en.json' with { type: 'json' };
import ja from './locales/ja.json' with { type: 'json' };
import ko from './locales/ko.json' with { type: 'json' };
import ru from './locales/ru.json' with { type: 'json' };
import id from './locales/id.json' with { type: 'json' };
import th from './locales/th.json' with { type: 'json' };
import vi from './locales/vi.json' with { type: 'json' };
export type Key = keyof typeof en;
export const TEXTS = { zh, en, ja, ko, ru, id, th, vi } satisfies Record<string, Partial<Record<Key, string>>>;
export type UiLang = keyof typeof TEXTS;
export function preferredUi(languages: readonly string[] | undefined, locale: string): UiLang {
  for (const tag of [...(languages ?? []), locale]) {
    const base = tag.trim().toLowerCase().split(/[-_]/)[0];
    const ui = UI_LANGS.find(([code]) => code === base)?.[0];
    if (ui) return ui;
  }
  return 'en';
}
export const UI_LANGS: [UiLang, string][] = [
  ['zh', '简体中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['ru', 'Русский'],
  ['id', 'Bahasa Indonesia'],
  ['th', 'ไทย'],
  ['vi', 'Tiếng Việt'],
];
export const makeT = (l: UiLang) => {
  const own: Record<string, string> = TEXTS[l] ?? en;
  const eng = en as Record<string, string>,
    web = !!(globalThis as any).jt?.web;
  // "key@web": the same text where the desktop program speaks of "this computer" or of something a browser does not have
  return (k: string, v?: Record<string, string | number>): string =>
    ((web ? (own[k + '@web'] ?? eng[k + '@web']) : undefined) ?? own[k] ?? eng[k] ?? k).replace(/\{(\w)\}/g, (_, n) =>
      String(v?.[n] ?? ''),
    );
};
export type TFn = ReturnType<typeof makeT>;
