import { dot } from './lexical';
import { pathWords, tokens, words, type Token } from './text';
import { hostOf } from './url';

export interface SearchDoc {
  id: string;
  kind: 'saved' | 'live';
  title: string;
  url: string;
  workspace: string;
  note: string;
  excerpt: string;
  time: number;
}
export type Field = 'title' | 'site' | 'address' | 'note' | 'workspace' | 'saved text';
export interface Evidence { field: Field; words: string[] }
export interface Hit {
  doc: SearchDoc;
  score: number;
  /** Real matching words. Empty only when the match comes from meaning alone. */
  evidence: Evidence[];
  /** Closest indexed text for a meaning match. */
  meaning: string | null;
}

const FIELD_WEIGHT: Record<Field, number> = { title: 3, note: 2.5, site: 1.5, address: 1, workspace: 1, 'saved text': 0.8 };

interface Indexed { doc: SearchDoc; fields: { field: Field; tf: Map<string, number>; surface: Map<string, string>; len: number }[] }
export interface SearchIndex { items: Indexed[]; df: Map<string, number>; avg: Record<string, number> }

export function buildIndex(docs: readonly SearchDoc[]): SearchIndex {
  const df = new Map<string, number>();
  const total: Record<string, number> = {};
  const items = docs.map((doc) => {
    const source: [Field, string][] = [
      ['title', doc.title], ['site', hostOf(doc.url).replaceAll('.', ' ')], ['address', pathWords(doc.url)],
      ['note', doc.note], ['workspace', doc.workspace], ['saved text', doc.excerpt],
    ];
    const seen = new Set<string>();
    const fields = source.filter(([, t]) => t).map(([field, text]) => {
      const list = tokens(text);
      const tf = new Map<string, number>(), surface = new Map<string, string>();
      for (const t of list) { tf.set(t.stem, (tf.get(t.stem) ?? 0) + 1); if (!surface.has(t.stem)) surface.set(t.stem, t.surface); seen.add(t.stem); }
      total[field] = (total[field] ?? 0) + list.length;
      return { field, tf, surface, len: list.length };
    });
    for (const s of seen) df.set(s, (df.get(s) ?? 0) + 1);
    return { doc, fields };
  });
  const avg = Object.fromEntries(Object.entries(total).map(([k, v]) => [k, v / (docs.length || 1) || 1]));
  return { items, df, avg };
}

/** Content words of the question. Falls back to every word when the query is only small words. */
export function queryTerms(query: string): Token[] {
  const content = tokens(query);
  const list = content.length ? content : words(query);
  const seen = new Set<string>();
  return list.filter((t) => !seen.has(t.stem) && seen.add(t.stem));
}

export function searchWords(index: SearchIndex, query: string): Hit[] {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const n = index.items.length;
  const last = terms[terms.length - 1]!;
  // The last word may still be being typed, so it also matches as a prefix.
  const expansions = terms.map((t) => {
    const open = t === last && query.endsWith(t.surface) && t.surface.length >= 2;
    const alts = [{ s: t.stem, w: 1 }];
    if (open) { const p = t.surface.toLowerCase(); for (const s of index.df.keys()) if (s !== t.stem && s.startsWith(p)) alts.push({ s, w: 0.7 }); }
    return alts;
  });
  const hits: Hit[] = [];
  for (const it of index.items) {
    let score = 0, covered = 0;
    const evidence = new Map<Field, Set<string>>();
    for (const alts of expansions) {
      let best = 0;
      for (const { s, w } of alts) {
        const idf = Math.log(1 + (n - (index.df.get(s) ?? 0) + 0.5) / ((index.df.get(s) ?? 0) + 0.5));
        let sum = 0;
        for (const f of it.fields) {
          const tf = f.tf.get(s);
          if (!tf) continue;
          sum += FIELD_WEIGHT[f.field] * idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * f.len) / (index.avg[f.field] ?? 1))));
          if (!evidence.has(f.field)) evidence.set(f.field, new Set());
          evidence.get(f.field)!.add(f.surface.get(s)!);
        }
        best = Math.max(best, sum * w);
      }
      if (best > 0) covered++;
      score += best;
    }
    if (covered) hits.push({ doc: it.doc, score: score * (0.5 + 0.5 * (covered / terms.length)), meaning: null, evidence: [...evidence].map(([field, w]) => ({ field, words: [...w] })) });
  }
  return hits.sort(ranked);
}

