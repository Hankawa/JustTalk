import { engineVerdict } from '../../shared/engine-verdict.ts';
import { WEB_HOME } from '../../net/crypto.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { reportText, type NetReport } from '../../net/netcheck.ts';
import { app, type Settings } from '../app.ts';
import { jt } from '../engine-client.ts';
import { AUDIO_DAYS, TEXT_DAYS } from '../diag.ts';
import { UI_LANGS, type UiLang } from '../i18n.ts';
import type { Lang } from '../../shared/langs.ts';
import { REGIONS, speaksThere, variantName } from '../../shared/regions.ts';
import { notesFor } from '../../shared/update.ts';
import { filesFor, type Stage } from '../../shared/catalog.ts';
import {
  bytes,
  CopyBtn,
  Dialog,
  EAGER,
  GB,
  I,
  IconBtn,
  Range,
  Seg,
  Spin,
  Switch,
  useApp,
  useT,
  VOICES,
} from './common.tsx';
import { ProfileEditor } from './profile.tsx';
import { LangMany, LangOne, langName } from './langs.tsx';
import { Devices, VoiceLab } from './audio.tsx';
import { GENERIC } from '../../shared/voices.ts';
import { Identity } from './card.tsx';
import { DesktopCloud, WebVoice, WhoTranslates } from './web.tsx';
import { bytesOf, canWorld, Download, needsWorld, progress, usePack } from './models.tsx';

import { OverlaySettings } from './overlay.tsx';
import { CaptionSettings } from './captions.tsx';
import { HudSettings } from './hudctl.tsx';
export const UiLangSelect = () => {
  const { set } = useApp();
  return (
    <select
      className="uilang"
      aria-label="Language"
      value={set.ui}
      onChange={e => app.setSetting({ ui: e.target.value as UiLang })}
    >
      {UI_LANGS.map(([c, n]) => (
        <option key={c} value={c}>
          {n}
        </option>
      ))}
    </select>
  );
};
/** Where my way of speaking comes from, for languages spoken differently in several countries. */
export function RegionPick() {
  const s = useApp(),
    t = useT(),
    first = s.me.hears[0],
    list = REGIONS[first];
  if (!list) return null;
  return (
    <label className="field">
      <span>{t('lang.from.ask', { a: langName(first, s.set.ui) })}</span>
      <select
        value={speaksThere(first, s.me.from) ? s.me.from : ''}
        onChange={e => app.setProfile({ from: e.target.value || undefined })}
      >
        <option value="">{t('lang.from.none')}</option>
        {list.map(r => (
          <option key={r} value={r}>
            {variantName(first, r, s.set.ui)}
          </option>
        ))}
      </select>
      <small>{t('lang.from.d')}</small>
    </label>
  );
}
/** One language to hear everybody in, and those that need no translation. */
export function LangPick() {
  const s = useApp(),
    t = useT(),
    { me } = s,
    first = me.hears[0],
    pack = usePack(),
    far = needsWorld(s) && app.stageReady('speak') && !app.stageReady('world') && !progress(s);
  const choose = (l: Lang) => app.setProfile({ hears: [l, ...me.hears.slice(1).filter(x => x !== l)] });
  return (
    <div className="stack">
      <LangOne value={first} set={choose} label={t('lang.hear')} big />
      {far && (
        <div className="note">
          <p>{t(canWorld(s) ? 'lang.world' : 'lang.world.no', { a: GB(bytesOf(['world'])) })}</p>
          {canWorld(s) && (
            <button type="button" className="btn soft" onClick={() => void pack.get(['world'])}>
              <I n="down" s={17} />
              {t('download')}
            </button>
          )}
          {pack.err && <p className="warn">{pack.err}</p>}
        </div>
      )}
      <div className="field">
        <span>{t('lang.also')}</span>
        <LangMany
          on={me.hears.slice(1)}
          not={first}
          label={t('lang.also')}
          set={l => app.setProfile({ hears: [first, ...l.filter(x => x !== first)] })}
        />
        <small>{t('lang.also.d')}</small>
      </div>
    </div>
  );
}

/** Low latency on this computer (experimental, 0.7.8): simultaneous interpretation with this computer's own models (net/simul.ts). It needs the desktop
 *  program and a graphics card; the browser version shows where it is available instead (docs/WEB.md). */
