import { averageLink, MAX_CLUSTER } from './cluster';
import { denseSimilarity, SITE, sparseSimilarity, termsOf, tfidf, titleTokens, WEIGHTS, type Doc } from './lexical';
import type { GroupSuggestion } from './model';
import { hostOf } from './url';

export interface GroupItem extends Doc { windowSlot: number }
export type GroupMethod = 'words' | 'meaning';

/**
 * Tuned on the development half of the benchmark only (see docs/evaluation.md).
 * `blend` is the share of sentence-vector similarity mixed with word similarity.
 */
export const TUNED = { words: { maxDistance: 0.98, minCohesion: 0.12, minFit: 0.06 }, meaning: { maxDistance: 0.9, blend: 0.7, minCohesion: 0.2, minFit: 0.12 } };
/** How alike one member is to the rest of its group. */
function fit(sim: Float32Array, n: number, c: readonly number[], i: number): number {
  let sum = 0;
  for (const j of c) if (j !== i) sum += sim[i * n + j]!;
  return sum / (c.length - 1);
}
/** Groups this small are easy to form by accident, so they must also be close-knit or they stay in Unsorted. */
const SMALL = 3;
function cohesion(sim: Float32Array, n: number, c: readonly number[]): number {
  let sum = 0, pairs = 0;
  for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++) { sum += sim[c[a]! * n + c[b]!]!; pairs++; }
  return sum / pairs;
}

export interface GroupOptions {
  vectors?: ReadonlyMap<string, Float32Array>;
  dismissed?: readonly (readonly string[])[];
  maxDistance?: number;
  minCohesion?: number;
  minFit?: number;
  blend?: number;
  weights?: typeof WEIGHTS;
}

export function suggestGroups(items: readonly GroupItem[], options: GroupOptions = {}): { groups: GroupSuggestion[]; unsorted: string[]; method: GroupMethod } {
  const useVectors = !!options.vectors && items.every((i) => options.vectors!.has(i.id)) && items.length > 0;
  const method: GroupMethod = useVectors ? 'meaning' : 'words';
  const blend = options.blend ?? TUNED.meaning.blend;
  const cut = options.maxDistance ?? TUNED[method].maxDistance;
  const floor = options.minCohesion ?? TUNED[method].minCohesion;
  const alone = options.minFit ?? TUNED[method].minFit;
  const groups: string[][] = [];
  for (const batch of batches(items)) {
    let sim = sparseSimilarity(tfidf(batch, options.weights));
    if (useVectors) {
      const dense = denseSimilarity(batch.map((i) => options.vectors!.get(i.id)!));
      sim = sim.map((x, i) => (1 - blend) * x + blend * dense[i]!);
    }
    const words = batch.map((i) => new Set(titleTokens(i).map((t) => t.stem)));
    const shares = (c: readonly number[], i: number) => c.some((j) => j !== i && [...words[i]!].some((w) => words[j]!.has(w)));
    for (const all of averageLink(sim, batch.length, cut)) {
      // A link that barely fits and shares no word with the group is a guess. It stays in Unsorted.
      const c = all.length > SMALL ? all.filter((i) => fit(sim, batch.length, all, i) >= alone || shares(all, i)) : all;
      if (c.length > 1 && (c.length > SMALL || cohesion(sim, batch.length, c) >= floor)) groups.push(c.map((i) => batch[i]!.id));
    }
  }
  const kept = groups.filter((g) => !(options.dismissed ?? []).some((d) => overlap(g, d) >= 0.6));
  const byId = new Map(items.map((i) => [i.id, i]));
  const inGroup = new Set(kept.flat());
  const all = tfidfContext(items);
  return {
    method,
    groups: kept.sort((a, b) => b.length - a.length).map((ids) => ({ entryIds: ids, ...label(ids.map((i) => byId.get(i)!), all) })),
    unsorted: items.filter((i) => !inGroup.has(i.id)).map((i) => i.id),
  };
}

/** Jaccard overlap, so a dismissed suggestion stays gone even if one link differs. */
export function overlap(a: readonly string[], b: readonly string[]): number {
  const s = new Set(b);
  const both = a.filter((x) => s.has(x)).length;
  return both / (a.length + b.length - both || 1);
}

