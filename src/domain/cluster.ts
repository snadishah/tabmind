/** Largest set clustered at once. Bigger sets are split by window first. */
export const MAX_CLUSTER = 600;

/**
 * Average-link clustering with the nearest-neighbour chain algorithm: O(n²) time and memory.
 * `sim` is an n×n cosine similarity matrix. Merges stop above `maxDistance`.
 */
export function averageLink(sim: Float32Array, n: number, maxDistance: number): number[][] {
  if (n === 0) return [];
  if (n > MAX_CLUSTER) throw new Error(`Refusing to cluster ${n} items at once`);
  const d = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) d[i] = 1 - sim[i]!;
  const size = new Int32Array(n).fill(1);
  const alive = new Uint8Array(n).fill(1);
  const merges: { a: number; b: number; h: number }[] = [];
  const chain: number[] = [];
  let left = n;
  while (left > 1) {
    if (!chain.length) chain.push(alive.indexOf(1));
    const top = chain[chain.length - 1]!;
    const prev = chain.length > 1 ? chain[chain.length - 2]! : -1;
    let best = prev, bestD = prev >= 0 ? d[top * n + prev]! : Infinity;
    for (let j = 0; j < n; j++) if (alive[j] && j !== top && d[top * n + j]! < bestD) { bestD = d[top * n + j]!; best = j; }
    if (best === prev) {
      chain.length -= 2;
      const a = Math.min(top, prev), b = Math.max(top, prev);
      merges.push({ a, b, h: bestD });
      const sa = size[a]!, sb = size[b]!;
      for (let j = 0; j < n; j++) if (alive[j] && j !== a && j !== b) {
        d[a * n + j] = d[j * n + a] = (sa * d[a * n + j]! + sb * d[b * n + j]!) / (sa + sb);
      }
      size[a] = sa + sb; alive[b] = 0; left--;
    } else chain.push(best);
  }
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]!]!; x = parent[x]!; } return x; };
  for (const m of merges) if (m.h <= maxDistance) { const a = find(m.a), b = find(m.b); parent[Math.max(a, b)] = Math.min(a, b); }
  const out = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const r = find(i); const g = out.get(r); if (g) g.push(i); else out.set(r, [i]); }
  return [...out.values()];
}
