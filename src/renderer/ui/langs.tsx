// Choosing languages when there are many: a few likely ones at hand, every other one a search away. Experimental languages are offered, apart.
import { useMemo, useRef, useState } from 'react';
import { app } from '../app.ts';
import { LANG, LANGS, type Lang } from '../../shared/langs.ts';
import { Dialog, EAGER, I, useApp, useT } from './common.tsx';

/** The name of a language in the interface's language ("土耳其语"), next to its own name ("Türkçe"). */
const names = new Map<string, Intl.DisplayNames | undefined>();
export function langName(l: Lang, ui: string): string {
  if (!names.has(ui))
    try {
      names.set(ui, new Intl.DisplayNames([ui], { type: 'language' }));
    } catch {
      names.set(ui, undefined);
    }
  const n = names.get(ui)?.of(l);
  return n && n !== l ? n : LANG[l].native;
}
const en = (l: Lang) => langName(l, 'en');
/** What this device says it speaks, as far as we know those languages. */
const device = (): Lang[] =>
  [...new Set((navigator.languages ?? [navigator.language]).map(x => x.toLowerCase().split('-')[0]))].filter(
    (x): x is Lang => x in LANG,
  );
/** Most people find their language among these without searching. */
const COMMON: Lang[] = ['en', 'zh', 'es', 'ja', 'ko', 'pt', 'fr', 'de'];
/** The languages to show at once: the chosen ones, then those of this person and this device, then common ones. */
export function likely(chosen: Lang[], n = 6): Lang[] {
  const s = app.state,
    l = [...chosen, ...s.me.hears, ...device(), ...(s.set.ui in LANG ? [s.set.ui as Lang] : []), ...COMMON];
  return [...new Set(l)].filter(x => x in LANG).slice(0, Math.max(n, chosen.length));
}

/** The small mark beside an experimental language. */
export const Beta = ({ l }: { l: Lang }) => {
  const t = useT();
  return LANG[l].beta ? <small className="beta">{t('lang.beta')}</small> : null;
};

/** One language, picked from a few at hand or from all of them. */
export function LangOne({
  value,
  set,
  label,
  big,
}: {
  value: Lang;
  set: (l: Lang) => void;
  label: string;
  big?: boolean;
}) {
  const t = useT(),
    [find, setFind] = useState(false),
    // what was at hand stays where it was while somebody clicks through it
    [shown] = useState(() => likely([value])),
    list = shown.includes(value) ? shown : [value, ...shown.slice(0, -1)];
  return (
    <>
      <div className={'chips' + (big ? ' big' : '')} role="radiogroup" aria-label={label}>
        {list.map(l => (
          <button
            type="button"
            key={l}
            role="radio"
            aria-checked={value === l}
            lang={l}
            className={'chip ' + (value === l ? 'on' : '')}
            onClick={() => set(l)}
          >
            {LANG[l].native}
            <Beta l={l} />
          </button>
        ))}
        <button type="button" className="chip more" onClick={() => setFind(true)}>
          <I n="globe" s={15} />
          {t('lang.more')}
        </button>
      </div>
      {find && (
        <LangFinder
          title={label}
          on={[value]}
          pick={l => {
            set(l);
            setFind(false);
          }}
          close={() => setFind(false)}
        />
      )}
    </>
  );
}

/** Several languages: the chosen ones, each removable, and a way to add another. */
export function LangMany({ on, set, not, label }: { on: Lang[]; set: (l: Lang[]) => void; not?: Lang; label: string }) {
  const t = useT(),
    [find, setFind] = useState(false);
  return (
    <>
      <div className="chips" aria-label={label}>
        {on.map(l => (
          <button
            type="button"
            key={l}
            lang={l}
            className="chip on"
            aria-label={`${LANG[l].native} – ${t('remove')}`}
            onClick={() => set(on.filter(x => x !== l))}
          >
            {LANG[l].native}
            <Beta l={l} />
            <I n="x" s={13} />
          </button>
        ))}
        <button type="button" className="chip more" onClick={() => setFind(true)}>
          <I n="plus" s={15} />
          {t('lang.add')}
        </button>
      </div>
      {find && (
        <LangFinder
          title={label}
          on={on}
          not={not}
          many
          pick={l => set(on.includes(l) ? on.filter(x => x !== l) : [...on, l])}
          close={() => setFind(false)}
        />
      )}
    </>
  );
}

/** Every language, searchable by its own name, its name in the interface language, its English name and its code. */
export function LangFinder({
  title,
  on,
  not,
  many,
  pick,
  close,
}: {
  title: string;
  on: Lang[];
  not?: Lang;
  many?: boolean;
  pick: (l: Lang) => void;
  close: () => void;
}) {
  const s = useApp(),
    t = useT(),
    ui = s.set.ui,
    [q, setQ] = useState(''),
    box = useRef<HTMLInputElement>(null),
    all = useMemo(() => {
      const c = new Intl.Collator(ui);
      return LANGS.map(l => l.code)
        .filter(l => l !== not)
        .sort((a, b) => c.compare(langName(a, ui), langName(b, ui)));
    }, [ui, not]),
    key = q.trim().toLowerCase(),
    match = (l: Lang) =>
      [LANG[l].native, langName(l, ui), en(l), l].some(x => x.toLowerCase().includes(key)) ||
      (key.length > 1 && LANG[l].native.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').includes(key)),
    found = key ? all.filter(match) : all,
    top = key ? [] : likely(on, 4).filter(l => l !== not),
    usual = found.filter(l => !LANG[l].beta && !top.includes(l)),
    beta = found.filter(l => LANG[l].beta && !top.includes(l));
  const row = (l: Lang) => {
    const sel = on.includes(l),
      local = langName(l, ui);
    return (
      <button
        type="button"
        key={l}
        role={many ? 'checkbox' : 'radio'}
        aria-checked={sel}
        className={'langrow' + (sel ? ' on' : '')}
        onClick={() => pick(l)}
      >
        <span lang={l} dir={LANG[l].rtl ? 'rtl' : undefined}>
          {LANG[l].native}
        </span>
        {local !== LANG[l].native && <small>{local}</small>}
        {sel && <I n="check" s={18} />}
      </button>
    );
  };
  return (
    <Dialog title={title} onClose={close} kind="langs">
      <input
        ref={box}
        type="search"
        className="langsearch"
        placeholder={t('lang.search')}
        aria-label={t('lang.search')}
        autoFocus={EAGER}
        value={q}
        onChange={e => setQ(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && found.length) {
            e.preventDefault();
            pick(found[0]);
          }
        }}
      />
      <div className="langlist" role={many ? 'group' : 'radiogroup'} aria-label={title}>
        {!!top.length && (
          <>
            <h4>{t('lang.suggested')}</h4>
            {top.map(row)}
            <h4>{t('lang.all')}</h4>
          </>
        )}
        {usual.map(row)}
        {!!beta.length && (
          <>
            <h4>
              {t('lang.beta.t')}
              <small>{t('lang.beta.d')}</small>
            </h4>
            {beta.map(row)}
          </>
        )}
        {!found.length && <p className="sub">{t('lang.none')}</p>}
      </div>
      {many && (
        <footer className="acts">
          <button type="button" className="btn main" onClick={close}>
            {t('done')}
          </button>
        </footer>
      )}
    </Dialog>
  );
}