function batches(items: readonly GroupItem[]): GroupItem[][] {
  if (items.length <= MAX_CLUSTER) return [[...items]];
  const bySlot = new Map<number, GroupItem[]>();
  for (const i of items) bySlot.set(i.windowSlot, [...(bySlot.get(i.windowSlot) ?? []), i]);
  const out: GroupItem[][] = [];
  for (const w of bySlot.values()) for (let i = 0; i < w.length; i += MAX_CLUSTER) out.push(w.slice(i, i + MAX_CLUSTER));
  return out;
}

interface Context { df: Map<string, number>; n: number }
function tfidfContext(items: readonly Doc[]): Context {
  const df = new Map<string, number>();
  for (const i of items) for (const k of termsOf(i).keys()) df.set(k, (df.get(k) ?? 0) + 1);
  return { df, n: items.length };
}

/** Names a group from words its own titles share and other titles mostly lack. */
export function label(items: readonly Doc[], ctx: Context = tfidfContext(items)): { label: string; terms: string[] } {
  const count = new Map<string, number>();
  const surface = new Map<string, Map<string, number>>();
  const pairs = new Map<string, { n: number; text: string; stems: [string, string] }>();
  for (const it of items) {
    const list = titleTokens(it);
    const seenPair = new Set<string>();
    for (const s of new Set(list.map((t) => t.stem))) count.set(s, (count.get(s) ?? 0) + 1);
    for (const t of list) {
      const m = surface.get(t.stem) ?? new Map<string, number>();
      m.set(t.surface, (m.get(t.surface) ?? 0) + 1);
      surface.set(t.stem, m);
    }
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i]!, b = list[i + 1]!;
      if (b.start - a.end !== 1 || a.stem === b.stem || /^\d+$/.test(a.stem)) continue;
      const k = `${a.stem} ${b.stem}`;
      if (seenPair.has(k)) continue;
      seenPair.add(k);
      const p = pairs.get(k);
      if (p) p.n++; else pairs.set(k, { n: 1, text: `${a.surface} ${b.surface}`, stems: [a.stem, b.stem] });
    }
  }
  const score = (s: string) => (count.get(s) ?? 0) * Math.log(1 + ctx.n / (ctx.df.get(s) ?? 1));
  const shared = [...count.entries()].filter(([s, c]) => c > 1 && !/^\d+$/.test(s)).map(([s]) => s).sort((a, b) => score(b) - score(a) || a.localeCompare(b));
  const best = (s: string) => [...surface.get(s)!.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
  const terms = shared.slice(0, 5).map(best);
  const pair = [...pairs.values()].filter((p) => p.n > 1 && p.stems.some((s) => shared.slice(0, 3).includes(s)))
    .sort((a, b) => b.n * (score(b.stems[0]) + score(b.stems[1])) - a.n * (score(a.stems[0]) + score(a.stems[1])))[0];
  if (pair) return { label: sentence(pair.text), terms };
  if (terms.length > 1) return { label: sentence(`${terms[0]!} and ${terms[1]!}`), terms };
  if (terms.length === 1) return { label: sentence(terms[0]!), terms };
  const hosts = new Set(items.map((i) => hostOf(i.url)));
  return { label: hosts.size === 1 ? [...hosts][0]! : 'Related pages', terms };
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export interface Reason { words: string[]; sameSite: number; total: number }
/** Plain evidence for one link: words and site it shares with the rest of its group. */
export function explain(item: Doc, others: readonly Doc[]): Reason {
  const rest = others.filter((o) => o.id !== item.id);
  const elsewhere = new Set(rest.flatMap((o) => [...termsOf(o).keys()].filter((k) => !k.startsWith(SITE))));
  const seen = new Set<string>();
  const words = titleTokens(item).filter((t) => elsewhere.has(t.stem) && !seen.has(t.stem) && seen.add(t.stem)).map((t) => t.surface);
  return { words: words.slice(0, 8), sameSite: rest.filter((o) => hostOf(o.url) === hostOf(item.url)).length, total: rest.length };
}
