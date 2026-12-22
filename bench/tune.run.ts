import { test } from 'vitest';
import { evalGrouping, evalSearch } from './evaluate';

// Development split only. Run by hand; the chosen values live in src/domain/grouping.ts and search.ts.
const fmt = (r: object) => Object.values(r).map((v) => (typeof v === 'number' ? v.toFixed(3) : JSON.stringify(v))).join('  ');
test('tune on dev', async () => {
  const w = [];
  for (const site of [0, 0.2, 0.4, 0.6]) for (const path of [0.3, 0.5, 0.8]) for (let d = 0.86; d < 0.995; d += 0.02) w.push({ site, path, d, ...(await evalGrouping('dev', 'words', { maxDistance: d, weights: { title: 1, path, site } })) });
  console.log('words: site path cut | ari worst unassigned moves tabs'); w.sort((a, b) => b.ari - a.ari).slice(0, 8).forEach((r) => console.log(fmt(r)));
  const m = [];
  for (const blend of [0.6, 0.7, 0.8, 0.9, 1]) for (const site of [0, 0.2, 0.6]) for (let d = 0.78; d <= 0.93; d += 0.02) m.push({ blend, site, d, ...(await evalGrouping('dev', 'meaning', { maxDistance: d, blend, weights: { title: 1, path: 0.5, site } })) });
  console.log('meaning: blend site cut | ari worst unassigned moves tabs'); m.sort((a, b) => b.ari - a.ari).slice(0, 12).forEach((r) => console.log(fmt(r)));
  for (const method of ['words', 'meaning'] as const) for (const c of [0, 0.03, 0.06, 0.09, 0.12, 0.15, 0.18, 0.21, 0.24, 0.27, 0.3]) console.log('cohesion', method, c, fmt(await evalGrouping('dev', method, { minCohesion: c })));
  for (const f of [0.15, 0.2, 0.25, 0.3, 0.35, 0.4]) console.log('floor', f, fmt(await evalSearch('dev', 'meaning', f)));
  console.log('words search', fmt(await evalSearch('dev', 'words')));
});
