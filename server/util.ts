/** One line of JSON per event, for journald. Never contents, names or keys. */
export const log = (what: string, d: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ at: new Date().toISOString(), what, ...d }));
/** At most `n` per `ms` for each key. */
export function limiter(n: number, ms: number) {
  const seen = new Map<string, { n: number; t: number }>();
  return (k: string) => {
    const now = Date.now();
    if (seen.size > 5000) for (const [x, v] of seen) if (now - v.t > ms) seen.delete(x);
    let v = seen.get(k);
    if (!v || now - v.t > ms) seen.set(k, (v = { n: 0, t: now }));
    return ++v.n <= n;
  };
}
