import { test } from 'vitest';
import { evalGrouping } from './evaluate';

// Development split only. Chooses TUNED.*.minFit in src/domain/grouping.ts.
test('fit on dev', async () => {
  for (const method of ['words', 'meaning'] as const) for (const minFit of [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18, 0.2, 0.24]) {
    const r = await evalGrouping('dev', method, { minFit });
    console.log('fit', method, minFit, Object.values(r).map((v) => v.toFixed(3)).join('  '));
  }
});
