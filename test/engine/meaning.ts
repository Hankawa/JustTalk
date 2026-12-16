// What the listener ends up with: the translation of what each version heard, against the translation of what was really said.
import fs from 'node:fs';
import { LAB, makeEngine } from './harness.ts';
const e = makeEngine('auto', 'meaning') as any;
await e.start(['translate']);
const L = (f: string) =>
  JSON.parse(fs.readFileSync(`${LAB}/conv/out/${f}-vulkan.json`, 'utf8')).filter((r: any) =>
    /^(ramc|ramcfast|net)$/.test(r.set),
  ) as { ref: string; hyp: string; set: string }[];
const grams = (s: string) => {
  const m = new Map<string, number>(),
    t = s.toLowerCase().replace(/[\p{P}\s]+/gu, ' ');
  for (let n = 1; n <= 6; n++)
    for (let i = 0; i + n <= t.length; i++) m.set(t.slice(i, i + n), (m.get(t.slice(i, i + n)) ?? 0) + 1);
  return m;
};
const chrf = (h: string, r: string) => {
  const a = grams(h),
    b = grams(r);
  let p = 0,
    q = 0;
  for (let n = 1; n <= 6; n++) {
    let m = 0,
      x = 0,
      y = 0;
    for (const [k, v] of a)
      if (k.length === n) {
        x += v;
        m += Math.min(v, b.get(k) ?? 0);
      }
    for (const [k, v] of b) if (k.length === n) y += v;
    p += m / Math.max(1, x) / 6;
    q += m / Math.max(1, y) / 6;
  }
  return (100 * 5 * p * q) / Math.max(1e-9, 4 * p + q);
};
const bare = (s: string) => s.replace(/[\p{P}\s]/gu, '');
const ref = new Map<string, string>();
for (const [name, f] of [
  ['0.1.0 final model', 'cohere'],
  ['0.2.0', 'q17q4'],
  ['0.2.0 small', 'q06q4'],
]) {
  const R = L(f);
  let s = 0,
    bad = 0;
  const ex: string[] = [];
  for (const r of R) {
    const k = bare(r.ref);
    if (!ref.has(k)) ref.set(k, await e.translate(k, 'en'));
    const h = bare(r.hyp),
      t = h ? await e.translate(h, 'en').catch(() => '') : '',
      c = chrf(t, ref.get(k)!);
    s += c;
    if (c < 35) {
      bad++;
      if (ex.length < 4) ex.push(`said [${r.ref}] heard [${r.hyp}] got [${t}]`);
    }
  }
  console.log(
    `${name}: agreement with the translation of what was said ${(s / R.length).toFixed(1)}, clearly different meaning ${bad}/${R.length} (${((100 * bad) / R.length).toFixed(0)}%)\n  ${ex.join('\n  ')}`,
  );
}
await e.stop();
process.exit(0);
