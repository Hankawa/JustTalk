// What a conversation is about: the notes and words that help recognition and translation get names and in-jokes right.
import { useEffect, useRef, useState } from 'react';
import { app } from '../app.ts';
import type { Word } from '../../shared/types.ts';
import { IconBtn, Switch, useApp, useT } from './common.tsx';

export type Scope = { kind: 'group' | 'friend' | 'room'; id: string };
/** "团子 = 小团, 饭团" -> the word and what else it is called or means. */
export const parseWord = (s: string): Word | undefined => {
  const [w, ...r] = s.split(/[=＝]/),
    aka = r
      .join('=')
      .split(/[,，、;；]/)
      .map(x => x.trim())
      .filter(Boolean)
      .slice(0, 5);
  return w.trim() ? { w: w.trim().slice(0, 40), aka } : undefined;
};
export function Background({ scope }: { scope: Scope }) {
  useApp();
  const t = useT(),
    b = app.loreFor(scope),
    [about, setAbout] = useState(b.about),
    [v, setV] = useState(''),
    dirty = useRef(false),
    f = scope.kind === 'friend' ? app.friend(scope.id) : undefined;
  useEffect(() => {
    if (!dirty.current) setAbout(b.about);
  }, [b.at]);
  const save = () => {
      if (!dirty.current) return;
      dirty.current = false;
      if (about.trim() !== b.about) app.setLore(scope, { about: about.trim() });
    },
    ref = useRef(save);
  ref.current = save;
  useEffect(() => {
    const i = setTimeout(() => ref.current(), 900);
    return () => clearTimeout(i);
  }, [about]);
  useEffect(() => () => ref.current(), []);
  const add = () => {
    const w = parseWord(v);
    if (!w) return;
    app.setLore(scope, { words: [...b.words.filter(x => x.w !== w.w), w].slice(-80) });
    setV('');
  };
  return (
    <div className="stack lore">
      <p className="sub">{t('bg.d')}</p>
      {/* a group's introduction says it already; what was written here before stays */}
      {(scope.kind !== 'group' || !!b.about || dirty.current) && (
        <label className="field">
          <span>{t('bg.about')}</span>
          <textarea
            rows={3}
            maxLength={500}
            value={about}
            placeholder={t('bg.ph')}
            onChange={e => {
              dirty.current = true;
              setAbout(e.target.value);
            }}
            onBlur={save}
          />
        </label>
      )}
      <form
        onSubmit={e => {
          e.preventDefault();
          add();
        }}
      >
        <label className="field">
          <span>{t('bg.words')}</span>
          <span className="pair">
            <input value={v} maxLength={160} placeholder={t('bg.wordph')} onChange={e => setV(e.target.value)} />
            <button className="btn soft" disabled={!v.trim()}>
              {t('add')}
            </button>
          </span>
        </label>
      </form>
      {!!b.words.length && (
        <ul className="words">
          {b.words.map(w => (
            <li key={w.w}>
              <button
                type="button"
                className="word"
                title={t('edit')}
                onClick={() => setV(w.w + (w.aka.length ? ' = ' + w.aka.join(', ') : ''))}
              >
                <b>{w.w}</b>
                {!!w.aka.length && <small>{w.aka.join(', ')}</small>}
              </button>
              <IconBtn
                n="x"
                s={14}
                label={`${t('remove')} ${w.w}`}
                onClick={() => app.setLore(scope, { words: b.words.filter(x => x !== w) })}
              />
            </li>
          ))}
        </ul>
      )}
      {f ? (
        <Switch
          label={t('bg.share', { a: app.nameOf(f.pk) })}
          hint={t('bg.share.d')}
          on={!!f.share}
          set={x => app.setShare(f.pk, x)}
        />
      ) : (
        <p className="sub">{t('bg.scope.' + scope.kind)}</p>
      )}
    </div>
  );
}
