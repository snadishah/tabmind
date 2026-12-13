import { Dexie, type Table } from 'dexie';
import type { z } from 'zod';
import type { Arrangement, Excerpt, Lease, Note, RestoreJournal, Snapshot, VectorRecord, Workspace } from '../domain/model';
import { SNAPSHOT_SCHEMA_VERSION } from '../domain/model';

export interface Damaged { id: string; table: string; raw: unknown; foundAt: number }
export interface Counter { name: string; value: number }

export class TabMindDB extends Dexie {
  workspaces!: Table<Workspace, string, Workspace>;
  snapshots!: Table<Snapshot, string, Snapshot>;
  arrangements!: Table<Arrangement, string, Arrangement>;
  notes!: Table<Note, string, Note>;
  excerpts!: Table<Excerpt, string, Excerpt>;
  vectors!: Table<VectorRecord, string, VectorRecord>;
  journals!: Table<RestoreJournal, string, RestoreJournal>;
  leases!: Table<Lease, string, Lease>;
  damaged!: Table<Damaged, string, Damaged>;
  counters!: Table<Counter, string, Counter>;

  constructor(name = 'tabmind') {
    super(name);
    // Version 1 was the pre-release format: one window, no history.
    this.version(1).stores({ workspaces: 'id, updatedAt', snapshots: 'id, workspaceId', notes: 'entryId' });
    this.version(2).stores({
      workspaces: 'id, updatedAt, archivedAt, fingerprint',
      snapshots: 'id, workspaceId, capturedAt',
      arrangements: 'snapshotId',
      notes: 'entryId',
      excerpts: 'id, url, host, expiresAt',
      vectors: 'key',
      journals: 'id, workspaceId, status, startedAt',
      leases: 'name',
      damaged: 'id',
      counters: 'name',
    }).upgrade(async (tx) => {
      await tx.table('snapshots').toCollection().modify((s: Record<string, unknown>) => {
        s.schemaVersion = SNAPSHOT_SCHEMA_VERSION;
        s.parentId ??= null; s.origin ??= 'capture'; s.scope ??= 'window'; s.skipped ??= {};
        if (Array.isArray(s.entries)) s.entries = s.entries.map((e: Record<string, unknown>, order) => ({ windowSlot: 0, pinned: false, capturedAt: s.capturedAt, ...e, order }));
      });
      await tx.table('workspaces').toCollection().modify((w: Record<string, unknown>) => {
        w.named ??= true; w.color ??= 0; w.note ??= ''; w.archivedAt ??= null; w.fingerprint ??= '';
      });
    });
  }
}

/** Returns valid records. Unreadable ones are set aside, never silently dropped or trusted. */
export async function readValid<T, K extends string>(db: TabMindDB, table: Table<T, K, T>, schema: z.ZodType<T>, rows: readonly T[], keyOf: (row: T) => K): Promise<T[]> {
  const good: T[] = [];
  const bad: T[] = [];
  for (const row of rows) { const r = schema.safeParse(row); if (r.success) good.push(r.data); else bad.push(row); }
  if (bad.length) {
    await db.transaction('rw', table, db.damaged, async () => {
      for (const row of bad) {
        await db.damaged.put({ id: `${table.name}:${keyOf(row)}`, table: table.name, raw: row, foundAt: Date.now() });
        await table.delete(keyOf(row));
      }
    });
  }
  return good;
}

export function describeDbError(e: unknown): string {
  const err = e as { name?: string; inner?: { name?: string }; message?: string };
  const names = `${err?.name ?? ''} ${err?.inner?.name ?? ''}`;
  if (/Quota/i.test(names)) return 'Your browser is out of storage for TabMind. Delete an old workspace or free disk space, then try again.';
  if (/Abort/i.test(names)) return 'The save was interrupted before it finished. Nothing was changed. Try again.';
  if (/VersionError/i.test(names)) return 'This data was written by a newer TabMind. Update the extension to open it.';
  if (/OpenFailed|InvalidState|MissingAPI/i.test(names)) return 'TabMind can’t open its storage. Restart the browser and try again.';
  return err?.message || 'Something went wrong. Nothing was changed.';
}
