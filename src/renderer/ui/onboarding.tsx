// The first minutes: who am I, what do I want to hear, does the microphone work, and which models to get.
import { useState, type CSSProperties } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { PACKS, type PackId } from '../../shared/catalog.ts';
import type { Lang } from '../../shared/langs.ts';
import { GB, I, useApp, useT } from './common.tsx';
import { Face } from './face.tsx';
import { PictureEditor } from './profile.tsx';
import { Devices, VoiceLab } from './audio.tsx';
import { LangPick, UiLangSelect } from './settings.tsx';
import { bytesOf, canWorld, Download, needsWorld, progress, usePack } from './models.tsx';

const HELLO: Record<Lang, string> = {
  zh: '你好！',
  en: 'Hello!',
  ja: 'こんにちは！',
  ko: '안녕!',
  de: 'Hallo!',
  fr: 'Salut !',
  es: '¡Hola!',
  it: 'Ciao!',
  pt: 'Olá!',
  ru: 'Привет!',
  id: 'Halo!',
  th: 'สวัสดี!',
  vi: 'Xin chào!',
  nl: 'Hoi!',
  tr: 'Merhaba!',
  hi: 'नमस्ते!',
  ms: 'Hai!',
  ar: 'مرحبًا!',
  pl: 'Cześć!',
  sv: 'Hej!',
  yue: '你好呀！',
};
const CROWD: [string, number, Lang, number][] = [
  ['00000012ab34', 300, 'ja', 64],
  ['000000a3f00c', 190, 'ko', 56],
  ['0000009c21d7', 38, 'en', 72],
];
/** Me among others, everybody greeting in their own language. */
export const Greeting = () => {
  const s = useApp();
  return (
    <div className="greet" aria-hidden="true">
      {CROWD.map(([pk, hue, l, size], i) => (
        <span key={pk} style={{ '--d': i } as CSSProperties}>
          <Face p={{ pk, name: '', hue }} size={size} />
          <q lang={l}>{HELLO[l]}</q>
        </span>
      ))}
      <span className="self" style={{ '--d': 3 } as CSSProperties}>
        <q lang={s.me.hears[0]}>{HELLO[s.me.hears[0]]}</q>
        <Face p={s.me} size={88} mine />
      </span>
    </div>
  );
};

export function Onboarding() {
  const s = useApp(),
    t = useT(),
    [step, setStep] = useState(0),
    pack = usePack(),
    [pick, setPick] = useState<PackId | 'none'>();
  const ram = s.info?.ramGB ?? 16,
    gpu = s.engine?.gpus.find(g => !g.integrated && g.totalMB >= 3500),
    rec: PackId = gpu || ((s.info?.cores ?? 4) >= 12 && ram >= 12) ? 'full' : 'captions',
    full = (['hear', 'translate', 'speak'] as const).every(g => app.stageReady(g)),
    chosen = pick ?? rec,
    busy = !!progress(s),
    far = needsWorld(s) && canWorld(s);
  const steps = [
    <>
      <h1>{t('ob.me')}</h1>
      <p className="lead">{t('ob.me.d')}</p>
      <label className="field">
        <span>{t('p.name')}</span>
        <input
          autoFocus
          maxLength={24}
          value={s.me.name}
          onChange={e => app.setProfile({ name: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Enter' && s.me.name.trim()) setStep(1);
          }}
        />
      </label>
      <PictureEditor size={96} />
      <button type="button" className="btn text" onClick={() => void jt.cardPick().then(r => r && app.gotCard(r))}>
        <I n="idcard" s={18} />
        {t('ob.card')}
      </button>
      <small className="sub">{t('ho.hint')}</small>
    </>,
    <>
      <h1>{t('lang.hear')}</h1>
      <p className="lead">{t('lang.hear.d')}</p>
      <LangPick />
    </>,
    <>
      <h1>{t('ob.audio')}</h1>
      <p className="lead">{t('ob.audio.d')}</p>
      <Devices meter />
    </>,
    <>
      <h1>{t('ob.ai')}</h1>
      <p className="lead">{t('ob.ai.d')}</p>
      <p className="sub">{t('ob.pc', { a: [gpu?.name ?? s.info?.cpu, ram + ' GB'].filter(Boolean).join(', ') })}</p>
      {full ? (
        <p className="good">
          <I n="check" />
          {t('ai.ok')}
        </p>
      ) : busy ? (
        <Download />
      ) : (
        <>
          <div className="packs" role="radiogroup" aria-label={t('ob.ai')}>
            {[...PACKS.map(p => p.id), 'none' as const].map(id => {
              const p = PACKS.find(x => x.id === id),
                extra = far && id === 'full' ? (['world'] as const) : [];
              return (
                <button
                  key={id}
                  role="radio"
                  aria-checked={chosen === id}
                  className={chosen === id ? 'on' : ''}
                  onClick={() => setPick(id)}
                >
                  <b>
                    {t('pack.' + id)}
                    {id === rec && <em>{t('recommended')}</em>}
                  </b>
                  <span>{t(`pack.${id}.d`)}</span>
                  {p && (
                    <small className="num">
                      {t('pack.need', { a: GB(bytesOf([...p.stages, ...extra])), b: p.minRamGB })}
                    </small>
                  )}
                </button>
              );
            })}
          </div>
          {pack.err && <p className="warn">{pack.err}</p>}
        </>
      )}
    </>,
    <>
      <h1>{t('ob.voice')}</h1>
      <p className="lead">{t('voice.d')}</p>
      {!s.voice && <p className="sub">{t('voice.optional')}</p>}
      <VoiceLab />
      {busy && <Download />}
    </>,
  ];
  const fetching = step === 3 && !full && !busy && chosen !== 'none';
  const go = () => {
    if (fetching) void pack.go(chosen as PackId);
    if (step === steps.length - 1 || (step === 3 && chosen === 'none' && !full && !busy)) app.finishOnboarding();
    else setStep(step + 1);
  };
  return (
    <main className="ob">
      <aside>
        <Greeting />
        <ol aria-hidden="true">
          {steps.map((_, i) => (
            <li key={i} className={i === step ? 'now' : i < step ? 'past' : ''} />
          ))}
        </ol>
      </aside>
      <section>
        <div className="body stack" key={step}>
          {steps[step]}
        </div>
        <footer>
          {step > 0 ? (
            <button className="btn text" onClick={() => setStep(step - 1)}>
              {t('back')}
            </button>
          ) : (
            <UiLangSelect />
          )}
          <button className="btn main" disabled={step === 0 && !s.me.name.trim()} onClick={go}>
            {t(fetching ? 'download' : step === steps.length - 1 ? (s.voice ? 'done' : 'later') : 'next')}
          </button>
        </footer>
      </section>
    </main>
  );
}
