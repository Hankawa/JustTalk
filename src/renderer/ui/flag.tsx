// Small flags, drawn here because Chromium on Windows shows flag emoji as two letters. Simplified for 16 pixels: emblems become a dot,
// stars a few points. Only the countries of src/shared/marks.ts; anything else shows the language's code.
import type { ReactNode } from 'react';
import type { Lang } from '../../shared/langs.ts';
import { markOf } from '../../shared/marks.ts';
import { regionName } from '../../shared/regions.ts';
import { useApp } from './common.tsx';
import { langName } from './langs.tsx';

const W = 30,
  H = 20;
/** stripes from top to bottom (h) or left to right (v), equal unless weighted */
const stripes = (dir: 'h' | 'v', cols: string[], w: number[] = cols.map(() => 1)) => {
  const sum = w.reduce((a, b) => a + b, 0);
  let at = 0;
  return cols.map((c, i) => {
    const a = at,
      size = ((dir === 'h' ? H : W) * w[i]) / sum;
    at += size;
    return dir === 'h' ? (
      <rect key={i} x={0} y={a} width={W} height={size + 0.05} fill={c} />
    ) : (
      <rect key={i} x={a} y={0} width={size + 0.05} height={H} fill={c} />
    );
  });
};
const star = (cx: number, cy: number, r: number, fill: string, rot = 0) => (
  <polygon
    fill={fill}
    points={Array.from({ length: 10 }, (_, i) => {
      const a = ((i * 36 + rot - 90) * Math.PI) / 180,
        q = i % 2 ? r * 0.4 : r;
      return `${(cx + q * Math.cos(a)).toFixed(2)},${(cy + q * Math.sin(a)).toFixed(2)}`;
    }).join(' ')}
  />
);
const dot = (cx: number, cy: number, r: number, fill: string) => <circle cx={cx} cy={cy} r={r} fill={fill} />;
/** the Union Flag in a w×h box; a nested svg clips to its own box */
const union = (w = W, h = H) => (
  <svg x={0} y={0} width={w} height={h} viewBox="0 0 60 30" preserveAspectRatio="none">
    <g>
      <path d="M0 0h60v30H0z" fill="#012169" />
      <path d="M0 0l60 30M60 0L0 30" stroke="#fff" strokeWidth="6" />
      <path d="M0 0l60 30M60 0L0 30" stroke="#C8102E" strokeWidth="2" />
      <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
      <path d="M30 0v30M0 15h60" stroke="#C8102E" strokeWidth="6" />
    </g>
  </svg>
);
const FLAGS: Record<string, () => ReactNode> = {
  CN: () => (
    <>
      <rect width={W} height={H} fill="#DE2910" />
      {star(5.5, 5.5, 3.2, '#FFDE00')}
      {star(10.5, 2.2, 1.05, '#FFDE00', 20)}
      {star(12.6, 4.4, 1.05, '#FFDE00', 45)}
      {star(12.6, 7.4, 1.05, '#FFDE00', 0)}
      {star(10.5, 9.4, 1.05, '#FFDE00', 20)}
    </>
  ),
  JP: () => (
    <>
      <rect width={W} height={H} fill="#fff" />
      {dot(15, 10, 6, '#BC002D')}
    </>
  ),
  KR: () => (
    <>
      <rect width={W} height={H} fill="#fff" />
      <path d="M10 10a5 5 0 0 1 10 0z" fill="#CD2E3A" />
      <path d="M10 10a5 5 0 0 0 10 0z" fill="#0047A0" />
      <g stroke="#000" strokeWidth="1.2">
        <path d="M3.5 6.5l3-4M4.7 7.3l3-4M25 2.5l3 4M23.8 3.3l3 4M3.5 13.5l3 4M4.7 12.7l3 4M25 17.5l3-4M23.8 16.7l3-4" />
      </g>
    </>
  ),
  TH: () => stripes('h', ['#A51931', '#F4F5F8', '#2D2A4A', '#F4F5F8', '#A51931'], [1, 1, 2, 1, 1]),
  VN: () => (
    <>
      <rect width={W} height={H} fill="#DA251D" />
      {star(15, 10.4, 6, '#FFFF00')}
    </>
  ),
  ID: () => stripes('h', ['#CE1126', '#fff']),
  MY: () => (
    <>
      {stripes(
        'h',
        Array.from({ length: 14 }, (_, i) => (i % 2 ? '#fff' : '#CC0001')),
      )}
      <rect width={15} height={11.4} fill="#010066" />
      {dot(6, 5.7, 3.8, '#FC0')}
      {dot(7.2, 5.7, 3.1, '#010066')}
      {star(11, 5.7, 2.4, '#FC0')}
    </>
  ),
  TR: () => (
    <>
      <rect width={W} height={H} fill="#E30A17" />
      {dot(11.5, 10, 5, '#fff')}
      {dot(12.8, 10, 4, '#E30A17')}
      {star(18, 10, 2.5, '#fff', -18)}
    </>
  ),
  PL: () => stripes('h', ['#fff', '#DC143C']),
  SE: () => (
    <>
      <rect width={W} height={H} fill="#006AA7" />
      <path d="M9 0h4v20H9zM0 8h30v4H0z" fill="#FECC00" />
    </>
  ),
  NL: () => stripes('h', ['#AE1C28', '#fff', '#21468B']),
  RU: () => stripes('h', ['#fff', '#0039A6', '#D52B1E']),
  IN: () => (
    <>
      {stripes('h', ['#FF9933', '#fff', '#138808'])}
      <circle cx={15} cy={10} r={2.6} fill="none" stroke="#000080" strokeWidth={0.9} />
    </>
  ),
  IT: () => stripes('v', ['#009246', '#fff', '#CE2B37']),
  DE: () => stripes('h', ['#000', '#DD0000', '#FFCE00']),
  FR: () => stripes('v', ['#002395', '#fff', '#ED2939']),
  AT: () => stripes('h', ['#ED2939', '#fff', '#ED2939']),
  CH: () => (
    <>
      <rect width={W} height={H} fill="#DA291C" />
      <path d="M13.5 4h3v4.5H21v3h-4.5V16h-3v-4.5H9v-3h4.5z" fill="#fff" />
    </>
  ),
  BE: () => stripes('v', ['#000', '#FDDA24', '#EF3340']),
  CA: () => (
    <>
      {stripes('v', ['#D52B1E', '#fff', '#D52B1E'], [1, 2, 1])}
      <path
        d="M15 4.5l1.2 2.4 1.6-.6-.6 3.4 2-1.8.6 1.3 1.6-.3-.8 2.2.9.4-3.6 2.6.3 1.3-2.8-.4V17h-.8v-1.9l-2.8.4.3-1.3-3.6-2.6.9-.4-.8-2.2 1.6.3.6-1.3 2 1.8-.6-3.4 1.6.6z"
        fill="#D52B1E"
      />
    </>
  ),
  SN: () => (
    <>
      {stripes('v', ['#00853F', '#FDEF42', '#E31B23'])}
      {star(15, 10.3, 2.8, '#00853F')}
    </>
  ),
  CI: () => stripes('v', ['#F77F00', '#fff', '#009E60']),
  ES: () => stripes('h', ['#AA151B', '#F1BF00', '#AA151B'], [1, 2, 1]),
  MX: () => (
    <>
      {stripes('v', ['#006847', '#fff', '#CE1126'])}
      {dot(15, 10, 2.2, '#8C5A2B')}
    </>
  ),
  AR: () => (
    <>
      {stripes('h', ['#74ACDF', '#fff', '#74ACDF'])}
      {dot(15, 10, 2, '#F6B40E')}
    </>
  ),
  CO: () => stripes('h', ['#FCD116', '#003893', '#CE1126'], [2, 1, 1]),
  EC: () => (
    <>
      {stripes('h', ['#FFDD00', '#034EA2', '#ED1C24'], [2, 1, 1])}
      {dot(15, 10, 2.4, '#8B6A3E')}
    </>
  ),
  CL: () => (
    <>
      <rect width={W} height={H} fill="#fff" />
      <rect y={10} width={W} height={10} fill="#D52B1E" />
      <rect width={10} height={10} fill="#0039A6" />
      {star(5, 5, 2.6, '#fff')}
    </>
  ),
  PE: () => stripes('v', ['#D91023', '#fff', '#D91023']),
  VE: () => (
    <>
      {stripes('h', ['#FFCC00', '#00247D', '#CF142B'])}
      {[9.5, 12.2, 15, 17.8, 20.5].map((x, i) => (
        <circle key={i} cx={x} cy={i === 0 || i === 4 ? 10.6 : i === 2 ? 8.6 : 9.2} r={0.75} fill="#fff" />
      ))}
    </>
  ),
  CU: () => (
    <>
      {stripes('h', ['#002A8F', '#fff', '#002A8F', '#fff', '#002A8F'])}
      <path d="M0 0l13 10L0 20z" fill="#CF142B" />
      {star(4.6, 10, 2.6, '#fff')}
    </>
  ),
  US: () => (
    <>
      {stripes(
        'h',
        Array.from({ length: 13 }, (_, i) => (i % 2 ? '#fff' : '#B22234')),
      )}
      <rect width={12} height={10.77} fill="#3C3B6E" />
      {[0, 1, 2, 3].flatMap(r =>
        [0, 1, 2, 3].map(c => <circle key={`${r}${c}`} cx={1.8 + c * 2.8} cy={1.7 + r * 2.5} r={0.55} fill="#fff" />),
      )}
    </>
  ),
  GB: () => union(),
  AU: () => (
    <>
      <rect width={W} height={H} fill="#012169" />
      {union(15, 10)}
      {star(7.5, 15, 2.3, '#fff')}
      {star(22.5, 4, 1.1, '#fff')}
      {star(19, 9, 1.1, '#fff')}
      {star(26, 8, 1.1, '#fff')}
      {star(22.5, 16, 1.2, '#fff')}
    </>
  ),
  NZ: () => (
    <>
      <rect width={W} height={H} fill="#012169" />
      {union(15, 10)}
      {star(22.5, 4.5, 1.3, '#C8102E')}
      {star(19.5, 9.5, 1.3, '#C8102E')}
      {star(25.5, 8.5, 1.1, '#C8102E')}
      {star(22.5, 16, 1.5, '#C8102E')}
    </>
  ),
  IE: () => stripes('v', ['#169B62', '#fff', '#FF883E']),
  ZA: () => (
    <>
      <rect width={W} height={10} fill="#E03C31" />
      <rect y={10} width={W} height={10} fill="#001489" />
      <path d="M0 0h4.5l9 7.5H30v5H13.5l-9 7.5H0z" fill="#fff" />
      <path d="M0 1.8h1.8L11.8 9.5H30v1H11.8L1.8 18.2H0z" fill="#007749" />
      <path d="M0 0l12 10L0 20z" fill="#007749" />
      <path d="M0 3l8.5 7L0 17z" fill="#FFB81C" />
      <path d="M0 4.8l6.3 5.2L0 15.2z" fill="#000" />
    </>
  ),
  SG: () => (
    <>
      <rect width={W} height={10} fill="#EF3340" />
      <rect y={10} width={W} height={10} fill="#fff" />
      {dot(5.5, 5, 3.4, '#fff')}
      {dot(6.8, 5, 3, '#EF3340')}
      {[0, 1, 2, 3, 4].map(i => {
        const a = ((i * 72 - 90) * Math.PI) / 180;
        return <circle key={i} cx={9.6 + 1.7 * Math.cos(a)} cy={5 + 1.7 * Math.sin(a)} r={0.55} fill="#fff" />;
      })}
    </>
  ),
  PH: () => (
    <>
      <rect width={W} height={10} fill="#0038A8" />
      <rect y={10} width={W} height={10} fill="#CE1126" />
      <path d="M0 0l17.3 10L0 20z" fill="#fff" />
      {dot(5.8, 10, 2.2, '#FCD116')}
    </>
  ),
  NG: () => stripes('v', ['#008751', '#fff', '#008751']),
  BR: () => (
    <>
      <rect width={W} height={H} fill="#009C3B" />
      <path d="M15 2.2L27.5 10 15 17.8 2.5 10z" fill="#FFDF00" />
      {dot(15, 10, 4.2, '#002776')}
    </>
  ),
  PT: () => (
    <>
      {stripes('v', ['#006600', '#FF0000'], [2, 3])}
      {dot(12, 10, 3.4, '#FFCC00')}
      {dot(12, 10, 2.1, '#FF0000')}
    </>
  ),
  AO: () => (
    <>
      {stripes('h', ['#CC092F', '#000'])}
      <path d="M12.5 7.5a4 4 0 1 0 5 4.5" fill="none" stroke="#FFCB00" strokeWidth="1.1" />
      {star(14, 8.8, 1.3, '#FFCB00')}
    </>
  ),
  MZ: () => (
    <>
      {stripes('h', ['#009A44', '#fff', '#000', '#fff', '#FCE100'], [6, 1, 6, 1, 6])}
      <path d="M0 0l12 10L0 20z" fill="#D21034" />
      {star(4.3, 10, 2.6, '#FCE100')}
    </>
  ),
};
export const hasFlag = (c: string | undefined) => !!c && c in FLAGS;

/** The mark itself: a flag, else the language's code in a small box. */
export function Flag({ country, code, size = 16 }: { country?: string; code?: string; size?: number }) {
  const f = country && FLAGS[country];
  if (!f)
    return code ? (
      <span className="flag code" style={{ fontSize: Math.max(8, size * 0.56) }}>
        {code}
      </span>
    ) : null;
  return (
    <svg className="flag" viewBox={`0 0 ${W} ${H}`} width={size} height={(size * H) / W} aria-hidden="true">
      {f()}
    </svg>
  );
}

/** Somebody's own language and where they speak it, as a mark; its title says it in words. */
export function LangMark({ lang, from, size }: { lang?: Lang; from?: string; size?: number }) {
  const s = useApp(),
    m = markOf(lang, from);
  if (!m || !lang) return null;
  const where = from && m.country === from ? ' · ' + regionName(from, s.set.ui) : '';
  return (
    <span
      className="mark"
      title={langName(lang, s.set.ui) + where}
      role="img"
      aria-label={langName(lang, s.set.ui) + where}
    >
      <Flag country={m.country} code={m.code} size={size} />
    </span>
  );
}
