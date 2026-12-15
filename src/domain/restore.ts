import { newId, type LiveTab, type RestoreJournal, type RestoreOp, type SavedEntry } from './model';
import { canonicalUrl, skipReason } from './url';

/** What the preview says about one saved link. */
export type RestoreState = 'missing' | 'open' | 'duplicate' | 'changed' | 'unsupported';
export interface PlanRow {
  entry: SavedEntry;
  state: RestoreState;
  selected: boolean;
  selectable: boolean;
  /** Address now shown by the tab we opened earlier, for `changed` rows. */
  nowAt?: string;
}
export type CopyRule = 'every-copy' | 'one-of-each';

/** Tabs TabMind opened earlier in this browser session, keyed by saved entry. */
export type OpenedTabs = ReadonlyMap<string, number>;

export function openedTabs(journals: readonly RestoreJournal[], browserSession: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const j of [...journals].sort((a, b) => a.startedAt - b.startedAt)) {
    if (j.browserSession !== browserSession) continue; // tab ids are reused across sessions
    for (const op of j.ops) if (op.state === 'created' && op.tabId !== null) out.set(op.entryId, op.tabId);
  }
  return out;
}

/**
 * Compares a snapshot with what is open. Each live tab can satisfy one saved link,
 * so two saved copies need two open tabs before both count as open.
 */
export function planRestore(entries: readonly SavedEntry[], live: readonly LiveTab[], opened: OpenedTabs, rule: CopyRule = 'every-copy'): PlanRow[] {
  const pool = new Map<string, number[]>();
  const byId = new Map<number, LiveTab>();
  for (const t of live) {
    if (t.private) continue;
    byId.set(t.tabId, t);
    const key = canonicalUrl(t.url);
    pool.set(key, [...(pool.get(key) ?? []), t.tabId]);
  }
  const used = new Set<number>();
  const rows: PlanRow[] = [];
  const seen = new Set<string>();
  const ordered = [...entries].sort((a, b) => a.order - b.order);
  const claims = new Map<string, number>();
  // Exact claims first: a tab we opened for an entry belongs to that entry.
  for (const e of ordered) {
    const tabId = opened.get(e.id);
    if (tabId !== undefined && byId.has(tabId) && !used.has(tabId) && canonicalUrl(byId.get(tabId)!.url) === canonicalUrl(e.url)) {
      claims.set(e.id, tabId); used.add(tabId);
    }
  }
  for (const e of ordered) {
    if (claims.has(e.id)) continue;
    const free = pool.get(canonicalUrl(e.url))?.find((t) => !used.has(t));
    if (free !== undefined) { claims.set(e.id, free); used.add(free); }
  }
  for (const entry of ordered) {
    const key = canonicalUrl(entry.url);
    const repeat = seen.has(key);
    seen.add(key);
    if (skipReason({ url: entry.url, private: false }, [])) {
      rows.push({ entry, state: 'unsupported', selected: false, selectable: false }); continue;
    }
    if (claims.has(entry.id)) { rows.push({ entry, state: 'open', selected: false, selectable: false }); continue; }
    const movedId = opened.get(entry.id);
    const moved = movedId !== undefined && !used.has(movedId) ? byId.get(movedId) : undefined;
    if (moved) {
      used.add(moved.tabId);
      rows.push({ entry, state: 'changed', selected: false, selectable: true, nowAt: moved.url }); continue;
    }
    if (repeat) { rows.push({ entry, state: 'duplicate', selected: rule === 'every-copy', selectable: true }); continue; }
    rows.push({ entry, state: 'missing', selected: true, selectable: true });
  }
  return rows;
}

export const makeOps = (entries: readonly SavedEntry[], keepWindows: boolean): RestoreOp[] =>
  entries.map((e) => ({
    id: newId(), entryId: e.id, url: e.url, title: e.title, pinned: e.pinned,
    windowSlot: keepWindows ? e.windowSlot : 0, state: 'pending', tabId: null, error: null, matchesBefore: 0,
  }));

export const countMatches = (live: readonly LiveTab[], url: string): number => {
  const key = canonicalUrl(url);
  return live.filter((t) => !t.private && canonicalUrl(t.url) === key).length;
};

/**
 * After a crash an operation can be stuck in `creating`. If one more matching tab exists
 * than before the call, the browser did open it; otherwise it is safe to try again.
 */
export function reconcileOps(ops: readonly RestoreOp[], live: readonly LiveTab[]): RestoreOp[] {
  const owned = new Set(ops.filter((o) => o.state === 'created').map((o) => o.tabId));
  return ops.map((op) => {
    if (op.state !== 'creating') return op;
    const key = canonicalUrl(op.url);
    const matches = live.filter((t) => !t.private && canonicalUrl(t.url) === key);
    const candidate = matches.filter((t) => !owned.has(t.tabId)).sort((a, b) => b.tabId - a.tabId)[0];
    if (matches.length > op.matchesBefore && candidate) {
      owned.add(candidate.tabId);
      return { ...op, state: 'created' as const, tabId: candidate.tabId };
    }
    return { ...op, state: 'pending' as const };
  });
}

export const unresolved = (j: RestoreJournal): RestoreOp[] => j.ops.filter((o) => o.state !== 'created');
