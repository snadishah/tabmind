import { expect, test } from 'vitest';
import { TabMindDB } from '../../src/db/database';
import { watchQuery } from '../../src/db/live';
import { nudge } from '../../src/domain/arrangement';
import { SimulatedBrowser } from '../../src/platform/simulated';
import { saveTabs } from '../../src/services/save';
import { loadWorkspace, setArrangement } from '../../src/services/workspaces';

test('a rearranged workspace reaches every open page', async () => {
  const db = new TabMindDB(`live-${Math.random()}`); const s = await saveTabs(db, new SimulatedBrowser([['a', 'b', 'c'].map((x) => ({ url: `https://${x}.example/`, title: x }))]), { scope: { kind: 'all-windows' }, excludedSites: [] });
  const seen: string[][] = []; const stop = watchQuery(db, ['workspaces', 'snapshots', 'arrangements'], () => loadWorkspace(db, s.workspace.id), (f) => { if (f) seen.push([...f.arrangement.unsorted]); });
  await expect.poll(() => seen.length).toBeGreaterThan(0); const [one, two, three] = seen.at(-1)!; const f = (await loadWorkspace(db, s.workspace.id))!;
  await setArrangement(db, nudge(f.arrangement, one!, 1)); await expect.poll(() => seen.at(-1)).toEqual([two, one, three]); const n = seen.length; stop(); await setArrangement(db, f.arrangement); await new Promise((r) => setTimeout(r, 50)); expect(seen.length, 'stops when told').toBe(n);
});
