// Announcements from the operator (server/news.ts) and how a new version is told: one way of showing things, by how much they matter.
// A note waits on the home page; an alert is a thin strip; a feature is introduced once after the program starts. Nothing of it appears during a
// call, during onboarding or over another dialog, and what was read or closed stays away (a changed announcement counts as new).
import { app, type News } from '../app.ts';
import { jt } from '../engine-client.ts';
import { Dialog, I, IconBtn, useApp, useT } from './common.tsx';

/** a.b.c is older than x.y.z */
export function older(a: string, b: string) {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
}
function More({ n }: { n: News }) {
  const t = useT();
  return n.link ? (
    <a
      href={n.link}
      onClick={e => {
        e.preventDefault();
        jt.openExternal(n.link!);
      }}
    >
      {t('news.more')}
    </a>
  ) : null;
}
/** Notes on the home page: until they are closed. */
export function NewsCards() {
  const s = useApp(),
    t = useT(),
    notes = s.news.filter(n => n.level === 'note' && app.newsUnread(n)).slice(0, 3);
  if (!notes.length) return null;
  return (
    <div className="cards wide news">
      {notes.map(n => {
        const x = app.newsIn(n);
        return (
          <div key={n.id} className="card news" dir="auto">
            <I n="info" s={20} />
            <span className="txt">
              <b>{x.title}</b>
              {x.text && <span className="body">{x.text}</span>}
              <More n={n} />
            </span>
            <IconBtn n="x" s={16} label={t('close')} onClick={() => app.newsSeen(n)} />
          </div>
        );
      })}
    </div>
  );
}
/** An alert (maintenance, something everybody should know) as a strip at the top; not during a call. */
export function NewsStrip() {
  const s = useApp(),
    t = useT(),
    n = s.news.find(x => x.level === 'alert' && app.newsUnread(x));
  if (!n || s.call) return null;
  const x = app.newsIn(n);
  return (
    <div className="strip news" dir="auto">
      <I n="info" s={18} />
      <span className="txt">
        <b>{x.title}</b>
        {x.text && <> {x.text}</>} <More n={n} />
      </span>
      <IconBtn n="x" s={16} label={t('close')} onClick={() => app.newsSeen(n)} />
    </div>
  );
}
/** A new feature, introduced once after the program starts; on a desktop only once it has the version that brings it. */
export function FeatureIntro({ busy }: { busy: boolean }) {
  const s = useApp(),
    t = useT(),
    mine = s.info?.version ?? '',
    n = s.news.find(
      x => x.level === 'feature' && app.newsUnread(x) && (jt.web || !x.ver || (!!mine && !older(mine, x.ver))),
    );
  if (!n || busy || s.call || !s.onboarded) return null;
  const x = app.newsIn(n);
  return (
    <Dialog title={x.title} onClose={() => app.newsSeen(n)}>
      <div className="stack" dir="auto">
        {x.text
          .split(/\n+/)
          .filter(Boolean)
          .map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        <div className="acts end">
          <More n={n} />
          <button className="btn main" onClick={() => app.newsSeen(n)}>
            {t('news.ok')}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
/** What a version that is not installed yet brings, as its feature announcement tells it. */
export function featureOf(version: string): News | undefined {
  const mine = app.state.info?.version ?? '';
  return app.state.news.find(
    n => n.level === 'feature' && n.ver && !older(version, n.ver) && (!mine || older(mine, n.ver)),
  );
}
