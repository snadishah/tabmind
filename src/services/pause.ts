import type { TabMindDB } from '../db/database';
import type { SavedEntry, Snapshot } from '../domain/model';
import { KEEP_TEXT, keepReason, verifyClose, type KeepReason } from '../domain/pause';
import type { BrowserAdapter } from '../platform/adapter';
import { verifySaved } from './save';

export type CloseResult =
  | { ok: true; closed: number[] }
  | { ok: false; closed: number[]; message: string };

/**
 * Closes only tabs that are ticked, saved, unchanged and idle. The saved record is read back first
 * and every tab is checked again right before its own close. Doubt stops the step.
 */
export async function closeSaved(db: TabMindDB, browser: BrowserAdapter, snapshot: Snapshot, saved: ReadonlyMap<number, SavedEntry>, chosen: readonly number[], excluded: readonly string[]): Promise<CloseResult> {
  const closed: number[] = [];
  const stop = (reason: KeepReason): CloseResult => ({
    ok: false, closed,
    message: `${closed.length ? `Stopped after closing ${closed.length}` : 'Nothing was closed'}. A tab changed since you reviewed it (${KEEP_TEXT[reason].toLowerCase()}). Check the list again.`,
  });
  try { await verifySaved(db, snapshot); } catch { return { ok: false, closed, message: 'Nothing was closed. The saved copy could not be confirmed.' }; }
  const ids = [...new Set(chosen)];
  const check = verifyClose(ids, saved, await browser.inventory(), excluded);
  if (!check.ok) return stop(check.reason);
  for (const id of ids) {
    const inv = await browser.inventory();
    const reason = keepReason(inv.tabs.find((t) => t.tabId === id), saved.get(id), inv, excluded);
    if (reason) return stop(reason);
    try { await browser.closeTab(id); closed.push(id); } catch { return stop('gone'); }
  }
  return { ok: true, closed };
}
