import { z } from 'zod';

/** Version of the persisted snapshot format. Bump together with a migration in db/database.ts. */
export const SNAPSHOT_SCHEMA_VERSION = 2;

/* ---------- Ephemeral browser state. Never persisted as identity. ---------- */

export interface LiveTab {
  /** Browser tab id. Only meaningful inside the current browser session. */
  tabId: number;
  windowId: number;
  index: number;
  url: string;
  title: string;
  pinned: boolean;
  active: boolean;
  audible: boolean;
  suspended: boolean;
  private: boolean;
}

export interface WindowRef {
  windowId: number;
  focused: boolean;
  private: boolean;
  normal: boolean;
}

export interface Inventory {
  windows: WindowRef[];
  tabs: LiveTab[];
}

/* ---------- Durable records ---------- */

const id = z.string().min(1).max(80);
const time = z.number().int().nonnegative();

export const SavedEntrySchema = z.object({
  id,
  url: z.string().min(1).max(8192),
  title: z.string().max(1000),
  order: z.number().int().nonnegative(),
  windowSlot: z.number().int().nonnegative(),
  pinned: z.boolean(),
  capturedAt: time,
});
export type SavedEntry = z.infer<typeof SavedEntrySchema>;

export const SkipReasonSchema = z.enum([
  'private', 'browser-page', 'extension-page', 'local-file', 'data-scheme',
  'unsupported-scheme', 'sign-in-link', 'excluded-site', 'blank', 'disappeared', 'too-long',
]);
export type SkipReason = z.infer<typeof SkipReasonSchema>;

export const SnapshotSchema = z.object({
  id,
  schemaVersion: z.literal(SNAPSHOT_SCHEMA_VERSION),
  workspaceId: id,
  parentId: id.nullable(),
  origin: z.enum(['capture', 'edit', 'import', 'rollback']),
  capturedAt: time,
  scope: z.enum(['window', 'all-windows', 'selection', 'import']),
  entries: z.array(SavedEntrySchema).max(5000),
  skipped: z.partialRecord(SkipReasonSchema, z.number().int().positive()),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export const WorkspaceSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  /** True once a person typed the name. Named workspaces are never merged or renamed automatically. */
  named: z.boolean(),
  color: z.number().int().min(0).max(7),
  note: z.string().max(4000),
  createdAt: time,
  updatedAt: time,
  archivedAt: time.nullable(),
  currentSnapshotId: id,
  fingerprint: z.string(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const GroupSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120),
  named: z.boolean(),
  /** Suggested groups can be dismissed; kept groups belong to the person. */
  status: z.enum(['suggested', 'kept']),
  color: z.number().int().min(0).max(7),
  terms: z.array(z.string().max(80)).max(12),
  entryIds: z.array(id),
});
export type Group = z.infer<typeof GroupSchema>;

/** Mutable organisation layered over an immutable snapshot. */
export const ArrangementSchema = z.object({
  snapshotId: id,
  groups: z.array(GroupSchema),
  unsorted: z.array(id),
  /** Entries a person placed by hand. Regrouping must leave them where they are. */
  pins: z.array(id),
  /** Member lists of suggestions that were dismissed for this snapshot. */
  dismissed: z.array(z.array(id)),
  updatedAt: time,
});
export type Arrangement = z.infer<typeof ArrangementSchema>;

export interface GroupSuggestion {
  entryIds: string[];
  label: string;
  terms: string[];
}

export const NoteSchema = z.object({ entryId: id, text: z.string().max(4000), updatedAt: time });
export type Note = z.infer<typeof NoteSchema>;

export const ExcerptSchema = z.object({
  id,
  /** Exact address, so the excerpt can be found from any workspace that saved the same page. */
  url: z.string(),
  host: z.string(),
  title: z.string(),
  text: z.string().max(20000),
  savedAt: time,
  expiresAt: time.nullable(),
});
export type Excerpt = z.infer<typeof ExcerptSchema>;

export const VectorSchema = z.object({
  /** content hash + encoder revision + preprocessing version */
  key: z.string(),
  dim: z.number().int().positive(),
  /** One normalized vector per chunk, back to back. */
  data: z.instanceof(Float32Array),
  /** Character start and end of each chunk in the indexed text. */
  spans: z.array(z.number().int().nonnegative()),
});
export type VectorRecord = z.infer<typeof VectorSchema>;

/* ---------- Restore ---------- */

export const RestoreOpSchema = z.object({
  id,
  entryId: id,
  url: z.string(),
  title: z.string(),
  pinned: z.boolean(),
  windowSlot: z.number().int().nonnegative(),
  /** `creating` is written before the browser call, so a crash leaves a visible question, not a silent duplicate. */
  state: z.enum(['pending', 'creating', 'created', 'failed', 'cancelled']),
  tabId: z.number().nullable(),
  error: z.string().nullable(),
  /** How many matching tabs existed before this operation started. Used to resolve `creating` after a crash. */
  matchesBefore: z.number().int().nonnegative(),
});
export type RestoreOp = z.infer<typeof RestoreOpSchema>;

export const RestoreJournalSchema = z.object({
  id,
  workspaceId: id,
  snapshotId: id,
  browserSession: z.string(),
  startedAt: time,
  finishedAt: time.nullable(),
  status: z.enum(['running', 'stopped', 'finished', 'interrupted']),
  destination: z.union([
    z.object({ kind: z.literal('new') }),
    z.object({ kind: z.literal('existing'), windowId: z.number() }),
  ]),
  /** Saved window slot -> live window id, for this browser session only. */
  windows: z.record(z.string(), z.number()),
  ops: z.array(RestoreOpSchema),
});
export type RestoreJournal = z.infer<typeof RestoreJournalSchema>;
export type Destination = RestoreJournal['destination'];

export interface Lease { name: string; owner: string; expiresAt: number }

export const newId = (): string => crypto.randomUUID();
