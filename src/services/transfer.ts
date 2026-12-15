import { z } from 'zod';
import type { TabMindDB } from '../db/database';
import { emptyArrangement, nextColor } from '../domain/arrangement';
import { newId, type Group, type SavedEntry, type SkipReason, type Workspace } from '../domain/model';
import { makeSnapshot } from '../domain/snapshot';
import { redactUrl, skipReason } from '../domain/url';
import { commitVersion, publicFingerprint } from './save';
import { listWorkspaces, loadWorkspace, setNote } from './workspaces';

const LinkSchema = z.object({
  url: z.string().min(1).max(8192), title: z.string().max(1000), pinned: z.boolean().default(false),
  window: z.number().int().min(0).max(1000).default(0), group: z.number().int().min(0).nullable().default(null),
  note: z.string().max(4000).optional(), shortened: z.boolean().optional(),
});
export const ExportSchema = z.object({
  format: z.literal('tabmind-export'), version: z.literal(1), exportedAt: z.string().max(40),
  workspaces: z.array(z.object({
    name: z.string().trim().min(1).max(120), capturedAt: z.number().int().nonnegative(), note: z.string().max(4000).optional(),
    groups: z.array(z.string().trim().min(1).max(120)).max(500), links: z.array(LinkSchema).min(1).max(5000),
  })).max(500),
});
export type ExportFile = z.infer<typeof ExportSchema>;
export interface ExportOptions { ids?: readonly string[]; fullAddresses: boolean; notes: boolean }

/** Leaves out ids, history, saved text and restore records. Sensitive address parts go unless asked for. */
export async function exportWorkspaces(db: TabMindDB, o: ExportOptions): Promise<{ file: ExportFile; shortened: number }> {
  let shortened = 0;
  const workspaces: ExportFile['workspaces'] = [];
  for (const w of await listWorkspaces(db)) {
    if (o.ids && !o.ids.includes(w.id)) continue;
    const full = await loadWorkspace(db, w.id);
    if (!full) continue;
    const notes = new Map(o.notes ? (await db.notes.bulkGet(full.snapshot.entries.map((e) => e.id))).filter((n) => !!n).map((n) => [n.entryId, n.text]) : []);
    const groups = full.arrangement.groups.filter((g) => g.entryIds.length);
    workspaces.push({
      name: w.name, capturedAt: full.snapshot.capturedAt, ...(o.notes && w.note ? { note: w.note } : {}), groups: groups.map((g) => g.name),
      links: full.snapshot.entries.map((e) => {
        const r = o.fullAddresses ? { url: e.url, redacted: false } : redactUrl(e.url);
        if (r.redacted) shortened++;
        const g = groups.findIndex((x) => x.entryIds.includes(e.id));
        const note = notes.get(e.id);
        return { url: r.url, title: e.title, pinned: e.pinned, window: e.windowSlot, group: g < 0 ? null : g, ...(note ? { note } : {}), ...(r.redacted ? { shortened: true } : {}) };
      }),
    });
  }
  return { file: { format: 'tabmind-export', version: 1, exportedAt: new Date().toISOString(), workspaces }, shortened };
}

export interface ImportPreview {
  workspaces: { name: string; count: number; skipped: number; duplicate: string | null; data: ExportFile['workspaces'][number] }[];
}
export const MAX_IMPORT_BYTES = 10_000_000;

export async function previewImport(db: TabMindDB, text: string): Promise<ImportPreview> {
  if (text.length > MAX_IMPORT_BYTES) throw new Error('This file is larger than 10 MB, which is more than TabMind exports.');
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This file is not valid JSON. Choose a file that TabMind exported.'); }
  const r = ExportSchema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new Error(`This is not a TabMind export${issue?.path.length ? ` (problem at “${issue.path.join('.')}”)` : ''}. Nothing was imported.`);
  }
  if (!r.data.workspaces.length) throw new Error('This export has no workspaces in it.');
  const known = new Map((await listWorkspaces(db)).map((w) => [w.fingerprint, w.name]));
  return {
    workspaces: r.data.workspaces.map((w) => {
      const links = w.links.filter((l) => !reasonFor(l.url));
      const print = publicFingerprint(links);
      const duplicate = links.length ? known.get(print) ?? null : null;
      if (links.length) known.set(print, w.name); // also catches repeats inside one file
      return { name: w.name, count: links.length, skipped: w.links.length - links.length, duplicate, data: { ...w, links } };
    }),
  };
}
const reasonFor = (url: string): SkipReason | null => skipReason({ url, private: false }, []);

export async function runImport(db: TabMindDB, chosen: ImportPreview['workspaces'], now = Date.now()): Promise<Workspace[]> {
  const out: Workspace[] = [];
  await db.transaction('rw', db.workspaces, db.snapshots, db.arrangements, db.notes, async () => {
    const base = await db.workspaces.count();
    for (const [n, { data }] of chosen.entries()) {
      if (!data.links.length) continue;
      const entries: SavedEntry[] = data.links.map((l, order) => ({ id: newId(), url: l.url, title: l.title, order, windowSlot: l.window, pinned: l.pinned, capturedAt: data.capturedAt }));
      const workspaceId = newId();
      const snapshot = makeSnapshot({ workspaceId, parentId: null, origin: 'import', capturedAt: now, scope: 'import', entries, skipped: {} });
      const groups: Group[] = [];
      data.groups.forEach((name, g) => {
        const ids = entries.filter((_, i) => data.links[i]!.group === g).map((e) => e.id);
        if (ids.length) groups.push({ id: newId(), name, named: true, status: 'kept', color: nextColor(groups), terms: [], entryIds: ids });
      });
      const placed = new Set(groups.flatMap((g) => g.entryIds));
      const w: Workspace = {
        id: workspaceId, name: data.name, named: true, color: (base + n) % 8, note: data.note ?? '', createdAt: now, updatedAt: now + n, archivedAt: null,
        currentSnapshotId: snapshot.id, fingerprint: publicFingerprint(entries),
      };
      await commitVersion(db, w, snapshot, { ...emptyArrangement(snapshot.id, entries.filter((e) => !placed.has(e.id)).map((e) => e.id)), groups });
      for (const [i, l] of data.links.entries()) if (l.note) await setNote(db, entries[i]!.id, l.note);
      out.push(w);
    }
  });
  return out;
}
