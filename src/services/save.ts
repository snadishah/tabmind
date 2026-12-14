import type { TabMindDB } from '../db/database';
import { emptyArrangement, normalize } from '../domain/arrangement';
import { label } from '../domain/grouping';
import {
  ArrangementSchema, newId, SnapshotSchema, WorkspaceSchema,
  type Arrangement, type LiveTab, type SavedEntry, type Snapshot, type Workspace,
} from '../domain/model';
import { captureTabs, countReasons, fingerprint, makeSnapshot, type Capture } from '../domain/snapshot';
import { redactUrl } from '../domain/url';
import type { BrowserAdapter } from '../platform/adapter';
import { bump } from './counters';

export type SaveScope = { kind: 'window'; windowId: number } | { kind: 'all-windows' } | { kind: 'selection'; tabIds: number[] };

export interface SaveRequest {
  scope: SaveScope;
  name?: string;
  /** Save as a new version of this workspace. */
  into?: string;
  excludedSites: readonly string[];
  /** Groups made while reviewing open tabs. Keys are live tab ids from the same page session. */
  draft?: { arrangement: Arrangement; entryIdByTab: ReadonlyMap<number, string> };
}

export interface SaveResult {
  workspace: Workspace;
  snapshot: Snapshot;
  /** Saved link for each tab id seen while saving. Never persisted. */
  savedTabs: Map<number, SavedEntry>;
  skipped: Capture['skipped'];
}

export class NothingToSave extends Error {
  constructor(readonly skipped: Capture['skipped']) { super('There are no web pages here to save. Browser pages, private tabs and excluded sites are left out.'); }
}

const inScope = (scope: SaveScope) => (t: LiveTab): boolean =>
  scope.kind === 'all-windows' || (scope.kind === 'window' ? t.windowId === scope.windowId : scope.tabIds.includes(t.tabId));

export const publicFingerprint = (entries: readonly Pick<SavedEntry, 'url'>[]): string => fingerprint(entries.map((e) => ({ url: redactUrl(e.url).url })));

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
/** A plain name from the biggest groups, or from words the titles share. The date is added only when that name is taken. */
export function suggestName(entries: readonly SavedEntry[], groups: readonly { name: string; entryIds: readonly string[] }[], taken: ReadonlySet<string>, now: number): string {
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(now);
  const big = [...groups].filter((g) => g.entryIds.length > 1).sort((a, b) => b.entryIds.length - a.entryIds.length).slice(0, 2).map((g) => clean(g.name).slice(0, 48));
  const found = big.length ? big.join(' and ') : entries.length < 2 ? clean(entries[0]?.title ?? '').slice(0, 80) : (() => { const l = label(entries); return l.terms.length ? l.label : ''; })();
  if (!found) return `Tabs from ${day}`;
  return taken.has(found.toLowerCase()) ? `${found}, ${day}` : found;
}

/** Reads tabs, writes one complete record, reads it back. It never changes a live tab. */
export async function saveTabs(db: TabMindDB, browser: BrowserAdapter, req: SaveRequest, now = Date.now()): Promise<SaveResult> {
  const first = (await browser.inventory()).tabs.filter(inScope(req.scope));
  const capture = captureTabs(first, req.excludedSites, now);
  // Tabs can close or navigate while we work, so the second reading wins.
  const latest = new Map((await browser.inventory()).tabs.map((t) => [t.tabId, t]));
  const fresh = captureTabs(capture.items.flatMap(({ tab }) => latest.get(tab.tabId) ?? []), req.excludedSites, now);
  const skipped: Capture['skipped'] = [
    ...capture.skipped, ...fresh.skipped,
    ...capture.items.filter(({ tab }) => !latest.has(tab.tabId)).map(({ tab }) => ({ tab, reason: 'disappeared' as const })),
  ];
  const items = fresh.items;
  if (!items.length) throw new NothingToSave(skipped);

  const existing = req.into ? await db.workspaces.get(req.into) : undefined;
  if (req.into && !existing) throw new Error('That workspace was deleted. Save as a new one instead.');
  const workspaceId = existing?.id ?? newId();
  const entries = items.map((i) => i.entry);
  const snapshot = makeSnapshot({
    workspaceId, parentId: existing?.currentSnapshotId ?? null, origin: 'capture', capturedAt: now,
    scope: req.scope.kind, entries, skipped: countReasons(skipped),
  });
  const ids = entries.map((e) => e.id);
  const arrangement = req.draft ? normalize(adopt(req.draft, items, snapshot.id), ids) : emptyArrangement(snapshot.id, ids);
  const typed = req.name?.trim();
  const workspace: Workspace = existing
    ? { ...existing, updatedAt: now, currentSnapshotId: snapshot.id, fingerprint: publicFingerprint(entries) }
    : {
        id: workspaceId, name: (typed || suggestName(entries, arrangement.groups, new Set((await db.workspaces.toArray()).map((w) => w.name.toLowerCase())), now)).slice(0, 120), named: !!typed, color: (await db.workspaces.count()) % 8, note: '',
        createdAt: now, updatedAt: now, archivedAt: null, currentSnapshotId: snapshot.id, fingerprint: publicFingerprint(entries),
      };
  await commitVersion(db, workspace, snapshot, arrangement);
  await bump(db, 'saves').catch(() => undefined);
  return { workspace, snapshot, skipped, savedTabs: new Map(items.map((i) => [i.tab.tabId, i.entry])) };
}

/** Carries the reviewed groups over to the new saved links, which always get ids of their own. */
function adopt(draft: NonNullable<SaveRequest['draft']>, items: Capture['items'], snapshotId: string): Arrangement {
  const to = new Map(items.flatMap(({ tab, entry }) => { const old = draft.entryIdByTab.get(tab.tabId); return old ? [[old, entry.id] as const] : []; }));
  const map = (ids: readonly string[]) => ids.flatMap((i) => to.get(i) ?? []);
  const a = draft.arrangement;
  return { snapshotId, updatedAt: a.updatedAt, unsorted: map(a.unsorted), pins: map(a.pins), dismissed: a.dismissed.map(map).filter((d) => d.length), groups: a.groups.map((g) => ({ ...g, id: newId(), entryIds: map(g.entryIds) })) };
}

/** Writes all three records in one transaction, then proves they can be read back. */
export async function commitVersion(db: TabMindDB, workspace: Workspace, snapshot: Snapshot, arrangement: Arrangement): Promise<void> {
  await db.transaction('rw', db.workspaces, db.snapshots, db.arrangements, async () => {
    await db.snapshots.add(SnapshotSchema.parse(snapshot));
    await db.arrangements.put(ArrangementSchema.parse(arrangement));
    await db.workspaces.put(WorkspaceSchema.parse(workspace));
  });
  await verifySaved(db, snapshot);
}

export async function verifySaved(db: TabMindDB, expected: Snapshot): Promise<void> {
  const row = SnapshotSchema.safeParse(await db.snapshots.get(expected.id));
  const same = row.success && row.data.entries.length === expected.entries.length
    && row.data.entries.every((e, i) => e.id === expected.entries[i]!.id && e.url === expected.entries[i]!.url);
  if (!same) throw new Error('The save could not be confirmed. Your tabs are untouched. Try saving again.');
}