const ranked = (a: Hit, b: Hit): number => b.score - a.score || b.doc.time - a.doc.time || a.doc.id.localeCompare(b.doc.id);

/**
 * A workspace whose name matches is one answer, not one per link inside it.
 * Links stay only when something of their own matched.
 */
export function splitByOwnMatch<D extends SearchDoc>(hits: readonly Hit[], workspaceOf: (doc: D) => string | null): { links: Hit[]; workspaces: string[] } {
  const spaces = new Set<string>();
  const links = hits.filter((h) => {
    if (h.evidence.some((e) => e.field === 'workspace')) { const id = workspaceOf(h.doc as D); if (id) spaces.add(id); }
    return h.meaning !== null || !h.evidence.length || h.evidence.some((e) => e.field !== 'workspace');
  });
  return { links, workspaces: [...spaces] };
}

export interface DocVectors { data: Float32Array; dim: number; texts: readonly string[] }
/** Below this similarity a page is treated as unrelated. Tuned on the development half of the benchmark. */
export const MEANING_FLOOR = 0.2;

/** Reciprocal-rank fusion of word matches and a flat cosine scan. */
export function searchHybrid(index: SearchIndex, query: string, queryVector: Float32Array, vectorsOf: (doc: SearchDoc) => DocVectors[], floor = MEANING_FLOOR): Hit[] {
  const byWords = searchWords(index, query);
  const near: { doc: SearchDoc; sim: number; text: string }[] = [];
  for (const { doc } of index.items) {
    let sim = -1, text = '';
    for (const v of vectorsOf(doc)) for (let c = 0; c * v.dim < v.data.length; c++) {
      const s = dot(queryVector, v.data, c * v.dim);
      if (s > sim) { sim = s; text = v.texts[c] ?? ''; }
    }
    if (sim >= floor) near.push({ doc, sim, text });
  }
  near.sort((a, b) => b.sim - a.sim);
  const out = new Map<string, Hit>();
  byWords.forEach((h, i) => out.set(h.doc.id, { ...h, score: 1 / (60 + i) }));
  near.forEach(({ doc, text }, i) => {
    const h = out.get(doc.id);
    if (h) { h.score += 1 / (60 + i); h.meaning = text; }
    else out.set(doc.id, { doc, score: 1 / (60 + i), evidence: [], meaning: text });
  });
  return [...out.values()].sort(ranked);
}

/** Splits text into plain and matching runs for highlighting. Never produces markup. */
export function highlight(text: string, query: string): { text: string; hit: boolean }[] {
  const terms = queryTerms(query);
  if (!terms.length || !text) return [{ text, hit: false }];
  const stems = new Set(terms.map((t) => t.stem));
  const last = terms[terms.length - 1]!.surface.toLowerCase();
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const w of words(text)) {
    if (!stems.has(w.stem) && !(last.length > 1 && query.endsWith(terms[terms.length - 1]!.surface) && w.surface.toLowerCase().startsWith(last))) continue;
    if (w.start > at) out.push({ text: text.slice(at, w.start), hit: false });
    out.push({ text: text.slice(w.start, w.end), hit: true });
    at = w.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}

/** A short window of saved text around the first match. */
export function snippet(text: string, query: string, size = 160): string {
  const stems = new Set(queryTerms(query).map((t) => t.stem));
  const first = words(text).find((w) => stems.has(w.stem));
  const start = Math.max(0, (first?.start ?? 0) - 50);
  const cut = text.slice(start, start + size).trim();
  return `${start > 0 ? '…' : ''}${cut}${start + size < text.length ? '…' : ''}`;
}
