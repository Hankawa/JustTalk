// Countries whose everyday speech differs enough that a translator should know: "tomar" is drinking in Mexico, "pedo" is no fart there.
// Only languages spoken in several countries; the names come from the browser (Intl.DisplayNames), in the language of the interface.
import type { Lang } from './langs.ts';
export const REGIONS: Partial<Record<Lang, string[]>> = {
  es: ['MX', 'ES', 'AR', 'CO', 'CL', 'PE', 'VE', 'CU', 'EC', 'US'],
  en: ['US', 'GB', 'AU', 'CA', 'IE', 'NZ', 'IN', 'ZA', 'SG', 'PH', 'NG'],
  pt: ['BR', 'PT', 'AO', 'MZ'],
  fr: ['FR', 'CA', 'BE', 'CH', 'SN', 'CI'],
  de: ['DE', 'AT', 'CH'],
  it: ['IT', 'CH'],
};
/** Is this where somebody can speak this language like the people there do? */
export const speaksThere = (lang: Lang, region: string | undefined) => !!region && !!REGIONS[lang]?.includes(region);
/** A language as spoken in one country, in the interface's language: "English (UK)", "Spanish (Mexico)". This is what `from` is to others:
 *  the variant of somebody's language, not where they live. */
export function variantName(lang: Lang, region: string, ui: string): string {
  try {
    const n = new Intl.DisplayNames([ui], { type: 'language', languageDisplay: 'standard', style: 'short' }).of(
      `${lang}-${region}`,
    );
    if (n) return n.charAt(0).toLocaleUpperCase(ui) + n.slice(1);
  } catch {}
  return `${lang} (${region})`;
}
export function regionName(region: string, ui: string): string {
  try {
    return new Intl.DisplayNames([ui], { type: 'region' }).of(region) ?? region;
  } catch {
    return region;
  }
}
