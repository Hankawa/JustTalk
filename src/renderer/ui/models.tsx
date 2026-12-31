// Getting the translation engine onto this computer, and what to say while that happens.
import { useState } from 'react';
import { app, type State } from '../app.ts';
import { LANG } from '../../shared/langs.ts';
import { filesFor, PACKS, type PackId, type Stage } from '../../shared/catalog.ts';
import { bytes, GB, I, Spin, useApp, useT, VOICES } from './common.tsx';
import { Face } from './face.tsx';

export const bytesOf = (stages: Stage[]) => filesFor(stages, app.lite).reduce((n, m) => n + m.bytes, 0);
/** The language I hear needs the second voice model. */
export const needsWorld = (s: State) => !!LANG[s.me.hears[0]]?.world;
/** A graphics card that can hold both voice models. */
export const canWorld = (s: State) =>
  !!s.engine?.gpus.some(g => !g.integrated && g.totalMB >= 7000) && s.set.device !== 'cpu';

export const progress = (s: State) => {
  const live = s.models.filter(m => m.status === 'downloading' || m.status === 'verifying');
  if (!live.length) return undefined;
  const set = s.models.filter(m => s.fetching?.includes(m.id) ?? live.includes(m));
  return {
    have: set.reduce((n, m) => n + m.have, 0),
    all: set.reduce((n, m) => n + m.bytes, 0),
    bps: live.reduce((n, m) => n + (m.bps ?? 0), 0),
    check: live.every(m => m.status === 'verifying'),
    friends: [...new Set(live.flatMap(m => m.from ?? []))].flatMap(f =>
      f.startsWith('friend:') ? [app.nameOf(f.slice(7))] : [],
    ),
  };
};
export function usePack() {
  const t = useT(),
    [err, setErr] = useState('');
  const get = (stages: Stage[]) => run(() => app.download(stages));
  const run = async (f: () => Promise<unknown>) => {
    setErr('');
    try {
      await f();
    } catch (e) {
      const m = String((e as Error).message);
      if (m.includes('aborted')) return;
      setErr(m.includes('disk-full:') ? t('dl.disk', { a: m.split('disk-full:')[1] }) : t('dl.fail'));
    }
  };
  const go = (p: PackId) => {
    const s = app.state,
      stages = [...PACKS.find(x => x.id === p)!.stages];
    if (p === 'full' && needsWorld(s) && canWorld(s)) stages.push('world');
    return get(stages);
  };
  return { err, go, get, run };
}
export function Download({ strip }: { strip?: boolean }) {
  const s = useApp(),
    t = useT(),
    d = progress(s);
  if (!d) return null;
  const left = d.bps > 1e4 ? Math.ceil((d.all - d.have) / d.bps / 60) : 0;
  return (
    <div className={strip ? 'strip' : 'dl'}>
      {strip && <Spin />}
      <span className="txt">
        <b>{t(d.check ? 'dl.check' : 'dl.ing')}</b>
        <progress value={d.have / Math.max(1, d.all)} max={1} />
        <small className="num">
          {GB(d.have)} / {GB(d.all)}
          {!d.check && d.bps > 0 && ` · ${bytes(d.bps)}/s`}
          {!!left && ' · ' + t('dl.min', { a: left })}
          {!!d.friends.length && ' · ' + t('dl.friend', { a: d.friends.join(', ') })}
        </small>
      </span>
      <button className="btn text" onClick={() => app.cancelDownloads()}>
        {t('cancel')}
      </button>
    </div>
  );
}
/** The pack that suits this computer: everything with a graphics card or a strong processor, else captions. */
export function recommended(s: State): PackId {
  const ram = s.info?.ramGB ?? 16,
    gpu = s.engine?.gpus.find(g => !g.integrated && g.totalMB >= 3500);
  return gpu || ((s.info?.cores ?? 4) >= 12 && ram >= 12) ? 'full' : 'captions';
}
/** A desktop program without its engine, as after moving from the browser: the engine, one click away, until it is there or declined. Never in a call,
 *  where somebody else's computer translates meanwhile. */
