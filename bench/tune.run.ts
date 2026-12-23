import { test } from 'vitest';
import { evalSearch } from './evaluate';
import { evalPool } from './pool';

// Run by hand with `pnpm bench:tune`. Never reads holdout.json. The chosen values live in src/domain/grouping.ts and search.ts.
// Columns: development half, first test half, second set, sessions with only one or two topics.
type Row = { name: string; score: number; text: string };
const top = (rows: Row[]) => rows.sort((a, b) => b.score - a.score).slice(0, 8).forEach((r) => console.log(r.text, r.name));
async function sweep(method: 'words' | 'meaning', grid: { cuts: number[]; blends: number[]; fits: number[]; floors: number[]; guesses: number[] }) {
  const rows: Row[] = [];
  for (const maxDistance of grid.cuts) for (const blend of grid.blends) for (const minFit of grid.fits) for (const minCohesion of grid.floors) for (const guess of grid.guesses) {
    const r = await evalPool(method, { maxDistance, blend, minFit, minCohesion, minGuess: guess });
    rows.push({ name: `cut ${maxDistance} blend ${blend} fit ${minFit} cohesion ${minCohesion} guess ${guess}`, score: r.reduce((a, x) => a + x.ari, 0), text: r.map((x) => `${x.ari.toFixed(3)} (${(x.unassigned * 100).toFixed(0)}%)`).join('  ') });
  }
  console.log(method); top(rows);
}
test('meaning', () => sweep('meaning', { cuts: [0.92, 0.94], blends: [0.5, 0.6], fits: [0.05, 0.07, 0.09], floors: [0, 0.08, 0.12], guesses: [0, 0.2] }));
test('words', () => sweep('words', { cuts: [0.94, 0.96, 0.98], blends: [0], fits: [0, 0.02], floors: [0, 0.06], guesses: [0, 0.12] }));
test('search', async () => { for (const split of ['dev', 'test']) for (const floor of [0.2, 0.25]) { const r = await evalSearch(split, 'meaning', floor); console.log('search', split, floor, r.recall5.toFixed(2), r.recall1.toFixed(2)); } });