function SimulSetting() {
  const s = useApp(),
    t = useT(),
    pack = usePack();
  if (jt.web)
    return (
      <div className="stack">
        <Switch label={t('simul')} hint={t('simul.d')} on={false} set={() => {}} disabled />
        <p className="sub">{t('simul.web')}</p>
      </div>
    );
  const gpu = !!s.engine?.onGpu,
    lang = !!app.simulVariant(),
    have = app.simulModelsReady(),
    busy = !!s.fetching?.some(id => id.startsWith('simul-'));
  return (
    <>
      <Switch label={t('simul')} hint={t('simul.d')} on={s.set.simul} set={v => app.setSetting({ simul: v })} />
      {s.set.simul && !gpu && <p className="sub">{t('simul.gpu')}</p>}
      {s.set.simul && gpu && !lang && <p className="sub">{t('simul.lang')}</p>}
      {s.set.simul && gpu && lang && !have && (
        <div className="note">
          <p>{t('simul.get', { a: GB(app.simulFiles().reduce((n, m) => n + m.bytes, 0)) })}</p>
          {!busy && (
            <button type="button" className="btn soft" onClick={() => void pack.run(() => app.downloadSimul())}>
              <I n="down" s={17} />
              {t('download')}
            </button>
          )}
          {busy && <p className="sub">{t('simul.starting')}</p>}
          {pack.err && <p className="warn">{pack.err}</p>}
        </div>
      )}
      {s.set.simul && gpu && lang && have && !s.simulReady && <p className="sub">{t('simul.starting')}</p>}
    </>
  );
}
/** Low latency (experimental, 0.7.3): Google Gemini Live Translate with the person's own key (renderer/live-translate.ts). */
function LiveSetting() {
  const s = useApp(),
    t = useT(),
    [key, setKey] = useState(''),
    [has, setHas] = useState(app.hasLiveKey());
  return (
    <>
      <Switch label={t('live')} hint={t('live.d')} on={s.set.live} set={v => app.setSetting({ live: v })} />
      {s.set.live && (
        <>
          <p className="sub">{t('live.terms')}</p>
          {has ? (
            <div className="row">
              <b>{t('live.key')}</b>
              <span className="sub">{t(jt.web ? 'live.key.saved@web' : 'live.key.saved')}</span>
              <button
                className="btn text"
                onClick={() => {
                  void app.setLiveKey('');
                  setHas(false);
                }}
              >
                {t('remove')}
              </button>
            </div>
          ) : (
            <form
              className="field"
              onSubmit={e => {
                e.preventDefault();
                if (!key.trim()) return;
                void app.setLiveKey(key);
                setKey('');
                setHas(true);
              }}
            >
              <span>{t('live.key')}</span>
              <div className="pair">
                <input
                  type="password"
                  value={key}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t('live.key')}
                  onChange={e => setKey(e.target.value)}
                />
                <button className="btn soft" disabled={!key.trim()}>
                  {t('save')}
                </button>
              </div>
              <button type="button" className="btn text" onClick={() => jt.openExternal(LIVE_KEY_PAGE)}>
                {t('live.get')}
              </button>
            </form>
          )}
        </>
      )}
    </>
  );
}
const LIVE_KEY_PAGE = 'https://aistudio.google.com/apikey';

const TABS = [
  ['me', 'user'],
  ['id', 'idcard'],
  ['lang', 'globe'],
  ['cc', 'cc'],
  ['hud', 'pad'],
  ['voice', 'wave'],
  ['audio', 'headset'],
  ['general', 'gear'],
  ['ai', 'chip'],
  ['net', 'link'],
  ['priv', 'lock'],
  ['about', 'info'],
] as const;
type Tab = (typeof TABS)[number][0];
type SearchEntry = string | readonly [label: string, ...related: string[]];
const searchWords = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

// Index translated setting names and useful related terms, not the pane DOM (which can contain personal data).
// Inactive panes stay unmounted, so searching never starts a device preview or opens a service.
function searchEntries(s: ReturnType<typeof useApp>): Record<Tab, (SearchEntry | false)[]> {
  const web = !!jt.web;
  return {
    me: ['pic.upload', 'pic.color', 'p.name', 'p.bio', 'p.aka', 'p.words', 'p.learning'],
    id: [
      ['ho.go', 'id.d'],
      ['card.identity', 'id.save', 'id.restore', 'id.one'],
      'dev.list',
      ['card.name', 'card.name.d', 'f.mycode'],
      ['rc.t', 'rc.d'],
      ['id.renew', 'id.renew.d'],
      web && app.keepOffered() && ['keep.t', 'keep.d'],
    ],
    lang: [
      ['lang.hear', 'lang.hear.d'],
      ['lang.also', 'lang.also.d'],
      !!REGIONS[s.me.hears[0]] && ['lang.from.d', 'lang.from.ask'],
      [
        'translation.mode',
        'translation.mode.stream',
        'translation.mode.sentence',
        'translation.mode.d',
        'translation.mode.search',
      ],
      ['tone', 'tone.casual', 'tone.polite'],
      !web && ['pace', 'pace.quick', 'pace.whole', 'pace.d', 'pace.search'],
      ['mirror.set', 'mirror.set.d'],
      ['live', 'live.d'],
      ['simul', 'simul.d', 'simul.search'],
      'uilang',
    ],
    cc: [
      ['captions.look', 'captions.look.d', 'captions.search'],
      ['captions.font', 'captions.font.default', 'captions.fonts.more'],
      'captions.size',
      'captions.bold',
      'captions.reset',
      !!jt.overlay && ['cc.protect', 'cc.protect.d'],
      !!jt.overlay && ['cc', 'cc.d', 'cc.name', 'cc.screen', 'cc.size', 'cc.shade', 'cc.x', 'cc.y'],
    ],
    hud: [
      !!jt.hud && ['hud.on', 'hud.on.d', 'hud.d', 'hud.search'],
      !!jt.hud && ['hud.when', 'hud.when.game', 'hud.when.always'],
      !!jt.hud && ['hud.key', 'hud.key.d'],
      !!jt.hud && ['hud.voice', 'hud.who', 'hud.names', 'hud.size'],
      !!jt.hud && ['hud.chat', 'hud.chat.d', 'hud.show'],
      !!jt.hud && 'hud.opacity',
    ],
    voice: [
      !web && ['voice.rec', 'voice.d'],
      ['voice.learn', 'voice.learn.d'],
      ['voice.who', ...VOICES.flatMap(k => ['voice.' + k, `voice.${k}.d`])],
      ['voice.call', 'voice.call.d'],
      ['gv.t', 'gv.d', 'gv.d.none'],
    ],
    audio: [
      'mic',
      'speaker',
      'mic.gain',
      'volume.out',
      ['dub', 'dub.d'],
      ['bed', 'bed.d'],
      ['duck', 'duck.d'],
      ['spatial', 'spatial.d'],
      'echo',
      'noise',
      EAGER && ['ptt', 'ptt.d'],
    ],
    general: [
      ['theme', 'theme.light', 'theme.dark'],
      'Notification' in window && ['notify', 'notify.d'],
      !!jt.web && jt.web.canPush() !== 'no' && ['push', 'push.d', 'push.install'],
      ['sounds', 'sounds.d'],
      ['dnd', 'dnd.d'],
      !web && ['exit.action', 'exit.ask', 'exit.hide', 'exit.quit'],
    ],
    ai: web
      ? [['who.friends', 'who.d'], !!jt.web?.cloud() && ['cloud', 'cloud.use', 'cloud.calls', 'cloud.use.d']]
      : [
          !s.set.cloudSelf && ['ai.device', 'ai.cpu', 'ai.lean'],
          !s.set.cloudSelf && ['give', 'give.d'],
          !s.set.cloudSelf && ['lend', 'lend.d'],
          !s.set.cloudSelf && ['serve.set', 'serve.set.d'],
          !s.set.cloudSelf && 'ai.folder',
          !s.set.cloudSelf && 'ai.import',
          !s.set.cloudSelf && ['st.translate', 'st.hear', 'st.speak', 'pack.full', 'pack.captions'],
          !s.set.cloudSelf &&
            app.stageReady('hear') &&
            app.stageReady('translate') &&
            app.stageReady('speak') &&
            'ai.test',
          ['cloud.self.t', 'cloud.self', 'cloud.self.d'],
        ],
    net: [
      ['net.signal', 'net.signal.d'],
      ['net.public', 'net.public.d'],
      ['nc', 'nc.d'],
      'net.own',
      ['net.turn', 'net.turn.d'],
      'net.addr',
      'net.user',
      'net.pass',
      !!s.set.turn.url && ['net.only', 'net.only.d'],
    ],
    priv: [
      !!s.voiceSync && s.voiceSync.rev !== undefined && !!(s.voiceSync.stored || s.voice) && ['vs.title', 'vs.hint'],
      ['priv.replay', 'priv.replay.d'],
      ['rec.auto', 'rec.auto.d'],
      ['diag.set', 'diag.set.d'],
      ['diag.let', 'diag.let.d'],
      ['diag.study', 'diag.study.d'],
      s.set.diag && 'diag.clear',
      app.mayResearch && ['res.set', 'res.set.d', 'res.folder'],
      'rec.all',
      !web && 'priv.folder',
    ],
    about: [
      !web && ['up.auto', 'up.auto.d'],
      !web && 'up.check',
      ['fb.title', 'fb.about'],
      web && 'about.download',
      !web && 'about.logs',
      ['sup.t', 'sup.d'],
    ],
  };
}

