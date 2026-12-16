import { hostOf } from './url';
import { pathWords, stem, tokens, type Token } from './text';

export interface Doc { id: string; title: string; url: string }
export type Sparse = Map<string, number>;

export const SITE = 'site:';
export const WEIGHTS = { title: 1, path: 0.8, site: 0.2 };

/** Dates say when, not what. Two pages that only share “week” are not one task. Search still matches these words. */
const CALENDAR = new Set('today yesterday tomorrow tonight morning evening day week weekend month year daily weekly monthly monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december'.split(' ').map(stem));

/** Title words without the site's own name, which many unrelated pages on one site repeat. */
export function titleTokens(doc: Pick<Doc, 'title' | 'url'>): Token[] {
  const site = new Set(hostOf(doc.url).split('.').map(stem));
  const joined = hostOf(doc.url).replace(/[^a-z0-9]/g, '');
  const list = tokens(doc.title).filter((t) => !CALENDAR.has(t.stem));
  const rest = list.filter((t) => !site.has(t.stem) && !(t.surface.length > 3 && joined.includes(t.surface.toLowerCase()) && doc.title.trimEnd().endsWith(t.surface)));
  return rest.length ? rest : list;
}

/** Raw weighted term counts. The site is one feature, so a shared site alone is weak evidence. */
export function termsOf(doc: Doc, weights = WEIGHTS): Sparse {
  const out: Sparse = new Map();
  const add = (k: string, w: number) => out.set(k, Math.max(out.get(k) ?? 0, 0) + w);
  for (const t of new Set(titleTokens(doc).map((x) => x.stem))) add(t, weights.title);
  for (const t of new Set(tokens(pathWords(doc.url)).map((x) => x.stem))) if (!out.has(t) && !CALENDAR.has(t)) add(t, weights.path);
  const host = hostOf(doc.url);
  if (host && weights.site) add(SITE + host, weights.site);
  return out;
}

export function tfidf(docs: readonly Doc[], weights = WEIGHTS): Sparse[] {
  const raw = docs.map((d) => termsOf(d, weights));
  const df = new Map<string, number>();
  for (const v of raw) for (const k of v.keys()) df.set(k, (df.get(k) ?? 0) + 1);
  const n = docs.length;
  return raw.map((v) => {
    let norm = 0;
    const out: Sparse = new Map();
    for (const [k, w] of v) {
      const x = w * Math.log(1 + n / df.get(k)!);
      out.set(k, x); norm += x * x;
    }
    norm = Math.sqrt(norm) || 1;
    for (const [k, x] of out) out.set(k, x / norm);
    return out;
  });
}

/** Dense similarity filled from an inverted index, so only pairs that share a term cost anything. */
export function sparseSimilarity(vectors: readonly Sparse[]): Float32Array {
  const n = vectors.length;
  const sim = new Float32Array(n * n);
  const postings = new Map<string, [number, number][]>();
  vectors.forEach((v, i) => { for (const [k, w] of v) { const p = postings.get(k); if (p) p.push([i, w]); else postings.set(k, [[i, w]]); } });
  for (const list of postings.values()) {
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const [i, x] = list[a]!, [j, y] = list[b]!;
      const at = i * n + j;
      sim[at] = sim[at]! + x * y;
    }
  }
  for (let i = 0; i < n; i++) { sim[i * n + i] = 1; for (let j = i + 1; j < n; j++) sim[j * n + i] = sim[i * n + j]!; }
  return sim;
}

export function denseSimilarity(vectors: readonly Float32Array[]): Float32Array {
  const n = vectors.length;
  const sim = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    sim[i * n + i] = 1;
    for (let j = i + 1; j < n; j++) sim[i * n + j] = sim[j * n + i] = Math.max(0, dot(vectors[i]!, vectors[j]!));
  }
  return sim;
}

export function dot(a: Float32Array, b: Float32Array, offset = 0): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[offset + i]!;
  return s;
}
