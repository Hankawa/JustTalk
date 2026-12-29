import { useMemo, useState } from 'react';
import { app } from '../app.ts';
import {
  captionFamily,
  defaultCaptionLook,
  KNOWN_FONTS,
  normalLook,
  SCRIPT_SAMPLES,
  type CaptionLook,
} from '../../shared/captions.ts';
import { I, Range, Switch, useApp, useT } from './common.tsx';

const look = () => normalLook(app.state.set.captions);
function put(change: Partial<CaptionLook>) {
  app.setSetting({ captions: normalLook({ ...look(), ...change }) });
}

/** Does this font draw the text itself? Drawn in front of a fallback, text the font lacks looks exactly like the fallback alone. Pixels are
 * compared, not widths: Chinese, Japanese and Korean characters are one em wide in every font. Two different fallbacks, so a font that is
 * itself the system's fallback for a script is not taken for missing. A font that is not installed draws nothing. */
const known = new Map<string, boolean>();
export function draws(font: string, text: string): boolean {
  const k = font + '\n' + text;
  const hit = known.get(k);
  if (hit !== undefined) return hit;
  const cv = document.createElement('canvas');
  cv.width = 560;
  cv.height = 48;
  const c = cv.getContext('2d', { willReadFrequently: true });
  if (!c) return true;
  const draw = (family: string) => {
    c.clearRect(0, 0, cv.width, cv.height);
    c.font = '32px ' + family;
    c.textBaseline = 'top';
    c.fillText(text, 2, 4);
    return c.getImageData(0, 0, cv.width, cv.height).data;
  };
  const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    for (let i = 3; i < a.length; i += 4) if (a[i] !== b[i]) return false;
    return true;
  };
  const q = '"' + font + '", ';
  const ok = !(same(draw(q + 'sans-serif'), draw('sans-serif')) && same(draw(q + 'serif'), draw('serif')));
  known.set(k, ok);
  return ok;
}

type FontAccess = { queryLocalFonts?: () => Promise<{ family: string }[]> };

/** The scripts worth checking: those of the languages this person hears and speaks, then the rest of the sample. */
function scriptsFor(langs: string[]): string[] {
  const order = [...new Set([...langs.filter(l => SCRIPT_SAMPLES[l]), ...Object.keys(SCRIPT_SAMPLES)])];
  return order.slice(0, 7);
}

export function CaptionSettings() {
  const s = useApp(),
    t = useT(),
    l = normalLook(s.set.captions),
    [local, setLocal] = useState<string[]>(),
    [reading, setReading] = useState(false),
    access = window as unknown as FontAccess;
  const fonts = useMemo(() => {
    const list = KNOWN_FONTS.map(f => f.name).filter(f => draws(f, 'Aa') || draws(f, SCRIPT_SAMPLES.zh));
    for (const f of local ?? []) if (!list.includes(f)) list.push(f);
    if (l.font && !list.includes(l.font)) list.unshift(l.font);
    return list;
  }, [local, l.font]);
  async function readLocal() {
    if (!access.queryLocalFonts) return;
    setReading(true);
    try {
      const all = await access.queryLocalFonts();
      setLocal([...new Set(all.map(f => f.family))].sort((a, b) => a.localeCompare(b)));
    } catch {
      app.toast('captions.fonts.denied');
    } finally {
      setReading(false);
    }
  }
  const langs = [...new Set([s.set.ui, ...s.me.hears, ...s.me.learning])] as string[];
  const scripts = scriptsFor(langs);
  // On Windows a font draws what it lacks through its own fallback chain, so per script nothing can be promised either way; what can be
  // told is a font that is not on this computer at all (chosen elsewhere, or removed since): captions then use the default.
  const absent = !!l.font && !scripts.some(k => draws(l.font, SCRIPT_SAMPLES[k]));
  const changed = l.font !== defaultCaptionLook.font || l.scale !== 1 || l.bold;
  return (
    <>
      <h3>{t('captions.look')}</h3>
      <p className="sub">{t('captions.look.d')}</p>
      <div className="field">
        <span>{t('captions.font')}</span>
        <div className="pair">
          <select aria-label={t('captions.font')} value={l.font} onChange={e => put({ font: e.target.value })}>
            <option value="">{t('captions.font.default')}</option>
            {fonts.map(f => (
              <option key={f} value={f} style={{ fontFamily: captionFamily({ font: f }) }}>
                {f}
              </option>
            ))}
          </select>
          {access.queryLocalFonts && !local && (
            <button type="button" className="btn soft" disabled={reading} onClick={() => void readLocal()}>
              <I n="search" s={17} />
              {t('captions.fonts.more')}
            </button>
          )}
        </div>
      </div>
      <Range
        label={t('captions.size')}
        v={l.scale}
        min={0.8}
        max={2}
        step={0.05}
        format={n => Math.round(n * 100) + '%'}
        set={scale => put({ scale })}
      />
      <Switch label={t('captions.bold')} on={l.bold} set={bold => put({ bold })} />
      <div
        className="cap-preview"
        style={{
          fontFamily: captionFamily(l, 'var(--ui-font)'),
          fontWeight: l.bold ? 600 : 400,
          fontSize: 16.5 * l.scale + 'px',
        }}
        aria-label={t('captions.preview')}
      >
        {scripts.map(k => (
          <p key={k} lang={k}>
            {SCRIPT_SAMPLES[k]}
          </p>
        ))}
      </div>
      {absent && <p className="sub">{t('captions.missing')}</p>}
      <div className="row">
        <span />
        <button
          type="button"
          className="btn soft"
          disabled={!changed}
          onClick={() => app.setSetting({ captions: { ...defaultCaptionLook } })}
        >
          <I n="undo" s={17} />
          {t('captions.reset')}
        </button>
      </div>
    </>
  );
}
