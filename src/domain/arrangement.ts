import { newId, type Arrangement, type Group, type GroupSuggestion } from './model';

export const UNSORTED = 'unsorted';
const now = () => Date.now();
const touch = (a: Arrangement, patch: Partial<Arrangement>): Arrangement => ({ ...a, ...patch, updatedAt: now() });

export const emptyArrangement = (snapshotId: string, entryIds: readonly string[]): Arrangement =>
  ({ snapshotId, groups: [], unsorted: [...entryIds], pins: [], dismissed: [], updatedAt: now() });

/** Repairs an arrangement so every snapshot entry appears exactly once. */
export function normalize(a: Arrangement, entryIds: readonly string[]): Arrangement {
  const valid = new Set(entryIds);
  const seen = new Set<string>();
  const take = (ids: readonly string[]) => ids.filter((i) => valid.has(i) && !seen.has(i) && seen.add(i));
  const groups = a.groups.map((g) => ({ ...g, entryIds: take(g.entryIds) })).filter((g) => g.entryIds.length || g.named);
  const unsorted = take(a.unsorted);
  return { ...a, groups, unsorted: [...unsorted, ...entryIds.filter((i) => !seen.has(i))], pins: a.pins.filter((i) => valid.has(i)) };
}

export function nextColor(groups: readonly { color: number }[]): number {
  for (let c = 0; c < 8; c++) if (!groups.some((g) => g.color === c)) return c;
  return groups.length % 8;
}

/** Items that automatic grouping may touch: nothing pinned, nothing inside a kept group. */
export const freeEntries = (a: Arrangement): string[] => {
  const pins = new Set(a.pins);
  return [...a.unsorted, ...a.groups.filter((g) => g.status === 'suggested').flatMap((g) => g.entryIds)].filter((i) => !pins.has(i));
};

export function applySuggestions(a: Arrangement, suggestions: readonly GroupSuggestion[]): Arrangement {
  const free = new Set(freeEntries(a));
  // Suggested groups that hold hand-placed links survive with only those links.
  const groups: Group[] = a.groups
    .map((g) => (g.status === 'kept' ? g : { ...g, entryIds: g.entryIds.filter((i) => !free.has(i)) }))
    .filter((g) => g.status === 'kept' || g.entryIds.length);
  for (const s of suggestions) {
    const ids = s.entryIds.filter((i) => free.delete(i));
    if (ids.length < 2) { ids.forEach((i) => free.add(i)); continue; }
    groups.push({ id: newId(), name: s.label.slice(0, 120), named: false, status: 'suggested', color: nextColor(groups), terms: s.terms.slice(0, 12), entryIds: ids });
  }
  const placed = new Set(groups.flatMap((g) => g.entryIds));
  const all = [...a.unsorted, ...a.groups.flatMap((g) => g.entryIds)];
  return touch(a, { groups, unsorted: all.filter((i) => !placed.has(i)) });
}

/** Moves links and pins the correction. `index` is the position inside the target after removal. */
export function moveEntries(a: Arrangement, ids: readonly string[], target: string, index?: number): Arrangement {
  const moving = new Set(ids);
  const known = new Set([...a.unsorted, ...a.groups.flatMap((g) => g.entryIds)]);
  const list = ids.filter((i) => known.has(i));
  if (!list.length || (target !== UNSORTED && !a.groups.some((g) => g.id === target))) return a;
  const place = (current: readonly string[], isTarget: boolean) => {
    const rest = current.filter((i) => !moving.has(i));
    if (isTarget) rest.splice(index ?? rest.length, 0, ...list);
    return rest;
  };
  const groups = a.groups.map((g) => ({ ...g, entryIds: place(g.entryIds, g.id === target) }))
    .filter((g) => g.entryIds.length || g.named || g.id === target);
  return touch(a, { groups, unsorted: place(a.unsorted, target === UNSORTED), pins: [...new Set([...a.pins, ...list])] });
}

export function nudge(a: Arrangement, id: string, by: -1 | 1): Arrangement {
  const swap = (list: readonly string[]): string[] => {
    const i = list.indexOf(id), j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return [...list];
    const out = [...list]; [out[i], out[j]] = [out[j]!, out[i]!]; return out;
  };
  return touch(a, { unsorted: swap(a.unsorted), groups: a.groups.map((g) => ({ ...g, entryIds: swap(g.entryIds) })) });
}

export function newGroupFrom(a: Arrangement, ids: readonly string[], name: string): { next: Arrangement; groupId: string } {
  const group: Group = { id: newId(), name: name.trim().slice(0, 120) || 'New group', named: true, status: 'kept', color: nextColor(a.groups), terms: [], entryIds: [] };
  return { next: moveEntries({ ...a, groups: [...a.groups, group] }, ids, group.id), groupId: group.id };
}

export const renameGroup = (a: Arrangement, id: string, name: string): Arrangement =>
  name.trim() ? touch(a, { groups: a.groups.map((g) => (g.id === id ? { ...g, name: name.trim().slice(0, 120), named: true, status: 'kept' } : g)) }) : a;

export const keepGroup = (a: Arrangement, id: string): Arrangement =>
  touch(a, { groups: a.groups.map((g) => (g.id === id ? { ...g, status: 'kept' } : g)) });

export function dismissGroup(a: Arrangement, id: string): Arrangement {
  const g = a.groups.find((x) => x.id === id);
  if (!g) return a;
  return touch(a, { groups: a.groups.filter((x) => x.id !== id), unsorted: [...a.unsorted, ...g.entryIds], dismissed: [...a.dismissed, g.entryIds] });
}

/** Always a person's choice: nothing in TabMind merges groups on its own. */
export function mergeGroups(a: Arrangement, from: string, into: string): Arrangement {
  const g = a.groups.find((x) => x.id === from);
  if (!g || from === into || !a.groups.some((x) => x.id === into)) return a;
  const moved = moveEntries(a, g.entryIds, into);
  return touch(moved, { groups: moved.groups.filter((x) => x.id !== from).map((x) => (x.id === into ? { ...x, status: 'kept' } : x)) });
}

export const removeEntries = (a: Arrangement, ids: readonly string[]): Arrangement => {
  const gone = new Set(ids), keep = (l: readonly string[]) => l.filter((i) => !gone.has(i));
  return touch(a, { unsorted: keep(a.unsorted), pins: keep(a.pins), groups: a.groups.map((g) => ({ ...g, entryIds: keep(g.entryIds) })).filter((g) => g.entryIds.length || g.named) });
};

export const groupOf = (a: Arrangement, entryId: string): string => a.groups.find((g) => g.entryIds.includes(entryId))?.id ?? UNSORTED;
export const displayOrder = (a: Arrangement): string[] => [...a.groups.flatMap((g) => g.entryIds), ...a.unsorted];