export function Offer() {
  const s = useApp(),
    t = useT(),
    pack = usePack(),
    [no, setNo] = useState(() => !!localStorage.noOffer);
  if (s.call || no || !s.engine || progress(s) || app.stageReady('hear') || app.stageReady('translate')) return null;
  const p = recommended(s),
    stages = PACKS.find(x => x.id === p)!.stages;
  return (
    <div className="strip">
      <I n="chip" s={18} />
      <span className="txt">
        {t('app.hint')}
        {pack.err && <small className="badtxt"> {pack.err}</small>}
      </span>
      <button className="btn main" onClick={() => void pack.go(p)}>
        <I n="down" s={18} />
        {t('download')} ({GB(bytesOf([...stages]))})
      </button>
      <button className="btn text" onClick={() => setNo(!!(localStorage.noOffer = '1'))}>
        {t('later')}
      </button>
    </div>
  );
}
/** After an update that replaced the recogniser: nothing works until the new one is here, so say it plainly. */
export function Upgrade() {
  const t = useT(),
    pack = usePack();
  return (
    <div className="strip">
      <span className="txt">{pack.err || t('dl.upgrade')}</span>
      <button className="btn main" onClick={() => void pack.go(app.stageReady('speak') ? 'full' : 'captions')}>
        {t('download')} ({GB(bytesOf(['hear']))})
      </button>
    </div>
  );
}

/** A friend is waiting for models that are already here. */
export function GiveModels() {
  const s = useApp(),
    t = useT();
  if (!s.wantsModels || s.call) return null;
  return (
    <div className="strip">
      <Face p={app.look(s.wantsModels)} size={30} />
      <span className="txt">
        {t('give.ask', { a: app.nameOf(s.wantsModels) })}
        <small>{t('give.d')}</small>
      </span>
      <button className="btn text" onClick={() => app.answerModels(false)}>
        {t('give.no')}
      </button>
      <button className="btn soft" onClick={() => app.answerModels(true)}>
        {t('give.yes')}
      </button>
    </div>
  );
}

/** Friends without a translation engine of their own ask for this computer; and while it helps, say so and let the owner stop it. */
export function Helping() {
  const s = useApp(),
    t = useT(),
    w = s.wantsHelp,
    l = s.lending;
  if (w && !s.call)
    return (
      <div className="strip">
        <Face p={app.look(w.from)} size={30} />
        <span className="txt">
          {t('help.want', { a: app.nameOf(w.from) })}
          <small>{t('help.want.d')}</small>
        </span>
        <button className="btn text" onClick={() => app.answerHelp('no')}>
          {t('decline')}
        </button>
        <button className="btn text" onClick={() => app.answerHelp('always')}>
          {t('help.always')}
        </button>
        <button className="btn soft" onClick={() => app.answerHelp('once')}>
          {t('help.once')}
        </button>
      </div>
    );
  if (l)
    return (
      <div className="strip">
        <I n="chip" s={18} />
        <span className="txt">{t('help.now', { a: l.names.join(', ') || app.nameOf(l.for) })}</span>
        <button className="btn soft" onClick={() => app.stopLend()}>
          {t('help.stop')}
        </button>
      </div>
    );
  return null;
}

/** The voice is learned while people talk: say so once, and ask before a voice that was only learned is used by anybody else. */
export function VoiceNotes() {
  const s = useApp(),
    t = useT(),
    put = app.setSetting.bind(app);
  if (s.call) return null;
  if (!s.set.learnTold && s.set.learnVoice)
    return (
      <div className="strip">
        <span className="txt">{t('learn.told')}</span>
        <button className="btn text" onClick={() => put({ learnTold: true, learnVoice: false })}>
          {t('learn.off')}
        </button>
        <button className="btn soft" onClick={() => put({ learnTold: true })}>
          {t('learn.ok')}
        </button>
      </div>
    );
  if (s.voice?.only && !s.voice.synced && !s.set.voiceAsked)
    return (
      <div className="strip">
        <span className="txt">{t('voice.ask')}</span>
        {VOICES.map(k => (
          <button
            key={k}
            className="btn soft"
            title={t(`voice.${k}.d`)}
            onClick={() => put({ voiceShare: k, voiceAsked: true })}
          >
            {t('voice.' + k)}
          </button>
        ))}
      </div>
    );
  return null;
}
