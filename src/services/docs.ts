import type { TabMindDB } from '../db/database';
import type { LiveTab } from '../domain/model';
import type { SearchDoc } from '../domain/search';
import { skipReason } from '../domain/url';

export type FoundDoc = SearchDoc & { workspaceId: string | null; entryId: string | null; tabId: number | null; archived: boolean; openTabId: number | null };

/** Everything search may look at: current versions of saved links, notes, saved page text and open tabs. */
export async function collectDocs(db: TabMindDB, live: readonly LiveTab[], excluded: readonly string[]): Promise<FoundDoc[]> {
  const spaces = await db.workspaces.toArray();
  const snaps = new Map((await db.snapshots.bulkGet(spaces.map((w) => w.currentSnapshotId))).filter((s) => !!s).map((s) => [s.id, s]));
  const notes = new Map((await db.notes.toArray()).map((n) => [n.entryId, n.text]));
  const now = Date.now();
  const text = new Map((await db.excerpts.toArray()).filter((x) => x.expiresAt === null || x.expiresAt > now).map((x) => [x.url, x.text]));
  const openAt = new Map(live.filter((t) => !t.private).map((t) => [t.url, t.tabId]));
  const out: FoundDoc[] = [];
  const saved = new Set<string>();
  for (const w of spaces) for (const e of snaps.get(w.currentSnapshotId)?.entries ?? []) {
    saved.add(e.url);
    out.push({
      id: `${w.id}/${e.id}`, kind: 'saved', title: e.title, url: e.url, workspace: w.name, note: [notes.get(e.id), w.note].filter(Boolean).join(' '), excerpt: text.get(e.url) ?? '',
      time: e.capturedAt, workspaceId: w.id, entryId: e.id, tabId: null, archived: w.archivedAt !== null, openTabId: openAt.get(e.url) ?? null,
    });
  }
  for (const t of live) {
    if (saved.has(t.url) || skipReason(t, excluded)) continue;
    out.push({ id: `live/${t.tabId}`, kind: 'live', title: t.title, url: t.url, workspace: '', note: '', excerpt: text.get(t.url) ?? '', time: now, workspaceId: null, entryId: null, tabId: t.tabId, archived: false, openTabId: t.tabId });
  }
  return out;
}
