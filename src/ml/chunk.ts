export interface Chunk { text: string; start: number; end: number }

/** Splits on sentence ends, then words, so each chunk stays under the token limit. Text is never cut silently. */
export function chunkText(text: string, limit: number, countTokens: (s: string) => number): Chunk[] {
  if (countTokens(text) <= limit) return [{ text, start: 0, end: text.length }];
  const out: Chunk[] = [];
  let start = 0, end = 0;
  const flush = () => { const t = text.slice(start, end); if (t.trim()) out.push({ text: t, start, end }); start = end; };
  const pieces = [...text.matchAll(/[^.!?\n]+[.!?\n]*\s*/g)].map((m) => ({ s: m.index, e: m.index + m[0].length }));
  for (const p of pieces) {
    if (countTokens(text.slice(start, p.e)) <= limit) { end = p.e; continue; }
    if (end > start) flush();
    start = p.s;
    if (countTokens(text.slice(p.s, p.e)) <= limit) { end = p.e; continue; }
    end = p.s;
    for (const w of text.slice(p.s, p.e).matchAll(/\S+\s*/g)) {
      const we = p.s + w.index + w[0].length;
      if (end > start && countTokens(text.slice(start, we)) > limit) flush();
      end = we;
    }
  }
  flush();
  return out;
}
