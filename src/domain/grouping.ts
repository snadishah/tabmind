import { averageLink, MAX_CLUSTER } from './cluster';
import { denseSimilarity, SITE, sparseSimilarity, termsOf, tfidf, titleTokens, WEIGHTS, type Doc } from './lexical';
import type { GroupSuggestion } from './model';
import { hostOf } from './url';

export interface GroupItem extends Doc { windowSlot: number }
export type GroupMethod = 'words' | 'meaning';

/**
 * Tuned on random sessions built from bench/sessions.json and bench/second.json, never on bench/holdout.json (see docs/evaluation.md).
 * `blend` is the share of sentence-vector similarity mixed with word similarity.
 */
export const TUNED = { words: { maxDistance: 0.98, minCohesion: 0.06, minGuess: 0.12, minFit: 0 }, meaning: { maxDistance: 0.94, blend: 0.5, minCohesion: 0.08, minGuess: 0.2, minFit: 0.05 } };

const MAX_BACKGROUND = 0.5;
/**
 * How alike this set's links are when they have nothing to do with each other: the lower-quartile pair.
 * Taking it away stops a word that is in every title from tying all of them together.
 */
function withoutBackground(sim: Float32Array, n: number): Float32Array {
  if (n < 4) return sim;
  const pairs = new Float32Array((n * (n - 1)) / 2);
  let at = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs[at++] = sim[i * n + j]!;
  const level = Math.min(MAX_BACKGROUND, pairs.sort()[Math.floor(pairs.length / 4)]!);
  return level > 0 ? sim.map((x) => (x - level) / (1 - level)) : sim;
}

/** Moves each link to the group it fits best on average. A link that fits none stays in Unsorted. */
function settle(sim: Float32Array, n: number, groups: number[][], minFit: number): number[][] {
  for (let round = 0; round < 3; round++) {
    const next = groups.map((): number[] => []);
    for (let i = 0; i < n; i++) {
      let best = -1, bestFit = minFit;
      groups.forEach((g, k) => {
        let sum = 0, others = 0;
        for (const j of g) if (j !== i) { sum += sim[i * n + j]!; others++; }
        if (others && sum / others > bestFit) { bestFit = sum / others; best = k; }
      });
      if (best >= 0) next[best]!.push(i);
    }
    groups = next.filter((g) => g.length > 1);
  }
  return groups;
}
/** Groups this small are easy to form by accident, so they must also be close-knit, more so when no two titles share a word. Otherwise they stay in Unsorted. */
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
  minGuess?: number;
  blend?: number;
  weights?: typeof WEIGHTS;
}

export function suggestGroups(items: readonly GroupItem[], options: GroupOptions = {}): { groups: GroupSuggestion[]; unsorted: string[]; method: GroupMethod } {
  const useVectors = !!options.vectors && items.every((i) => options.vectors!.has(i.id)) && items.length > 0;
  const method: GroupMethod = useVectors ? 'meaning' : 'words';
  const blend = options.blend ?? TUNED.meaning.blend;
  const cut = options.maxDistance ?? TUNED[method].maxDistance;
  const floor = options.minCohesion ?? TUNED[method].minCohesion;
  const guess = options.minGuess ?? TUNED[method].minGuess;
  const alone = options.minFit ?? TUNED[method].minFit;
  const groups: string[][] = [];
  for (const batch of batches(items)) {
    let sim = sparseSimilarity(tfidf(batch, options.weights));
    if (useVectors) {
      const dense = denseSimilarity(batch.map((i) => options.vectors!.get(i.id)!));
      sim = sim.map((x, i) => (1 - blend) * x + blend * dense[i]!);
    }
    sim = withoutBackground(sim, batch.length);
    const words = batch.map((i) => new Set(titleTokens(i).map((t) => t.stem)));
    const linked = (c: readonly number[]) => c.some((i) => c.some((j) => j !== i && [...words[i]!].some((w) => words[j]!.has(w))));
    const found = averageLink(sim, batch.length, cut).filter((c) => c.length > 1);
    for (const c of settle(sim, batch.length, found, alone)) {
      if (c.length > SMALL || cohesion(sim, batch.length, c) >= (linked(c) ? floor : guess)) groups.push(c.map((i) => batch[i]!.id));
    }
  }
  const byId = new Map(items.map((i) => [i.id, i]));
  const all = tfidfContext(items);
  const named = groups.map((ids) => ({ entryIds: ids, ...label(ids.map((i) => byId.get(i)!), all) }));
  const kept = (items.length > MAX_CLUSTER ? joinSameName(named) : named).filter((g) => !(options.dismissed ?? []).some((d) => overlap(g.entryIds, d) >= 0.6));
  const inGroup = new Set(kept.flatMap((g) => g.entryIds));
  return { method, groups: kept.sort((a, b) => b.entryIds.length - a.entryIds.length), unsorted: items.filter((i) => !inGroup.has(i.id)).map((i) => i.id) };
}

/** Very large sets are grouped window by window, so one task can come back several times under one name. */
function joinSameName(groups: GroupSuggestion[]): GroupSuggestion[] {
  const out = new Map<string, GroupSuggestion>();
  for (const g of groups) {
    const same = g.terms.length ? out.get(g.label) : undefined;
    if (same) same.entryIds = [...same.entryIds, ...g.entryIds];
    else out.set(g.terms.length ? g.label : `${g.label} ${out.size}`, { ...g });
  }
  return [...out.values()];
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
