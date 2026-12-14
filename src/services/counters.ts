import type { TabMindDB } from '../db/database';
import { dayKey } from '../domain/dates';

/** Local totals only. No names, addresses, dates of use or identifiers are kept or exported. */
export const COUNTERS = {
  saves: 'Workspaces saved',
  restores: 'Workspaces reopened',
  linksOpened: 'Links reopened',
  resumeDays: 'Different days with a reopened workspace',
  suggestionsShown: 'Group suggestions shown',
  suggestionsKept: 'Suggestions kept',
  suggestionsDismissed: 'Suggestions dismissed',
  linksCorrected: 'Links moved by hand',
} as const;
export type CounterName = keyof typeof COUNTERS;
const LAST_DAY = 'internal:lastResumeDay';

export async function bump(db: TabMindDB, name: CounterName, by = 1): Promise<void> {
  if (by <= 0) return;
  await db.transaction('rw', db.counters, async () => {
    await db.counters.put({ name, value: ((await db.counters.get(name))?.value ?? 0) + by });
  });
}

/** Activation is a save followed by a reopen. Repeat use is a reopen on a second day. */
export async function recordResume(db: TabMindDB, links: number, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.counters, async () => {
    const add = async (name: CounterName, by: number) => db.counters.put({ name, value: ((await db.counters.get(name))?.value ?? 0) + by });
    await add('restores', 1);
    await add('linksOpened', links);
    const day = Number(dayKey(now).replaceAll('-', ''));
    if ((await db.counters.get(LAST_DAY))?.value !== day) { await add('resumeDays', 1); await db.counters.put({ name: LAST_DAY, value: day }); }
  });
}

export async function readCounters(db: TabMindDB): Promise<Record<CounterName, number>> {
  const rows = new Map((await db.counters.toArray()).map((c) => [c.name, c.value]));
  return Object.fromEntries(Object.keys(COUNTERS).map((k) => [k, rows.get(k) ?? 0])) as Record<CounterName, number>;
}

export async function exportCounters(db: TabMindDB): Promise<string> {
  const c = await readCounters(db);
  return JSON.stringify({ format: 'tabmind-counts', version: 1, activated: c.saves > 0 && c.restores > 0, repeatUse: c.resumeDays >= 2, counts: c }, null, 2);
}
export const resetCounters = (db: TabMindDB): Promise<void> => db.counters.clear();
