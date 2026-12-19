// Which versions can work together. The browser version is always the newest, installed programs are not, so every client says with its profile what it is
// (`ver`) and which versions it still understands (`min`). Nothing is negotiated: both sides read the same two numbers and come to the same result.
//
// How long old versions are supported, and what to do when a change breaks them: docs/PROTOCOL.md.

/** The oldest version this one can work with. Raise it only together with a new minor version, and say so in the release notes. */
export const OLDEST = '0.3.0';

/** What appeared when. Ask `knows` instead of comparing versions in other places. */
const SINCE = {
  /** pictures, group messages, languages beyond the first nine */ profiles: '0.2.1',
  channels: '0.3.0',
  screens: '0.3.0',
  /** translate messages and whole calls for others */ favours: '0.3.0',
  /** files in messages; before, a direct message shows only the file's name and a group message with a file is left out */ files:
    '0.6.1',
} as const;
export type Feature = keyof typeof SINCE;

/** Negative when `a` is the older version. */
export const versionCmp = (a: string, b: string) => {
  const [x, y] = [a, b].map(v => v.split(/[.-]/).map(n => parseInt(n) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};
/** 0.2.0 did not say which version it is. */
export const knows = (ver: string | undefined, f: Feature) => versionCmp(ver ?? '0.2.0', SINCE[f]) >= 0;
export type Fit = 'same' | 'older' | 'newer' | 'they-must' | 'i-must';
/** How somebody with `ver`, who understands versions from `min` on, fits to me. */
export function fit(mine: string, ver = '0.2.0', min = '0.0.0'): Fit {
  if (versionCmp(mine, min) < 0) return 'i-must';
  if (versionCmp(ver, OLDEST) < 0) return 'they-must';
  const d = versionCmp(ver, mine);
  return d < 0 ? 'older' : d > 0 ? 'newer' : 'same';
}
