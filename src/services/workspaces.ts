import { readValid, type TabMindDB } from '../db/database';
import { emptyArrangement, normalize, removeEntries } from '../domain/arrangement';
import {
  ArrangementSchema, NoteSchema, SnapshotSchema, WorkspaceSchema,
  type Arrangement, type Excerpt, type Note, type RestoreJournal, type SavedEntry, type Snapshot, type Workspace,
} from '../domain/model';
import { makeSnapshot } from '../domain/snapshot';
import { commitVersion, publicFingerprint } from './save';

export interface FullWorkspace { workspace: Workspace; snapshot: Snapshot; arrangement: Arrangement }

export async function listWorkspaces(db: TabMindDB): Promise<Workspace[]> {
  const rows = await readValid(db, db.workspaces, WorkspaceSchema, await db.workspaces.toArray(), (w) => w.id);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadWorkspace(db: TabMindDB, id: string): Promise<FullWorkspace | null> {
  const w = await db.workspaces.get(id);
  if (!w) return null;
  const [workspace] = await readValid(db, db.workspaces, WorkspaceSchema, [w], (x) => x.id);
  if (!workspace) return null;
  const snapshot = await loadSnapshot(db, workspace.currentSnapshotId) ?? await recover(db, workspace);
  if (!snapshot) return null;
  const raw = await db.arrangements.get(snapshot.id);
  const ids = snapshot.entries.map((e) => e.id);
  const parsed = raw && ArrangementSchema.safeParse(raw);
  return { workspace: { ...workspace, currentSnapshotId: snapshot.id }, snapshot, arrangement: parsed?.success ? normalize(parsed.data, ids) : emptyArrangement(snapshot.id, ids) };
}

async function loadSnapshot(db: TabMindDB, id: string): Promise<Snapshot | null> {
  const s = await db.snapshots.get(id);
  return s ? (await readValid(db, db.snapshots, SnapshotSchema, [s], (x) => x.id))[0] ?? null : null;
}

/** If the current version is missing or damaged, fall back to the newest readable one. */
async function recover(db: TabMindDB, w: Workspace): Promise<Snapshot | null> {
  const newest = (await history(db, w.id))[0] ?? null;
  if (newest) await db.workspaces.update(w.id, { currentSnapshotId: newest.id });
  return newest;
}

export async function history(db: TabMindDB, workspaceId: string): Promise<Snapshot[]> {
  const rows = await db.snapshots.where('workspaceId').equals(workspaceId).toArray();
  return (await readValid(db, db.snapshots, SnapshotSchema, rows, (s) => s.id)).sort((a, b) => b.capturedAt - a.capturedAt);
}

export async function setArrangement(db: TabMindDB, a: Arrangement): Promise<void> { await db.arrangements.put(ArrangementSchema.parse(a)); }

export async function patchWorkspace(db: TabMindDB, id: string, patch: Partial<Pick<Workspace, 'name' | 'named' | 'note' | 'color' | 'archivedAt'>>): Promise<void> {
  await db.transaction('rw', db.workspaces, async () => {
    const w = await db.workspaces.get(id);
    if (!w) throw new Error('That workspace was deleted.');
    await db.workspaces.put(WorkspaceSchema.parse({ ...w, ...patch }));
  });
}

/** Snapshots never change, so taking links out writes a new version. Earlier versions stay in history. */
export async function removeLinks(db: TabMindDB, full: FullWorkspace, ids: readonly string[], now = Date.now()): Promise<string> {
  const gone = new Set(ids);
  const entries = full.snapshot.entries.filter((e) => !gone.has(e.id));
  if (!entries.length) throw new Error('A workspace needs at least one link. Delete the workspace instead.');
  return writeVersion(db, full.workspace, full.snapshot, entries, removeEntries(full.arrangement, ids), 'edit', now);
}

export async function moveLinks(db: TabMindDB, from: FullWorkspace, toId: string, ids: readonly string[], now = Date.now()): Promise<{ fromPrev: string; toPrev: string }> {
  const to = await loadWorkspace(db, toId);
  if (!to) throw new Error('That workspace was deleted.');
  const moving = from.snapshot.entries.filter((e) => ids.includes(e.id));
  if (moving.length === from.snapshot.entries.length) throw new Error('A workspace needs at least one link. Leave one behind, or delete it afterwards.');
  await db.transaction('rw', db.workspaces, db.snapshots, db.arrangements, async () => {
    await removeLinks(db, from, ids, now);
    const entries = [...to.snapshot.entries, ...moving.filter((m) => !to.snapshot.entries.some((e) => e.id === m.id))];
    await writeVersion(db, to.workspace, to.snapshot, entries, to.arrangement, 'edit', now);
  });
  return { fromPrev: from.snapshot.id, toPrev: to.snapshot.id };
}

async function writeVersion(db: TabMindDB, w: Workspace, parent: Snapshot, entries: SavedEntry[], a: Arrangement, origin: Snapshot['origin'], now: number): Promise<string> {
  const at = Math.max(now, parent.capturedAt + 1); // keeps history order strict for quick edits
  const snapshot = makeSnapshot({ workspaceId: w.id, parentId: parent.id, origin, capturedAt: at, scope: parent.scope, entries, skipped: {} });
  await commitVersion(db, { ...w, updatedAt: at, currentSnapshotId: snapshot.id, fingerprint: publicFingerprint(entries) }, snapshot, normalize({ ...a, snapshotId: snapshot.id }, entries.map((e) => e.id)));
  return snapshot.id;
}

export async function goBackTo(db: TabMindDB, workspaceId: string, snapshotId: string, now = Date.now()): Promise<void> {
  const [w, old, a] = await Promise.all([db.workspaces.get(workspaceId), loadSnapshot(db, snapshotId), db.arrangements.get(snapshotId)]);
  if (!w || !old) throw new Error('That version is no longer available.');
  const current = (await loadSnapshot(db, w.currentSnapshotId)) ?? old;
  await writeVersion(db, w, current, old.entries, a ?? emptyArrangement(old.id, old.entries.map((e) => e.id)), 'rollback', now);
}

export async function dropHistory(db: TabMindDB, workspaceId: string): Promise<number> {
  return db.transaction('rw', db.workspaces, db.snapshots, db.arrangements, db.notes, async () => {
    const w = await db.workspaces.get(workspaceId);
    const old = (await db.snapshots.where('workspaceId').equals(workspaceId).toArray()).filter((s) => s.id !== w?.currentSnapshotId);
    await db.snapshots.bulkDelete(old.map((s) => s.id));
    await db.arrangements.bulkDelete(old.map((s) => s.id));
    await dropOrphanNotes(db, old.flatMap((s) => s.entries.map((e) => e.id)));
    return old.length;
  });
}

async function dropOrphanNotes(db: TabMindDB, entryIds: readonly string[]): Promise<void> {
  const still = new Set((await db.snapshots.toArray()).flatMap((s) => s.entries.map((e) => e.id)));
  await db.notes.bulkDelete([...new Set(entryIds)].filter((i) => !still.has(i)));
}

export interface DeletedWorkspace { workspace: Workspace; snapshots: Snapshot[]; arrangements: Arrangement[]; notes: Note[]; journals: RestoreJournal[]; excerpts: Excerpt[] }

/** Removes a workspace with everything derived from it. The returned bundle powers a short undo. */
export async function deleteWorkspace(db: TabMindDB, id: string): Promise<DeletedWorkspace> {
  return db.transaction('rw', [db.workspaces, db.snapshots, db.arrangements, db.notes, db.journals, db.excerpts], async () => {
    const workspace = await db.workspaces.get(id);
    if (!workspace) throw new Error('That workspace was already deleted.');
    const snapshots = await db.snapshots.where('workspaceId').equals(id).toArray();
    const sids = snapshots.map((s) => s.id);
    const eids = [...new Set(snapshots.flatMap((s) => s.entries.map((e) => e.id)))];
    const urls = new Set(snapshots.flatMap((s) => s.entries.map((e) => e.url)));
    const arrangements = (await db.arrangements.bulkGet(sids)).filter((a) => !!a);
    const notes = (await db.notes.bulkGet(eids)).filter((n) => !!n);
    const journals = await db.journals.where('workspaceId').equals(id).toArray();
    await db.snapshots.bulkDelete(sids);
    const elsewhere = new Set((await db.snapshots.toArray()).flatMap((s) => s.entries.map((e) => e.url)));
    const excerpts = (await db.excerpts.toArray()).filter((x) => urls.has(x.url) && !elsewhere.has(x.url));
    await db.arrangements.bulkDelete(sids);
    await dropOrphanNotes(db, eids);
    await db.journals.bulkDelete(journals.map((j) => j.id));
    await db.excerpts.bulkDelete(excerpts.map((x) => x.id));
    await db.workspaces.delete(id);
    return { workspace, snapshots, arrangements, notes, journals, excerpts };
  });
}

export async function undoDelete(db: TabMindDB, d: DeletedWorkspace): Promise<void> {
  await db.transaction('rw', [db.workspaces, db.snapshots, db.arrangements, db.notes, db.journals, db.excerpts], async () => {
    await db.workspaces.put(d.workspace);
    await db.snapshots.bulkPut(d.snapshots);
    await db.arrangements.bulkPut(d.arrangements);
    await db.notes.bulkPut(d.notes);
    await db.journals.bulkPut(d.journals);
    await db.excerpts.bulkPut(d.excerpts);
  });
}

export async function setNote(db: TabMindDB, entryId: string, text: string): Promise<void> {
  if (!text.trim()) await db.notes.delete(entryId);
  else await db.notes.put(NoteSchema.parse({ entryId, text: text.slice(0, 4000), updatedAt: Date.now() }));
}

/** Everything TabMind stored, except preferences. Browser tabs are not involved. */
export async function clearEverything(db: TabMindDB): Promise<void> {
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear(); });
}
