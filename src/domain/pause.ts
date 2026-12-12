import type { Inventory, LiveTab, SavedEntry } from './model';
import { matchesSite, hostOf } from './url';

export type KeepReason = 'pinned' | 'audible' | 'active' | 'changed' | 'excluded' | 'not-saved' | 'gone' | 'last-tab' | 'private';
export interface CloseRow { tab: LiveTab; entryId: string | null; blocked: KeepReason | null }

export const KEEP_TEXT: Record<KeepReason, string> = {
  pinned: 'Pinned, stays open', audible: 'Playing sound, stays open', active: 'In front, stays open',
  changed: 'Changed since saving, stays open', excluded: 'Site you excluded, stays open',
  'not-saved': 'Not in this save, stays open', gone: 'Already closed', 'last-tab': 'Last tab, stays open', private: 'Private, stays open',
};

/** `saved` maps the live tab id seen while saving to its saved link. Valid only right after that save. */
export function reviewClose(inv: Inventory, saved: ReadonlyMap<number, SavedEntry>, excluded: readonly string[]): CloseRow[] {
  return inv.tabs.filter((t) => saved.has(t.tabId)).map((tab) => {
    const entry = saved.get(tab.tabId)!;
    return { tab, entryId: entry.id, blocked: keepReason(tab, entry, inv, excluded) };
  });
}

export function keepReason(tab: LiveTab | undefined, entry: SavedEntry | undefined, inv: Inventory, excluded: readonly string[]): KeepReason | null {
  if (!tab) return 'gone';
  if (tab.private) return 'private';
  if (!entry) return 'not-saved';
  if (tab.url !== entry.url) return 'changed'; // exact comparison: any navigation keeps the tab
  if (tab.pinned) return 'pinned';
  if (tab.audible) return 'audible';
  if (tab.active) return 'active';
  if (matchesSite(hostOf(tab.url), excluded)) return 'excluded';
  const normal = new Set(inv.windows.filter((w) => w.normal && !w.private).map((w) => w.windowId));
  if (inv.tabs.filter((t) => normal.has(t.windowId)).length <= 1) return 'last-tab';
  return null;
}

/** All-or-nothing check made immediately before closing. Any surprise cancels the whole step. */
export function verifyClose(chosen: readonly number[], saved: ReadonlyMap<number, SavedEntry>, inv: Inventory, excluded: readonly string[]):
  { ok: true } | { ok: false; reason: KeepReason; tabId: number } {
  const byId = new Map(inv.tabs.map((t) => [t.tabId, t]));
  for (const id of chosen) {
    const reason = keepReason(byId.get(id), saved.get(id), inv, excluded);
    if (reason) return { ok: false, reason, tabId: id };
  }
  const normal = new Set(inv.windows.filter((w) => w.normal && !w.private).map((w) => w.windowId));
  const remaining = inv.tabs.filter((t) => normal.has(t.windowId) && !chosen.includes(t.tabId)).length;
  const first = chosen[0];
  return remaining < 1 && first !== undefined ? { ok: false, reason: 'last-tab', tabId: first } : { ok: true };
}
