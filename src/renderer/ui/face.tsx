// People are speech bubbles. Whoever has no picture gets a small generated character: the same key always gives the same face, its colour is the one the
// person chose, and while they speak its mouth moves with their voice (--lv, set by the call view).
import type { CSSProperties } from 'react';
import { app, type Look } from '../app.ts';
import type { Lang } from '../../shared/langs.ts';
import { LangMark } from './flag.tsx';

export const FACES = 60;
/** 0..FACES-1, from the public key, unless the person picked another one. */
export const faceOf = (pk: string, face?: number) => (face ?? parseInt(pk.slice(6, 12) || '0', 16)) % FACES;

const EYES = [
  <>
    <circle cx="24" cy="29" r="3.4" />
    <circle cx="42" cy="29" r="3.4" />
  </>,
  <>
    <ellipse cx="24" cy="28" rx="3" ry="4.6" />
    <ellipse cx="42" cy="28" rx="3" ry="4.6" />
  </>,
  <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
    <path d="M19.500 30.500q4.500-5.500 9 0M37.500 30.500q4.500-5.500 9 0" />
  </g>,
  <>
    <circle cx="23" cy="28" r="5.200" fill="#fff" />
    <circle cx="43" cy="28" r="5.200" fill="#fff" />
    <circle cx="24.200" cy="28.800" r="2.700" />
    <circle cx="44.200" cy="28.800" r="2.700" />
  </>,
  <>
    <circle cx="24" cy="29" r="3.400" />
    <path d="M37.500 29.500h9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </>,
];
const SMILES = ['M27 40q6 6 12 0', 'M28 41h10', 'M26 39q7 9 14 0z', 'M29 41.500q4 3 9-1.500'];
/** A second tone behind the face, so that two people with the same colour still differ. */
const BACKS = [
  'M0 46q32-16 64 0v18H0z',
  'M64 0v64L22 0z',
  'M0 0h26a26 26 0 0 1-26 26z',
  'M64 22a42 42 0 0 0-42 42h42z',
  'M32 64a32 32 0 0 1-32-32h14a18 18 0 0 0 18 18z',
];

export function Character({ pk, look }: { pk: string; look: Look }) {
  const n = faceOf(pk, look.face),
    tilt = ((n * 7) % 13) - 6,
    back = BACKS[n % BACKS.length],
    eyes = EYES[Math.floor(n / 3) % EYES.length],
    smile = SMILES[Math.floor(n / 5) % SMILES.length];
  return (
    <svg className="char" viewBox="0 0 64 64" aria-hidden="true">
      <path className="back" d={back} />
      <g className="feat" transform={`rotate(${tilt} 32 34)`}>
        <g className="eyes">{eyes}</g>
        <path
          className="smile"
          d={smile}
          fill={smile.endsWith('z') ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse className="open" cx="33" cy="42" rx="5.500" ry="6" />
      </g>
    </svg>
  );
}

export const hue = (h: number) => ({ '--h': h }) as CSSProperties;

interface Who extends Look {
  pk?: string;
  id?: string;
  name: string;
}
export type Dot = 'on' | 'call' | 'dnd' | 'off';
/** One person. `mine` turns the bubble's tail to the other side; `mark`: their own language and where they speak it, as a small flag. */
export function Face({
  p,
  size = 36,
  dot,
  mine,
  mark,
}: {
  p: Who;
  size?: number;
  dot?: Dot;
  mine?: boolean;
  mark?: { lang?: Lang; from?: string };
}) {
  const src = p.av && app.state.pics[p.av],
    pk = p.pk ?? p.id ?? '';
  return (
    <span className={'face' + (mine ? ' mine' : '')} style={{ ...hue(p.hue), '--s': size + 'px' } as CSSProperties}>
      <span className="pic">{src ? <img src={src} alt="" draggable={false} /> : <Character pk={pk} look={p} />}</span>
      {dot && <i className={'dot ' + dot} />}
      {mark && <LangMark lang={mark.lang} from={mark.from} size={Math.round(Math.min(24, Math.max(14, size * 0.3)))} />}
      {app.state.badges[pk] && (
        <svg className="thanks" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 14s-5.5-3.4-5.5-7.3A3 3 0 0 1 8 4.6a3 3 0 0 1 5.5 2.1C13.5 10.6 8 14 8 14z" />
        </svg>
      )}
    </span>
  );
}
/** Several people, overlapping. */
export const Faces = ({ pks, size = 22, max = 4 }: { pks: string[]; size?: number; max?: number }) => (
  <span className="faces">
    {pks.slice(0, max).map(pk => (
      <Face key={pk} p={app.look(pk)} size={size} />
    ))}
    {pks.length > max && <small className="num">+{pks.length - max}</small>}
  </span>
);
/** Groups are rounded squares, so a place never looks like a person. */
export function GroupPic({ g, size = 40 }: { g: { name: string; secret: string; av?: string }; size?: number }) {
  const src = g.av && app.state.pics[g.av],
    h = [...g.secret].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="gpic" style={{ ...hue(h), '--s': size + 'px' } as CSSProperties}>
      {src ? <img src={src} alt="" draggable={false} /> : <b>{[...(g.name.trim() || '?')].slice(0, 2).join('')}</b>}
    </span>
  );
}
