// A name, an avatar or matching channel names never prove that two groups are the same.
type Key = { secret: string };
type Move = Key & { next: string };
export function successor(key: string, groups: readonly Key[], moves: readonly Move[]) {
  const seen = new Set<string>();
  let target = key;
  for (let cursor = key; ;) {
    if (seen.has(cursor)) return key;
    seen.add(cursor);
    const next = moves.find(m => m.secret === cursor)?.next;
    if (!next) return target;
    if (groups.some(g => g.secret === next)) target = next;
    cursor = next;
  }
}
export function activeGroups<T extends Key>(groups: T[], moves: readonly Move[]) {
  const seen = new Set<string>();
  return groups.filter(
    g => successor(g.secret, groups, moves) === g.secret && !seen.has(g.secret) && seen.add(g.secret),
  );
}
export function withHistory<T extends { id: string; at: number }>(current: T[], past: T[]) {
  if (!past.length) return current;
  const seen = new Set(current.map(m => m.id));
  return [...current, ...past.filter(m => !seen.has(m.id) && seen.add(m.id))].sort(
    (a, b) => a.at - b.at || a.id.localeCompare(b.id),
  );
}
