// Transcripts of calls somebody chose to keep: the list, one of them with what was said and what it became, saving, copying and deleting.
import { useEffect, useState } from 'react';
import { app } from '../app.ts';
import { jt } from '../engine-client.ts';
import { recordText, type CallRecord } from '../../shared/records.ts';
import { CopyBtn, Dialog, I, IconBtn, Spin, useApp, useT } from './common.tsx';
import { hue } from './face.tsx';

const when = (at: number, ui: string) =>
  new Date(at).toLocaleString(ui, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const clock = (at: number, ui: string) => new Date(at).toLocaleTimeString(ui, { hour: '2-digit', minute: '2-digit' });
const minutes = (a: number, b: number) => Math.max(1, Math.round((b - a) / 60000));

export function RecordsDialog({ id: first, close }: { id?: string; close: () => void }) {
  const s = useApp(),
    t = useT(),
    [id, setId] = useState(first),
    [sure, setSure] = useState(false);
  useEffect(() => void app.loadRecords(), []);
  return (
    <Dialog title={t('rec.title')} onClose={close} kind="big records">
      {id ? (
        <One id={id} back={() => setId(undefined)} />
      ) : (
        <div className="stack">
          <p className="rechint">
            <I n="lock" s={15} />
            {t('rec.where')}
          </p>
          {!s.records.length && <p className="empty">{t('rec.none')}</p>}
          <div className="reclist">
            {s.records.map(r => (
              <button key={r.id} className="card row" onClick={() => setId(r.id)}>
                <I n="note" s={22} />
                <span className="txt">
                  <b>{r.place}</b>
                  <small>
                    {when(r.at, s.set.ui)} · {t('rec.min', { n: minutes(r.at, r.end) })} · {t('rec.lines', { n: r.n })}
                  </small>
                  <small>{r.people.join(', ')}</small>
                </span>
              </button>
            ))}
          </div>
          {s.records.length > 0 && (
            <p className="recacts">
              {sure ? (
                <>
                  <span>{t('rec.delall.q', { n: s.records.length })}</span>
                  <button className="btn soft" onClick={() => setSure(false)}>
                    {t('cancel')}
                  </button>
                  <button className="btn text bad" onClick={() => void app.dropRecord().then(() => setSure(false))}>
                    {t('rec.delall')}
                  </button>
                </>
              ) : (
                <button className="btn text" onClick={() => setSure(true)}>
                  {t('rec.delall')}
                </button>
              )}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

function One({ id, back }: { id: string; back: () => void }) {
  const s = useApp(),
    t = useT(),
    [r, setR] = useState<CallRecord | null>(),
    [sure, setSure] = useState(false);
  useEffect(() => {
    void jt.records.get(id).then(x => setR(x ?? null));
  }, [id]);
  if (r === undefined) return <Spin />;
  if (r === null) return <p className="empty">{t('rec.gone')}</p>;
  const text = recordText(r, at => new Date(at).toLocaleString(s.set.ui)),
    save = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      a.download = `JustChat ${new Date(r.at).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
  return (
    <div className="stack rec">
      <header className="row">
        <IconBtn n="back" label={t('back')} onClick={back} />
        <span className="txt">
          <b>{r.place}</b>
          <small>
            {when(r.at, s.set.ui)} · {t('rec.min', { n: minutes(r.at, r.end) })} · {r.people.join(', ')}
          </small>
        </span>
      </header>
      <div className="reclines">
        {r.lines.map((l, i) => (
          <p key={i} style={hue(app.look(l.who).hue)}>
            <time>{clock(l.at, s.set.ui)}</time>
            <b>{l.name}</b>
            <span>
              {l.text}
              {l.typed && <small> {t('rec.typed')}</small>}
            </span>
            {l.out && <span className="out">{l.out}</span>}
          </p>
        ))}
      </div>
      <p className="recacts">
        {sure ? (
          <>
            <span>{t('rec.del.q')}</span>
            <button className="btn soft" onClick={() => setSure(false)}>
              {t('cancel')}
            </button>
            <button className="btn text bad" onClick={() => void app.dropRecord(r.id).then(back)}>
              {t('rec.del')}
            </button>
          </>
        ) : (
          <>
            <button className="btn text" onClick={() => setSure(true)}>
              {t('rec.del')}
            </button>
            <CopyBtn text={text} label={t('copy')} />
            <button className="btn soft" onClick={save}>
              <I n="down" s={16} />
              {t('rec.save')}
            </button>
          </>
        )}
      </p>
    </div>
  );
}

/** After a call whose transcript was kept: where it is now. */
export function KeptStrip({ ask }: { ask: (d: string) => void }) {
  const s = useApp(),
    t = useT(),
    k = s.kept;
  if (!k || s.call) return null;
  return (
    <div className="strip">
      <I n="note" s={18} />
      <span className="txt">{t('rec.saved', { n: k.n })}</span>
      <button
        className="btn soft"
        onClick={() => {
          ask('records:' + k.id);
          app.forgetKept();
        }}
      >
        {t('rec.open')}
      </button>
      <IconBtn n="x" s={16} label={t('close')} onClick={() => app.forgetKept()} />
    </div>
  );
}

/** Before a research recording: what it keeps, and that the others are asked first. */
export function ResearchAsk({ close }: { close: () => void }) {
  const t = useT();
  return (
    <Dialog title={t('res.title')} onClose={close}>
      <div className="stack">
        <p>{t('res.ask')}</p>
        <p className="recacts">
          <button className="btn soft" onClick={close}>
            {t('cancel')}
          </button>
          <button
            className="btn main"
            onClick={() => {
              app.researchCall(true);
              close();
            }}
          >
            {t('res.start')}
          </button>
        </p>
      </div>
    </Dialog>
  );
}
