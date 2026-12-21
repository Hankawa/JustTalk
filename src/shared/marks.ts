// The mark beside somebody's picture: where their own language comes from, as a flag. Chinese of every kind (simplified, traditional,
// Cantonese) is China, as the owner decided; a language spoken in one main country is that country; one spoken in several shows the country
// the person chose (`from`, the same one translation reads their slang by: regions.ts) and otherwise its code, never a guessed flag.
// First join takes a country from the device only when it is reliable (docs/research/36-shown-language.md).
import type { Lang } from './langs.ts';
import { REGIONS, speaksThere } from './regions.ts';

/** The country of a language spoken mostly in one, or where most of those who grow up with it live. */
const HOME: Partial<Record<Lang, string>> = {
  zh: 'CN',
  yue: 'CN',
  ja: 'JP',
  ko: 'KR',
  th: 'TH',
  vi: 'VN',
  id: 'ID',
  ms: 'MY',
  tr: 'TR',
  pl: 'PL',
  sv: 'SE',
  nl: 'NL',
  ru: 'RU',
  hi: 'IN',
  it: 'IT',
  de: 'DE',
  fr: 'FR',
};
/** What to show for somebody whose own language is `lang`: a country (a flag), or the language's code when the country is not known. */
export function markOf(lang: Lang | undefined, from?: string): { country?: string; code: string } | undefined {
  if (!lang) return undefined;
  const country = lang === 'zh' || lang === 'yue' ? 'CN' : speaksThere(lang, from) ? from : HOME[lang];
  return { country, code: lang.toUpperCase() };
}

/** Time zones of the countries in REGIONS: a second witness for a device that says "en-US" only because that is everybody's default. */
const ZONES: [RegExp, string][] = [
  [
    /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Juneau|Sitka|Nome|Adak|Indiana\/|Kentucky\/|North_Dakota\/|Menominee|Metlakatla|Yakutat)|^Pacific\/Honolulu$/,
    'US',
  ],
  [
    /^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal|Moncton|Whitehorse|Yellowknife|Iqaluit|Glace_Bay|Goose_Bay|Swift_Current|Dawson_Creek|Fort_Nelson|Rankin_Inlet|Cambridge_Bay|Inuvik|Atikokan|Creston|Resolute)$/,
    'CA',
  ],
  [/^Europe\/(London|Belfast)$/, 'GB'],
  [/^Europe\/Dublin$/, 'IE'],
  [/^Australia\//, 'AU'],
  [/^Pacific\/(Auckland|Chatham)$/, 'NZ'],
  [/^Asia\/(Kolkata|Calcutta)$/, 'IN'],
  [/^Africa\/Johannesburg$/, 'ZA'],
  [/^Asia\/Singapore$/, 'SG'],
  [/^Asia\/Manila$/, 'PH'],
  [/^Africa\/Lagos$/, 'NG'],
  [
    /^America\/(Mexico_City|Cancun|Monterrey|Tijuana|Merida|Chihuahua|Hermosillo|Mazatlan|Matamoros|Bahia_Banderas|Ojinaga|Ciudad_Juarez)$/,
    'MX',
  ],
  [/^(Europe\/Madrid|Atlantic\/Canary|Africa\/Ceuta)$/, 'ES'],
  [/^America\/(Argentina\/|Buenos_Aires$)/, 'AR'],
  [/^America\/Bogota$/, 'CO'],
  [/^(America\/(Santiago|Punta_Arenas)|Pacific\/Easter)$/, 'CL'],
  [/^America\/Lima$/, 'PE'],
  [/^America\/Caracas$/, 'VE'],
  [/^America\/Havana$/, 'CU'],
  [/^(America\/Guayaquil|Pacific\/Galapagos)$/, 'EC'],
  [
    /^America\/(Sao_Paulo|Fortaleza|Recife|Bahia|Belem|Manaus|Cuiaba|Campo_Grande|Porto_Velho|Boa_Vista|Rio_Branco|Araguaina|Maceio|Santarem|Noronha|Eirunepe)$/,
    'BR',
  ],
  [/^(Europe\/Lisbon|Atlantic\/(Madeira|Azores))$/, 'PT'],
  [/^Africa\/Luanda$/, 'AO'],
  [/^Africa\/Maputo$/, 'MZ'],
  [/^Europe\/Paris$/, 'FR'],
  [/^Europe\/Brussels$/, 'BE'],
  [/^Europe\/Zurich$/, 'CH'],
  [/^Africa\/Dakar$/, 'SN'],
  [/^Africa\/Abidjan$/, 'CI'],
  [/^Europe\/(Berlin|Busingen)$/, 'DE'],
  [/^Europe\/Vienna$/, 'AT'],
  [/^Europe\/Rome$/, 'IT'],
];
export const zoneCountry = (tz: string | undefined) => (tz ? ZONES.find(([re]) => re.test(tz))?.[1] : undefined);
/** Regions a device names although many who use it live elsewhere: the default of the language in browsers and systems. */
const DEFAULTISH: Partial<Record<Lang, string>> = { en: 'US', es: 'ES', pt: 'BR', fr: 'FR', de: 'DE', it: 'IT' };

/** Where somebody speaks `lang`, from the device's language tags ("en-GB") and time zone: only when it is reliable. A region other than the
 *  language's usual default is taken as the person's choice; the default ("en-US") only when the time zone agrees. */
export function guessRegion(lang: Lang, tags: readonly string[], tz?: string): string | undefined {
  const list = REGIONS[lang];
  if (!list) return undefined;
  const zone = zoneCountry(tz);
  for (const raw of tags) {
    const p = String(raw ?? '')
      .replace(/_/g, '-')
      .split('-');
    if (p[0].toLowerCase() !== lang) continue;
    const r = p
      .slice(1)
      .find(x => /^[A-Za-z]{2}$/.test(x))
      ?.toUpperCase();
    if (!r || !list.includes(r)) continue;
    if (r !== DEFAULTISH[lang] || zone === r) return r;
  }
  return undefined;
}
/** A few countries to offer when the device cannot tell: where its time zone and its tags point first, then the largest. */
export function regionChoices(lang: Lang, tags: readonly string[], tz?: string, n = 4): string[] {
  const list = REGIONS[lang] ?? [],
    named = tags
      .map(t =>
        String(t ?? '')
          .replace(/_/g, '-')
          .split('-'),
      )
      .filter(p => p[0].toLowerCase() === lang)
      .map(p =>
        p
          .slice(1)
          .find(x => /^[A-Za-z]{2}$/.test(x))
          ?.toUpperCase(),
      );
  return [...new Set([zoneCountry(tz), ...named, ...list])]
    .filter((r): r is string => !!r && list.includes(r))
    .slice(0, n);
}
