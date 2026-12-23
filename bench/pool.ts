import { suggestGroups, type GroupOptions } from '../src/domain/grouping';
import { ari, data, embed, mean, pageText, type Page } from './lib';

/** Many random sessions from the pages in sessions.json, so settings can't lean on 16 particular ones. Holdout pages are never read here. */
let seed = 77;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const shuffle = <T,>(list: T[]): T[] => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; };
function make(split: string, count: number, few = false): Page[][] {
  const pages = data.pages.filter((p) => p.split === split);
  const topics = [...new Set(pages.flatMap((p) => p.topic ?? []))];
  return Array.from({ length: count }, (_, s) => {
    const work = shuffle(topics).slice(0, few ? 1 + (s % 2) : 3 + (s % 3)).flatMap((t) => shuffle(pages.filter((p) => p.topic === t)).slice(0, 4 + Math.floor(rand() * 5)));
    return shuffle([...work, ...shuffle(pages.filter((p) => !p.topic)).slice(0, 2 + (s % 3))]);
  });
}
export const known = data.pages.filter((p) => p.split !== 'holdout');
export const pools = [make('dev', 60), make('test', 60), make('second', 60), [...make('dev', 20, true), ...make('test', 20, true), ...make('second', 20, true)]];

export async function evalPool(method: 'words' | 'meaning', o: GroupOptions = {}) {
  const vectors = method === 'meaning' ? new Map((await embed(known.map(pageText))).map((v, i) => [known[i]!.id, v])) : undefined;
  return pools.map((sessions) => {
    const loose: number[] = [];
    const scores = sessions.map((s) => {
      const r = suggestGroups(s.map((p) => ({ id: p.id, title: p.title, url: p.url, windowSlot: 0 })), { ...o, ...(vectors ? { vectors } : {}) });
      const at = new Map(r.groups.flatMap((g, n) => g.entryIds.map((id) => [id, `g${n}`] as const)));
      loose.push(r.unsorted.length / s.length);
      return ari(s.map((p) => p.topic ?? `solo-${p.id}`), s.map((p) => at.get(p.id) ?? `solo-${p.id}`));
    });
    return { ari: mean(scores), unassigned: mean(loose) };
  });
}