export function SettingsView({ tab: first, close }: { tab: string; close: () => void }) {
  const s = useApp(),
    t = useT(),
    [tab, setTab] = useState<Tab>(TABS.find(([k]) => k === first)?.[0] ?? 'me'),
    [query, setQuery] = useState(''),
    [destination, setDestination] = useState<{ label: string }>(),
    search = useRef<HTMLInputElement>(null),
    pane = useRef<HTMLDivElement>(null),
    resultsPane = useRef<HTMLDivElement>(null),
    x = s.set,
    voiceSelected = !(s.voice?.synced && !x.voiceAsked && x.voiceShare === 'all'),
    put = (p: Partial<Settings>) => app.setSetting(p);
  const term = searchWords(query),
    words = term ? term.split(' ') : [],
    index = term ? searchEntries(s) : undefined,
    results = index
      ? TABS.flatMap(([k]) => {
          const section = t('set.' + k);
          return [['set.' + k] as SearchEntry, ...index[k]].flatMap(entry => {
            if (!entry) return [];
            const [key, ...related] = typeof entry === 'string' ? [entry] : entry;
            const label = t(key, key === 'lang.from.ask' ? { a: langName(s.me.hears[0], x.ui) } : undefined),
              primary = searchWords(label),
              secondary = searchWords(related.map(key => t(key)).join(' ')),
              rank =
                primary === term
                  ? 0
                  : primary.startsWith(term)
                    ? 1
                    : words.every(w => primary.includes(w))
                      ? 2
                      : words.every(w => (primary + ' ' + secondary).includes(w))
                        ? 3
                        : -1;
            return rank < 0 ? [] : [{ tab: k, key, label, section, rank }];
          });
        }).sort((a, b) => a.rank - b.rank)
      : [];
  const searching = !!query.trim();
  const openResult = (result: (typeof results)[number]) => {
    setTab(result.tab);
    setQuery('');
    setDestination({ label: result.label });
  };
  useLayoutEffect(() => {
    if (resultsPane.current) resultsPane.current.scrollTop = 0;
  }, [query]);
  useLayoutEffect(() => {
    if (!destination || !pane.current) return;
    const root = pane.current;
    // Reuse the existing labels as landmarks, even for controls in shared components.
    const target = Array.from(
      root.querySelectorAll<HTMLElement>('h2, h3, button, [aria-label], .field > span, .row b, .stages b'),
    ).find(
      el =>
        el.getClientRects().length &&
        (el.getAttribute('aria-label') === destination.label || el.textContent?.trim() === destination.label),
    );
    const row = target?.closest<HTMLElement>('.row, .field, .stages li') ?? target ?? root.querySelector('h2');
    if (!row) return;
    const controlSelector =
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
    const focus = row.matches(controlSelector) ? row : (row.querySelector<HTMLElement>(controlSelector) ?? row);
    if (focus === row && !row.matches(controlSelector)) row.tabIndex = -1;
    focus.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [destination]);
  useEffect(() => {
    if (tab === 'priv') void app.syncVoice();
  }, [tab]);
  const tabs: Record<Tab, () => ReactNode> = {
    me: () => <ProfileEditor />,
    id: () => <Identity />,
    lang: () => (
      <>
        <h3>{t('lang.hear')}</h3>
        <p className="sub">{t('lang.hear.d')}</p>
        <LangPick />
        <RegionPick />
        <hr />
        <Seg
          label={t('translation.mode')}
          v={x.translationMode}
          set={v => put({ translationMode: v })}
          o={[
            ['sentence', t('translation.mode.sentence')],
            ['stream', t('translation.mode.stream')],
          ]}
        />
        <p className="sub">{t('translation.mode.d')}</p>
        <hr />
        <LiveSetting />
        <hr />
        <SimulSetting />
        {!jt.web && (
          <>
            <hr />
            <Seg
              label={t('pace')}
              v={x.pace}
              set={v => put({ pace: v })}
              o={[
                ['quick', t('pace.quick')],
                ['auto', t('auto')],
                ['whole', t('pace.whole')],
              ]}
            />
            <p className="sub">{t('pace.d')}</p>
          </>
        )}
        <hr />
        <Seg
          label={t('tone')}
          v={x.tone}
          set={v => put({ tone: v })}
          o={[
            ['auto', t('auto')],
            ['casual', t('tone.casual')],
            ['polite', t('tone.polite')],
          ]}
        />
        <Switch label={t('mirror.set')} hint={t('mirror.set.d')} on={x.seeMine} set={v => put({ seeMine: v })} />
        <div className="row">
          <b>{t('uilang')}</b>
          <UiLangSelect />
        </div>
      </>
    ),
    cc: () => (
      <>
        <CaptionSettings />
        {jt.overlay && <OverlaySettings />}
      </>
    ),
    hud: () => <HudSettings />,
    voice: () => (
      <>
        {jt.web ? (
          <WebVoice />
        ) : (
          <>
            <p className="sub">{t('voice.d')}</p>
            <VoiceLab />
          </>
        )}
        <Switch
          label={t('voice.learn')}
          hint={t('voice.learn.d')}
          on={x.learnVoice}
          set={v => put({ learnVoice: v, learnTold: true })}
        />
        {!jt.web && !!s.voice?.n && <p className="sub">{t('voice.learned', { a: s.voice.n })}</p>}
        <h3>{t('voice.who')}</h3>
        <div className="packs" role="radiogroup" aria-label={t('voice.who')}>
          {VOICES.map(k => (
            <button
              key={k}
              role="radio"
              aria-checked={voiceSelected && x.voiceShare === k}
              className={voiceSelected && x.voiceShare === k ? 'on' : ''}
              onClick={() => put({ voiceShare: k, voiceAsked: true })}
            >
              <b>{t('voice.' + k)}</b>
              <span>{t(`voice.${k}.d`)}</span>
            </button>
          ))}
        </div>
        <Switch label={t('voice.call')} hint={t('voice.call.d')} on={x.callVoice} set={v => put({ callVoice: v })} />
        <GenericVoices />
      </>
    ),
    audio: () => (
      <>
        <Devices meter={!s.call} />
        <hr />
        <Range label={t('mic.gain')} v={x.micGain} max={2} set={v => put({ micGain: v })} />
        <Range label={t('volume.out')} v={x.volume} max={1.5} set={v => put({ volume: v })} />
        <Range label={t('dub')} hint={t('dub.d')} v={x.dub} max={1.5} set={v => put({ dub: v })} />
        <Range label={t('bed')} hint={t('bed.d')} v={x.bed} max={0.6} set={v => put({ bed: v })} />
        <hr />
        <Switch label={t('duck')} hint={t('duck.d')} on={x.duck} set={v => put({ duck: v })} />
        <Switch label={t('spatial')} hint={t('spatial.d')} on={x.spatial} set={v => put({ spatial: v })} />
        <Switch label={t('echo')} on={x.echo} set={v => put({ echo: v })} />
        <Switch label={t('noise')} on={x.noise} set={v => put({ noise: v })} />
        {EAGER && <Switch label={t('ptt')} hint={t('ptt.d')} on={x.ptt} set={v => put({ ptt: v })} />}
      </>
    ),
    general: () => (
      <>
        <Seg
          label={t('theme')}
          v={x.theme}
          set={v => put({ theme: v })}
          o={[
            ['system', t('auto')],
            ['light', t('theme.light')],
            ['dark', t('theme.dark')],
          ]}
        />
        <hr />
        {'Notification' in window && (
          <Switch
            label={t('notify')}
            hint={t('notify.d')}
            on={x.notify && (!jt.web || Notification.permission === 'granted')}
            set={async v => put({ notify: v && (!jt.web || (await Notification.requestPermission()) === 'granted') })}
          />
        )}
        {jt.web && jt.web.canPush() !== 'no' && (
          <Switch
            label={t('push')}
            hint={t(jt.web.canPush() === 'install' ? 'push.install' : 'push.d')}
            on={x.push}
            set={v => void app.setPush(v)}
          />
        )}
        <Switch label={t('sounds')} hint={t('sounds.d')} on={x.sounds} set={v => put({ sounds: v })} />
        <Switch label={t('dnd')} hint={t('dnd.d')} on={s.me.dnd} set={v => app.setProfile({ dnd: v })} />
        {!jt.web && (
          <label className="field">
            <span>{t('exit.action')}</span>
            <select
              value={!x.tray ? 'quit' : x.askClose === false ? 'hide' : 'ask'}
              onChange={e => put({ tray: e.target.value !== 'quit', askClose: e.target.value === 'ask' })}
            >
              <option value="ask">{t('exit.ask')}</option>
              <option value="hide">{t('exit.hide')}</option>
              <option value="quit">{t('exit.quit')}</option>
            </select>
          </label>
        )}
      </>
    ),
    ai: () =>
      jt.web ? (
        <WhoTranslates />
      ) : (
        <>
          {s.set.cloudSelf ? (
            // this computer stays the place to come back to: said first, one press away
            <div className="note">
              <p>{t('cloud.self.on')}</p>
              <div className="acts">
                <button className="btn soft" onClick={() => app.setSetting({ cloudSelf: false })}>
                  {t('cloud.self.back')}
                </button>
              </div>
            </div>
          ) : (
            <Engine />
          )}
          <DesktopCloud />
        </>
      ),
    net: () => <Network />,
    priv: () => (
      <>
        <dl className="priv">
          {(['local', 'peers', 'ext'] as const).map(k => (
            <div key={k}>
              <dt>{t('priv.' + k)}</dt>
              <dd>{t(`priv.${k}.d`)}</dd>
            </div>
          ))}
        </dl>
        {s.voiceSync && (
          <>
            <fieldset className="voice-sync" disabled={s.voiceSync.busy}>
              {s.voiceSync.rev !== undefined && (s.voiceSync.stored || s.voice) ? (
                <Switch
                  label={t('vs.title')}
                  hint={s.voiceSync.on ? t('vs.active') : s.voiceSync.stored ? t('vs.paused') : t('vs.hint')}
                  on={!!s.voiceSync.on}
                  set={v => void app.syncVoice(v ? 'enable' : 'pause')}
                />
              ) : (
                !s.voiceSync.busy && !s.voiceSync.error && <small>{t('vs.empty')}</small>
              )}
              {s.voice?.synced && !x.voiceAsked && (
                <button className="btn text" onClick={() => setTab('voice')}>
                  {t('vs.who')}
                </button>
              )}
              {s.voiceSync.stored && (
                <button className="btn text bad" onClick={() => void app.syncVoice('erase')}>
                  {t('vs.erase')}
                </button>
              )}
              {s.voiceSync.error && (
                <button className="btn text" onClick={() => void app.syncVoice()}>
                  {t('vs.retry')}
                </button>
              )}
            </fieldset>
            <hr />
          </>
        )}
        <Switch label={t('priv.replay')} hint={t('priv.replay.d')} on={x.replay} set={v => put({ replay: v })} />
        <Switch label={t('rec.auto')} hint={t('rec.auto.d')} on={x.keepCalls} set={v => put({ keepCalls: v })} />
        <Switch
          label={t('diag.set')}
          hint={t('diag.set.d', { a: TEXT_DAYS, b: AUDIO_DAYS })}
          on={x.diag}
          set={v => put({ diag: v })}
        />
        <Switch
          label={t('diag.let')}
          hint={t('diag.let.d')}
          on={x.letDiag}
          set={v => put({ letDiag: v, diagTold: true })}
        />
        <Switch
          label={t('diag.study')}
          hint={t('diag.study.d')}
          on={x.study && x.letDiag}
          set={v => put({ study: v, ...(v ? { letDiag: true } : {}), diagTold: true })}
        />
        {x.diag && (
          <button className="btn text" onClick={() => void app.clearDiag()}>
            {t('diag.clear')}
          </button>
        )}
        {app.mayResearch && (
          <>
            <Switch label={t('res.set')} hint={t('res.set.d')} on={x.research} set={v => put({ research: v })} />
            <button className="btn soft" onClick={() => jt.showFolder('research')}>
              {t('res.folder')}
            </button>
          </>
        )}
        <button className="btn soft" onClick={() => app.ask?.('records')}>
          <I n="note" s={16} />
          {t('rec.all')}
          {s.records.length ? ` (${s.records.length})` : ''}
        </button>
        {!jt.web && (
          <button className="btn soft" onClick={() => jt.showFolder('data')}>
            {t('priv.folder')}
          </button>
        )}
      </>
    ),
    about: () => <About />,
  };
  const fresh = !jt.web && ['available', 'ready'].includes(s.update.state);
  return (
    <Dialog title={t('settings')} onClose={close} kind="big">
      <div
        className="settings"
        onKeyDown={event => {
          if (
            event.key !== 'Escape' ||
            event.nativeEvent.isComposing ||
            !query ||
            (event.target instanceof HTMLElement && !event.target.closest('.settings-search, .settings-results'))
          )
            return;
          event.preventDefault();
          setQuery('');
          search.current?.focus();
        }}
      >
        <form
          className="settings-search"
          role="search"
          aria-label={t('settings.search')}
          onSubmit={event => {
            event.preventDefault();
            if (results[0]) openResult(results[0]);
          }}
        >
          <I n="search" s={17} />
          <input
            ref={search}
            type="search"
            aria-label={t('settings.search')}
            placeholder={t('settings.search')}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          {!!query && (
            <IconBtn
              n="x"
              label={t('settings.search.clear')}
              onClick={() => {
                setQuery('');
                search.current?.focus();
              }}
            />
          )}
        </form>
        <nav>
          {TABS.filter(([k]) => k !== 'hud' || jt.hud).map(([k, icon]) => (
            <button
              key={k}
              className={k === tab ? 'on' : ''}
              aria-label={t('set.' + k)}
              aria-current={k === tab}
              onClick={() => {
                setTab(k);
                setQuery('');
              }}
            >
              <I n={icon} s={18} />
              <span>{t('set.' + k)}</span>
              {k === 'about' && fresh && <i className="pip" />}
            </button>
          ))}
        </nav>
        <div className="pane stack settings-pane" key={tab} ref={pane} hidden={searching}>
          <h2>{t('set.' + tab)}</h2>
          {tabs[tab]()}
        </div>
        {searching && (
          <div className="pane settings-results" ref={resultsPane}>
            <h2>{t('settings.search.results')}</h2>
            <div role="status">{!results.length && <p className="sub">{t('settings.search.empty')}</p>}</div>
            {!!results.length && (
              <ul>
                {results.map(result => (
                  <li key={`${result.tab}:${result.key}`}>
                    <button type="button" onClick={() => openResult(result)}>
                      <b>{result.label}</b>
                      {result.label !== result.section && <small>{result.section}</small>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Engine() {
  const s = useApp(),
    t = useT(),
    x = s.set,
    e = s.engine,
    p = e?.probe,
    verdict = engineVerdict(e),
    pack = usePack(),
    [imp, setImp] = useState(''),
    // simultaneous interpretation: listed once something of it is here, so its two gigabytes can be deleted
    simulHere = filesFor(['simul']).filter(m => s.models.find(x => x.id === m.id)?.status === 'ready'),
    all: Stage[] = [
      'hear',
      'translate',
      'speak',
      ...(needsWorld(s) || app.stageReady('world') ? (['world'] as const) : []),
      ...(simulHere.length ? (['simul'] as const) : []),
    ];
  const st = (g: Stage): string => {
    if (g === 'simul') return e?.simul === 'ready' || e?.simul === 'failed' ? e.simul : 'idle';
    if (!app.stageReady(g)) return 'missing';
    const v = e?.[g];
    if (v === 'ready' || v === 'failed') return v;
    return g === 'world' || s.asleep ? 'idle' : 'starting';
  };
  const missing = (['hear', 'translate', 'speak'] as Stage[]).filter(g => st(g) === 'missing'),
    late = p
      ? (((p.asrMs + p.mtMs + p.voiceFirstMs) * (e?.onGpu ? 0.5 : 1)) / 1000 + (e?.onGpu ? 0.42 : 0.52)).toFixed(1)
      : '';
  return (
    <>
      {s.busy ? (
        <p className="busy">
          <Spin />
          {t(s.busy === 'probe' ? 'ai.testing' : 'ai.starting')}
        </p>
      ) : missing.length ? (
        <p className="verdict none">{t('ai.missing')}</p>
      ) : verdict ? (
        <p className={'verdict ' + verdict}>
          {verdict === 'ready' ? t('ai.ready') : t('verdict.' + verdict, { a: late })}
        </p>
      ) : null}
      <Download />
      {pack.err && <p className="warn">{pack.err}</p>}
      <ul className="stages">
        {all.map(g => (
          <li key={g}>
            <span className="txt">
              <b>{t('st.' + g)}</b>
              <small>
                {(g === 'simul' ? simulHere : filesFor([g], app.lite))
                  .filter(m => !/-(audio|codec)$/.test(m.id))
                  .map(m => (
                    <a
                      key={m.id}
                      href="#"
                      title={m.license}
                      onClick={v => {
                        v.preventDefault();
                        jt.openExternal('https://' + m.source);
                      }}
                    >
                      {m.title}
                    </a>
                  ))}
                {' · '}
                {GB(g === 'simul' ? simulHere.reduce((n, m) => n + m.bytes, 0) : bytesOf([g]))}
              </small>
            </span>
            <em className={st(g)}>{t('ai.' + st(g))}</em>
            {st(g) !== 'missing' && !s.call && (
              <button className="btn text" onClick={() => void app.removeStage(g)}>
                {t('delete')}
              </button>
            )}
            {g === 'world' && canWorld(s) && st(g) === 'missing' && !progress(s) && (
              <button className="btn soft" onClick={() => void pack.get([g])}>
                {t('download')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!!e?.errors.length && <p className="warn">{e.errors[0]}</p>}
      <div className="acts">
        {!!missing.length && !progress(s) && (
          <>
            <button className="btn main" onClick={() => void pack.go('full')}>
              {t('pack.full')} ({GB(bytesOf(missing))})
            </button>
            {missing.length > 1 && (
              <button className="btn soft" onClick={() => void pack.go('captions')}>
                {t('pack.captions')}
              </button>
            )}
          </>
        )}
        {!missing.length && (
          <button className="btn soft" disabled={!!s.busy || !!s.call} onClick={() => void app.probe(true)}>
            {t('ai.test')}
          </button>
        )}
        <button
          className="btn soft"
          onClick={() => void app.importModels().then(r => r.of && setImp(t('ai.imported', { a: r.n, b: r.of })))}
        >
          {t('ai.import')}
        </button>
      </div>
      {imp && <p className="sub">{imp}</p>}
      <Seg
        label={t('give')}
        v={x.giveModels}
        set={v => app.setSetting({ giveModels: v })}
        o={[
          ['ask', t('give.askme')],
          ['yes', t('give.yes')],
          ['no', t('give.no')],
        ]}
      />
      <p className="sub">{t('give.d')}</p>
      <Seg
        label={t('lend')}
        v={x.lend}
        set={v => app.setSetting({ lend: v })}
        o={[
          ['ask', t('give.askme')],
          ['yes', t('give.yes')],
          ['no', t('give.no')],
        ]}
      />
      <p className="sub">{t('lend.d')}</p>
      <Seg
        label={t('serve.set')}
        v={x.holdBack ? 'back' : 'on'}
        set={v => app.setSetting({ holdBack: v === 'back' })}
        o={[
          ['on', t('serve.on')],
          ['back', t('serve.off')],
        ]}
      />
      <p className="sub">{t('serve.set.d')}</p>
      <label className="field">
        <span>{t('ai.device')}</span>
        <select value={x.device} disabled={!!s.call} onChange={v => app.setSetting({ device: v.target.value })}>
          <option value="auto">
            {t('auto')}
            {x.device === 'auto' && e?.device && !s.busy && !s.asleep ? ' · ' + e.device : ''}
          </option>
          {e?.gpus.map(g => (
            <option key={g.index} value={String(g.index)}>
              {g.name}
            </option>
          ))}
          {!!e?.gpus.some(g => !g.integrated) && <option value="lean">{t('ai.lean')}</option>}
          <option value="cpu">{t('ai.cpu')}</option>
        </select>
      </label>
      {e?.nvidiaVisible && !e.gpus.length && x.device !== 'cpu' && !s.busy && <p className="sub">{t('ai.novulkan')}</p>}
      {!!e?.cpuStages?.length && (
        <p className="sub">{t('ai.oncpu', { a: e.cpuStages.map(g => t('st.' + g)).join(t('ai.and')) })}</p>
      )}
      <div className="field">
        <span>{t('ai.folder')}</span>
        <div className="row">
          <small className="path">{s.modelsDir}</small>
          <button className="btn text" onClick={() => jt.showFolder('models')}>
            {t('open')}
          </button>
          <button className="btn text" disabled={!!s.call} onClick={() => void jt.pickModelsDir()}>
            {t('change')}
          </button>
        </div>
      </div>
    </>
  );
}

/** A test of this network that people can run themselves and send to whoever helps them. */
function NetCheck() {
  const s = useApp(),
    t = useT(),
    [busy, setBusy] = useState(false),
    [r, setR] = useState<NetReport>();
  return (
    <div className="netcheck">
      <h3>{t('nc')}</h3>
      <p className="sub">{t('nc.d')}</p>
      <button
        className="btn soft"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setR(await app.checkNet().catch(() => undefined));
          setBusy(false);
        }}
      >
        {busy ? <Spin /> : <I n="link" s={17} />}
        {t(busy ? 'nc.busy' : 'nc.go')}
      </button>
      {r && (
        <div className="stack">
          <p className={r.verdict === 'direct' ? 'good' : r.verdict === 'none' ? 'warn' : 'note'}>
            {t('nc.' + r.verdict)}
          </p>
          <ul className="facts">
            <li>{t(r.udp ? 'nc.udp' : 'nc.noudp')}</li>
            {r.stable !== undefined && <li>{t(r.stable ? 'nc.stable' : 'nc.sym')}</li>}
            <li>{t(r.v6 ? 'nc.v6' : 'nc.nov6')}</li>
            {r.turn !== undefined && <li>{t(r.turn ? 'nc.turn' : 'nc.noturn')}</li>}
            <li>{t('nc.relays', { a: r.relays[0], b: r.relays[1] })}</li>
          </ul>
          <CopyBtn
            text={reportText(r, (jt.web ? 'browser ' : 'desktop ') + (s.info?.version ?? ''))}
            label={t('nc.copy')}
          />
        </div>
      )}
    </div>
  );
}
function Network() {
  const s = useApp(),
    t = useT(),
    x = s.set,
    put = (p: Partial<Settings>) => app.setSetting(p),
    [own, setOwn] = useState(x.relays.join('\n')),
    [turn, setTurn] = useState(x.turn);
  return (
    <>
      <h3>{t('net.signal')}</h3>
      <p className="sub">{t('net.signal.d')}</p>
      <ul className="relays">
        {s.relays.map(r => (
          <li key={r.url}>
            <i className={'dot ' + (r.up ? 'on' : 'off')} />
            {r.url.replace(/^wss?:\/\//, '')}
            <small className="num">{r.up && r.ms !== undefined ? r.ms + ' ms' : ''}</small>
          </li>
        ))}
      </ul>
      <Switch label={t('net.public')} on={x.publicRelays} set={v => put({ publicRelays: v })} />
      <p className="sub">{t('net.public.d')}</p>
      <NetCheck />
      <label className="field">
        <span>{t('net.own')}</span>
        <textarea
          rows={2}
          value={own}
          placeholder="wss://…"
          spellCheck={false}
          onChange={v => setOwn(v.target.value)}
          onBlur={() => put({ relays: own.split(/\s+/).filter(u => /^wss?:\/\/\S+$/.test(u)) })}
        />
      </label>
      <h3>{t('net.turn')}</h3>
      <p className="sub">{t('net.turn.d')}</p>
      <form
        className="stack"
        onSubmit={v => {
          v.preventDefault();
          put({ turn });
        }}
      >
        <label className="field">
          <span>{t('net.addr')}</span>
          <input
            value={turn.url}
            placeholder="turn:example.com:3478"
            spellCheck={false}
            onChange={v => setTurn({ ...turn, url: v.target.value })}
          />
        </label>
        <div className="pair">
          <label className="field">
            <span>{t('net.user')}</span>
            <input value={turn.user} onChange={v => setTurn({ ...turn, user: v.target.value })} />
          </label>
          <label className="field">
            <span>{t('net.pass')}</span>
            <input type="password" value={turn.pass} onChange={v => setTurn({ ...turn, pass: v.target.value })} />
          </label>
        </div>
        <button className="btn soft" disabled={JSON.stringify(turn) === JSON.stringify(x.turn)}>
          {t('save')}
        </button>
      </form>
      {x.turn.url && (
        <Switch label={t('net.only')} hint={t('net.only.d')} on={x.relayOnly} set={v => put({ relayOnly: v })} />
      )}
    </>
  );
}

export function Notes({ text }: { text: string }) {
  const s = useApp(),
    l = notesFor(text, s.set.ui);
  return l.length ? (
    <ul className="notes">
      {l.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  ) : null;
}
function About() {
  const s = useApp(),
    t = useT(),
    u = s.update,
    at = (x: number) => new Date(x).toLocaleString(s.set.ui, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <div className="about">
        <img src="./logo.svg" alt="" width={64} height={64} />
        <span className="txt">
          <b>JustChat {s.info?.version}</b>
          <small>
            {u.state === 'current' && t('up.current')}
            {u.state === 'checking' && t('up.checking')}
            {u.state === 'available' && t('up.available', { a: u.version })}
            {u.state === 'downloading' && t('up.downloading', { a: u.version })}
            {u.state === 'ready' && t('up.ready', { a: u.version })}
            {u.state === 'error' && t('up.error.' + u.reason)}
          </small>
          {(u.state === 'current' || u.state === 'error') && <small>{t('up.at', { a: at(u.at) })}</small>}
        </span>
        {jt.web ? null : u.state === 'available' ? (
          <button className="btn main" onClick={() => void jt.downloadUpdate()}>
            <I n="down" s={18} />
            {t('download')}
            {!!u.bytes && ` (${GB(u.bytes)})`}
          </button>
        ) : u.state === 'ready' ? (
          <button className="btn main" disabled={!!s.call} onClick={() => void jt.installUpdate()}>
            {t('up.install')}
          </button>
        ) : (
          <button
            className="btn soft"
            disabled={u.state === 'checking' || u.state === 'downloading'}
            onClick={() => void jt.checkUpdate()}
          >
            {t('up.check')}
          </button>
        )}
      </div>
      {u.state === 'downloading' && (
        <div className="dl">
          <span className="txt">
            <progress value={u.percent / 100} max={1} />
            <small className="num">
              {u.got ? `${bytes(u.got)} / ${bytes(u.bytes)}` : `${Math.round(u.percent)}%`}
              {u.bps > 0 && ` · ${bytes(u.bps)}/s`}
            </small>
          </span>
        </div>
      )}
      {u.state === 'ready' && <p className="sub">{t(s.call ? 'up.incall' : 'up.ready.d')}</p>}
      {'notes' in u && u.notes && (
        <>
          <h3>{t('up.notes', { a: u.version })}</h3>
          <Notes text={u.notes} />
        </>
      )}
      {!jt.web && (
        <Switch
          label={t('up.auto')}
          hint={t('up.auto.d')}
          on={s.set.autoUpdate}
          set={v => app.setSetting({ autoUpdate: v })}
        />
      )}
      <div className="note">
        <p>{t('fb.about')}</p>
        <button className="btn main" onClick={() => app.ask?.('feedback')}>
          <I n="chat" s={16} />
          {t('fb.title')}
        </button>
      </div>
      <div className="acts">
        {jt.web ? (
          <button className="btn text" onClick={() => jt.openExternal(WEB_HOME + 'download/')}>
            {t('about.download')}
          </button>
        ) : (
          <button className="btn text" onClick={() => jt.openExternal(WEB_HOME)}>
            justchat.party
          </button>
        )}
        {!jt.web && (
          <button className="btn text" onClick={() => jt.showFolder('logs')}>
            {t('about.logs')}
          </button>
        )}
      </div>
      <Support />
    </>
  );
}

/** Supporting JustChat on Ko-fi: one sentence and a link. How thanks arrive is folded away for those who already gave (server/supporters.ts). */
function Support() {
  const t = useT(),
    [st, setSt] = useState<{ code?: string; supporter?: boolean; show?: boolean }>(),
    [tx, setTx] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    app.support({ a: 'state' }).then(setSt, () => setSt({}));
  }, []);
  const run = async (a: Parameters<typeof app.support>[0]) => {
    setBusy(true);
    setErr('');
    try {
      setSt(await app.support(a));
      setTx('');
    } catch (e) {
      setErr((e as Error).message === 'unknown' ? 'sup.tx.bad' : 'sup.fail');
    }
    setBusy(false);
  };
  return (
    <>
      <h3>{t('sup.t')}</h3>
      {st?.supporter ? (
        <>
          <p className="sub">{t('sup.thanks')}</p>
          <Switch label={t('sup.show')} on={!!st.show} set={v => void run({ a: 'show', show: v })} />
        </>
      ) : (
        <>
          <p className="sub">{t('sup.d')}</p>
          <div className="acts">
            <button className="btn soft" onClick={() => jt.openExternal('https://ko-fi.com/hankawa')}>
              {t('sup.go')}
            </button>
          </div>
          {st?.code && (
            <details className="more">
              <summary>{t('sup.more')}</summary>
              <p>{t('sup.how', { a: st.code })}</p>
              <form
                className="pair"
                onSubmit={e => {
                  e.preventDefault();
                  void run({ a: 'claim', tx: tx.trim() });
                }}
              >
                <input
                  value={tx}
                  placeholder={t('sup.tx')}
                  aria-label={t('sup.tx')}
                  spellCheck={false}
                  autoCapitalize="none"
                  onChange={e => setTx(e.target.value)}
                />
                <button className="btn soft" disabled={!tx.trim() || busy}>
                  {t('sup.tx.go')}
                </button>
              </form>
              <p>
                <small>{t('sup.private')}</small>
              </p>
            </details>
          )}
        </>
      )}
      {err && <p className="warn">{t(err)}</p>}
    </>
  );
}

/** A voice for others to hear me in when there is no recording of mine: like my own (automatic), or one of six that belong to nobody (research 21). */
function GenericVoices() {
  const s = useApp(),
    t = useT(),
    x = s.set,
    [playing, setPlaying] = useState<string>(),
    none = x.voiceShare === 'none',
    play = (id: string) => {
      const a = new Audio(`./voices/${id}-${s.set.ui}.m4a`);
      setPlaying(id);
      a.onended = a.onerror = () => setPlaying(p => (p === id ? undefined : p));
      void a.play().catch(() => setPlaying(undefined));
    };
  return (
    <>
      <h3>{t('gv.t')}</h3>
      <p className="sub">{t(none ? 'gv.d.none' : 'gv.d')}</p>
      <div className="gvoices" role="radiogroup" aria-label={t('gv.t')}>
        {!none && (
          <button
            role="radio"
            aria-checked={x.genVoice === 'auto'}
            className={'gv' + (x.genVoice === 'auto' ? ' on' : '')}
            onClick={() => app.setSetting({ genVoice: 'auto' })}
          >
            <b>{t('gv.auto')}</b>
            <span>{t('gv.auto.d')}</span>
          </button>
        )}
        {GENERIC.map(g => {
          const on = x.genVoice === g.id || (none && x.genVoice === 'auto' && g.id === 'g4');
          return (
            <div key={g.id} className={'gv' + (on ? ' on' : '')}>
              <button role="radio" aria-checked={on} onClick={() => app.setSetting({ genVoice: g.id })}>
                <b>{t('gv.' + g.id)}</b>
              </button>
              <button className="icon" aria-label={t('gv.play')} title={t('gv.play')} onClick={() => play(g.id)}>
                {playing === g.id ? <Spin /> : <I n="play" s={16} />}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
