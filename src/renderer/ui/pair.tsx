import { useLayoutEffect, useRef, useState } from 'react';
import { LANG, type Lang } from '../../shared/langs.ts';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { EarOutput, listenTogether, pairLanguages, readyForPair, type Caption } from '../pair.ts';
import { Dialog, I, useApp, useT } from './common.tsx';

export function PairEntry() {
  const t = useT(),
    [open, setOpen] = useState(false);
  if (jt.web) return null;
  return (
    <div className="acts">
      <button className="btn soft" onClick={() => setOpen(true)}>
        <I n="speak" s={17} />
        {t('pair.title')}
      </button>
      {open && <PairDialog close={() => setOpen(false)} />}
    </div>
  );
}

function PairDialog({ close }: { close: () => void }) {
  const s = useApp(),
    t = useT(),
    first = s.me.hears[0],
    [langs, setLangs] = useState<[Lang, Lang]>([
      pairLanguages.includes(first) ? first : 'zh',
      first === 'en' ? 'zh' : 'en',
    ]),
    [consent, agree] = useState(false),
    [tested, test] = useState(0),
    [phase, setPhase] = useState<'idle' | 'starting' | 'live'>('idle'),
    [error, setError] = useState(''),
    [line, show] = useState<Caption>(),
    run = useRef<AbortController | null>(null),
    tones = useRef<EarOutput | null>(null),
    generation = useRef(0),
    active = phase !== 'idle',
    ready = readyForPair(app);
  function dispose() {
    generation.current++;
    tones.current?.stop();
    run.current?.abort();
    run.current = null;
  }
  function finish() {
    dispose();
    close();
  }
  function fail() {
    dispose();
    setPhase('idle');
    setError('pair.error');
    show(undefined);
    agree(false);
    test(0);
  }
  useLayoutEffect(() => {
    const ctx = app.mixer.ctx;
    const off = jt.onHidden(hidden => {
      if (hidden) finish();
    });
    const hide = () => {
      if (document.hidden) finish();
    };
    const change = () => {
      if (run.current) fail();
      else {
        dispose();
        test(0);
        agree(false);
      }
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', finish);
    ctx.addEventListener('sinkchange', change);
    navigator.mediaDevices.addEventListener('devicechange', change);
    return () => {
      off();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', finish);
      ctx.removeEventListener('sinkchange', change);
      navigator.mediaDevices.removeEventListener('devicechange', change);
      dispose();
    };
  }, []);
  async function tone(ear: 0 | 1) {
    const ctx = app.mixer.ctx,
      n = generation.current;
    try {
      await ctx.resume();
      if (n !== generation.current) return;
      if (!s.set.volume || !s.set.dub) {
        setError(s.set.volume ? 'dub' : 'volume.out');
        return;
      }
      if (ctx.destination.channelCount < 2) throw new Error('mono');
      const beep = Int16Array.from(
        { length: 8400 },
        (_, i) => 3000 * Math.sin((i * Math.PI) / 25) * Math.sin((Math.PI * i) / 8400),
      );
      (tones.current ??= new EarOutput()).play(ctx, ear, beep, s.set.volume * s.set.dub, () => {
        if (generation.current === n) test(mask => mask | (1 << ear));
      });
      setError('');
    } catch {
      if (n === generation.current) fail();
    }
  }
  async function start() {
    if (run.current || tested !== 3 || !consent || !ready || document.hidden) return;
    if (!readyForPair(app)) return;
    dispose();
    const controller = new AbortController();
    run.current = controller;
    const { signal } = controller;
    setPhase('starting');
    setError('');
    const timer = window.setTimeout(finish, 30 * 60 * 1000);
    signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
    try {
      await listenTogether(app, langs, consent, signal, show, fail);
      if (!signal.aborted) setPhase('live');
    } catch (e) {
      if (signal.aborted) return;
      fail();
      if ((e as Error).name === 'NotAllowedError') setError('mic.denied');
    }
  }
  return (
    <Dialog title={t('pair.title')} onClose={finish}>
      <div className="stack">
        {!active && <p className="sub">{t(tested === 3 ? 'pair.route' : 'pair.help')}</p>}
        {([0, 1] as const).map(ear => {
          const label = t(ear ? 'pair.right' : 'pair.left');
          return active ? (
            <div key={ear} className="stack tight">
              <b>
                {label} · {LANG[langs[ear]].native}
              </b>
              {line?.ear !== undefined && line.ear !== ear && (
                <p dir="auto" className="sub" style={{ overflowWrap: 'anywhere' }}>
                  {line.source}
                </p>
              )}
              {line?.ear === ear && line.translation && (
                <p dir="auto" style={{ overflowWrap: 'anywhere' }}>
                  {line.translation}
                </p>
              )}
            </div>
          ) : (
            <div className="field" key={ear}>
              <span>{label}</span>
              <span className="pair">
                <select
                  aria-label={label}
                  value={langs[ear]}
                  onChange={e => {
                    const next = e.target.value as Lang;
                    setLangs(
                      next === langs[1 - ear] ? [langs[1], langs[0]] : ear ? [langs[0], next] : [next, langs[1]],
                    );
                    agree(false);
                  }}
                >
                  {pairLanguages.map(l => (
                    <option value={l} key={l}>
                      {LANG[l].native}
                    </option>
                  ))}
                </select>
                <button
                  className="btn soft"
                  aria-label={label + ' · ' + t('speaker.test')}
                  onClick={() => void tone(ear)}
                >
                  <I n={tested & (1 << ear) ? 'check' : 'speak'} s={17} />
                  {t('speaker.test')}
                </button>
              </span>
            </div>
          );
        })}
        {active ? (
          <>
            <p role="status" className="sub">
              {t(phase === 'starting' ? 'pair.starting' : 'pair.live')}
            </p>
            {line?.source && line.ear === undefined && (
              <p dir="auto" style={{ overflowWrap: 'anywhere' }}>
                {line.source}
              </p>
            )}
            {line?.warning && <p className="warn">{t('pair.repeat')}</p>}
            <div className="acts end">
              <button className="btn main" onClick={finish}>
                {t('pair.end')}
              </button>
            </div>
          </>
        ) : (
          <>
            {!ready && <p className="warn">{t('pair.local')}</p>}
            {error && (
              <p role="alert" className="warn">
                {t(error)}
                {(error === 'dub' || error === 'volume.out') && ' · 0%'}
              </p>
            )}
            <label className="row check fbattach">
              <input
                type="checkbox"
                style={{ flexShrink: 0 }}
                disabled={tested !== 3 || !ready}
                checked={consent}
                onChange={e => agree(e.target.checked)}
              />
              <span>{t('pair.agree')}</span>
            </label>
            <div className="acts end">
              <button className="btn main" disabled={!ready || !consent || tested !== 3} onClick={() => void start()}>
                {t('pair.start')}
              </button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
