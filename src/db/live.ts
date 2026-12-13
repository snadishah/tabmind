import { Dexie } from 'dexie';
import type { TabMindDB } from './database';

export type TableName = 'workspaces' | 'snapshots' | 'arrangements' | 'notes' | 'excerpts' | 'vectors' | 'journals' | 'counters' | 'damaged';

/**
 * Runs a query now and again after any page changes one of the named tables.
 * Dexie's own liveQuery stops tracking reads after an ordinary await, which hid some changes from open pages.
 */
export function watchQuery<T>(db: TabMindDB, tables: readonly TableName[], query: () => Promise<T>, onValue: (v: T) => void): () => void {
  const prefixes = tables.map((t) => `idb://${db.name}/${t}/`);
  let stopped = false, running = false, again = false;
  const run = async () => {
    if (running) { again = true; return; }
    running = true;
    try { do { again = false; const v = await query(); if (!stopped && !again) onValue(v); } while (again && !stopped); }
    catch { /* keep the last good value; the next change tries again */ }
    finally { running = false; }
  };
  const changed = (parts: object) => { if (Object.keys(parts).some((k) => prefixes.some((p) => k.startsWith(p)) || k === 'all')) void run(); };
  Dexie.on.storagemutated.subscribe(changed);
  void run();
  return () => { stopped = true; Dexie.on.storagemutated.unsubscribe(changed); };
}
