import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { encoderText } from '../src/domain/text';

export interface Page { id: string; split: string; topic: string | null; title: string; url: string }
export interface Data { pages: Page[]; queries: { split: string; text: string; target: string }[]; sessions: { id: string; split: string; tabs: string[] }[] }
const root = new URL('..', import.meta.url);
const read = (name: string) => JSON.parse(readFileSync(new URL(`bench/${name}.json`, root), 'utf8')) as Data;
/** The pages use invented general-purpose sites. Real names stand in for them here, so the shipped list of such sites is what gets tested. */
const STAND_INS: [host: string, name: string, realHost: string, realName: string][] = [['docs.workpad.example', 'Workpad', 'docs.google.com', 'Google Docs'], ['codehost.example', 'Codehost', 'github.com', 'GitHub'], ['video.learnly.example', 'Learnly', 'youtube.com', 'YouTube'], ['wiki.openbook.example', 'Openbook', 'en.wikipedia.org', 'Wikipedia'], ['forum.devs.example', 'Dev Forum', 'stackoverflow.com', 'Stack Overflow']];
const real = (p: Page): Page => { const s = STAND_INS.find(([host]) => new URL(p.url).host === host); return s ? { ...p, title: p.title.replace(s[1], s[3]), url: p.url.replace(s[0], s[2]) } : p; };
const base = read('sessions'), second = read('second'), holdout = read('holdout');
export const data: Data = { ...base, pages: [...base.pages, ...second.pages, ...holdout.pages].map(real), sessions: [...base.sessions, ...second.sessions, ...holdout.sessions] };

export async function embed(texts: string[]): Promise<Float32Array[]> {
  const cacheDir = new URL('.artifacts/', root);
  const file = new URL('vectors.json', cacheDir);
  const cache: Record<string, number[]> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const missing = [...new Set(texts)].filter((t) => !cache[t]);
  if (missing.length) {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.allowRemoteModels = false; env.localModelPath = new URL('public/models/', root).pathname.replaceAll('%20', ' ');
    const pipe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
    for (let i = 0; i < missing.length; i += 8) {
      const part = missing.slice(i, i + 8);
      const out = (await pipe(part, { pooling: 'mean', normalize: true })).data as Float32Array;
      part.forEach((t, k) => { cache[t] = [...out.slice(k * 384, (k + 1) * 384)]; });
    }
    mkdirSync(cacheDir, { recursive: true }); writeFileSync(file, JSON.stringify(cache));
  }
  return texts.map((t) => Float32Array.from(cache[t]!));
}
export const pageText = (p: Page) => encoderText(p.title, p.url);

const c2 = (n: number) => (n * (n - 1)) / 2;
/** Adjusted Rand index. Every unassigned or off-topic page counts as its own cluster. */
export function ari(truth: string[], pred: string[]): number {
  const cell = new Map<string, number>(), a = new Map<string, number>(), b = new Map<string, number>();
  truth.forEach((t, i) => { const p = pred[i]!; cell.set(`${t}|${p}`, (cell.get(`${t}|${p}`) ?? 0) + 1); a.set(t, (a.get(t) ?? 0) + 1); b.set(p, (b.get(p) ?? 0) + 1); });
  const s = (m: Map<string, number>) => [...m.values()].reduce((x, n) => x + c2(n), 0);
  const idx = s(cell), ea = s(a), eb = s(b), exp = (ea * eb) / c2(truth.length), max = (ea + eb) / 2;
  return max === exp ? 1 : (idx - exp) / (max - exp);
}

/** Moves a person needs to reach the labels: each topic keeps its best distinct group, everything else moves. */
export function manualMoves(truth: string[], pred: string[]): number {
  const pairs = new Map<string, number>();
  truth.forEach((t, i) => { const k = `${t}|${pred[i]!}`; pairs.set(k, (pairs.get(k) ?? 0) + 1); });
  const usedT = new Set<string>(), usedP = new Set<string>();
  let right = 0;
  for (const [k, n] of [...pairs].sort((x, y) => y[1] - x[1])) { const [t, p] = k.split('|') as [string, string]; if (usedT.has(t) || usedP.has(p)) continue; usedT.add(t); usedP.add(p); right += n; }
  return truth.length - right;
}
export const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / (x.length || 1);
export const pct = (x: number[], q: number) => { const s = [...x].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]!; };
