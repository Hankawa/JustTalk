// After one press somebody new is in the conversation with a name and a language chosen for them. Two quiet lines in the call let them change
// either without leaving it: the name while it is still the given one, the language when what they say shows that the guess was wrong.
import { useEffect, useMemo, useState } from 'react';
import { app } from '../app.ts';
import { isDefaultName, spokenOther } from '../../shared/newcomer.ts';
import { I, IconBtn, useApp, useT } from './common.tsx';
import { langName } from './langs.tsx';
import { Flag } from './flag.tsx';
import { variantName } from '../../shared/regions.ts';

/** A short name for a country: "UK", "US"; whole names elsewhere. */
const shortRegion = (r: string, ui: string) => {
  try {
    return new Intl.DisplayNames([ui], { type: 'region', style: 'short' }).of(r) ?? r;
  } catch {
    return r;
  }
};
/** English, Spanish or Portuguese, and the device could not tell where: a few countries to tap, never needed to join. Stays while the page is
 *  open, so that a tap can be corrected (shared/marks.ts). */
export function RegionChips() {
  const s = useApp(),
    t = useT(),
    // shown only when the device could not tell (a region that is there from the start was guessed reliably or chosen before), and only the
    // first time: whoever went past them once is not asked again
    [unsure] = useState(() => !s.me.from && !localStorage.regionsShown),
    first = s.me.hears[0],
    list = useMemo(() => app.regionChoices(), [first]);
  useEffect(() => {
    if (unsure && list.length) localStorage.regionsShown = 1;
  }, [unsure, list.length]);
  if (!unsure || !list.length) return null;
  return (
    <div className="regions" role="group" aria-label={t('lang.from.ask', { a: langName(first, s.set.ui) })}>
      <small>{t('lang.from.ask', { a: langName(first, s.set.ui) })}</small>
      {list.map(r => (
        <button
          key={r}
          type="button"
          className={'chip' + (s.me.from === r ? ' on' : '')}
          aria-pressed={s.me.from === r}
          title={variantName(first, r, s.set.ui)}
          onClick={() => app.setProfile({ from: s.me.from === r ? undefined : r })}
        >
          <Flag country={r} size={18} />
          {shortRegion(r, s.set.ui)}
        </button>
      ))}
    </div>
  );
}

/** "Others see you as Panda": until the person picks a name or closes it. */
function NameStrip() {
  const s = useApp(),
    t = useT(),
    [edit, setEdit] = useState(false),
    [shut, setShut] = useState(() => !!localStorage.nameTold);
  if (shut || !s.call || (!edit && !isDefaultName(s.me.name))) return null;
  const done = () => {
    setEdit(false);
    if (!s.me.name.trim()) return;
    localStorage.nameTold = 1;
    setShut(true);
  };
  return (
    <div className="strip newcomer">
      <I n="pen" s={18} />
      {edit ? (
        <form
          className="txt"
          onSubmit={e => {
            e.preventDefault();
            done();
          }}
        >
          <input
            autoFocus
            maxLength={24}
            aria-label={t('p.name')}
            value={s.me.name}
            onChange={e => app.setProfile({ name: e.target.value })}
            onBlur={done}
          />
        </form>
      ) : (
        <span className="txt">{t('call.you', { a: s.me.name })}</span>
      )}
      {!edit && (
        <button className="btn soft" onClick={() => setEdit(true)}>
          {t('call.rename')}
        </button>
      )}
      <IconBtn
        n="x"
        s={16}
        label={t('close')}
        onClick={() => {
          localStorage.nameTold = 1;
          setShut(true);
        }}
      />
    </div>
  );
}

/** "You're speaking Japanese. Hear everyone in Japanese?" */
function SpokenStrip() {
  const s = useApp(),
    t = useT(),
    // once closed, never again for that language: some people speak one language and want to hear another
    [no, setNo] = useState<string[]>(() =>
      String(localStorage.spokenNo ?? '')
        .split(',')
        .filter(Boolean),
    );
  const l = s.call && spokenOther(s.call.lines, s.me);
  if (!l || no.includes(l)) return null;
  const a = langName(l, s.set.ui);
  return (
    <div className="strip newcomer">
      <I n="globe" s={18} />
      <span className="txt">{t('lang.spoken', { a })}</span>
      <button className="btn soft" onClick={() => app.hearFirst(l)}>
        {t('lang.spoken.yes')}
      </button>
      <IconBtn
        n="x"
        s={16}
        label={t('close')}
        onClick={() => setNo((localStorage.spokenNo = [...no, l].join(',')).split(','))}
      />
    </div>
  );
}
export const NewcomerStrips = () => (
  <>
    <NameStrip />
    <SpokenStrip />
  </>
);
