import type { TabMindDB } from '../db/database';
import { acquireLease, leaseActive, releaseLease, renewLease } from '../db/lease';
import { newId, type Destination, type RestoreJournal, type SavedEntry } from '../domain/model';
import { countMatches, makeOps, reconcileOps } from '../domain/restore';
import type { BrowserAdapter } from '../platform/adapter';
import { recordResume } from './counters';

export const RESTORE_JOB = 'restore';
export const THROTTLE_MS = 120;

export class RestoreBusy extends Error { constructor() { super('Another restore is still running. Wait for it to finish, or stop it first.'); } }

export async function createJournal(db: TabMindDB, browser: BrowserAdapter, input: {
  workspaceId: string; snapshotId: string; entries: readonly SavedEntry[]; destination: Destination; keepWindows: boolean;
}, now = Date.now()): Promise<RestoreJournal> {
  const journal: RestoreJournal = {
    id: newId(), workspaceId: input.workspaceId, snapshotId: input.snapshotId, browserSession: await browser.sessionId(),
    startedAt: now, finishedAt: null, status: 'running', destination: input.destination, windows: {},
    ops: makeOps(input.entries, input.keepWindows && input.destination.kind === 'new'),
  };
  await db.journals.add(journal);
  return journal;
}

export interface RunOptions { owner: string; signal: AbortSignal; throttleMs?: number; onProgress?: (j: RestoreJournal) => void }

/**
 * Opens each unresolved link once. Every step is written before and after the browser call,
 * so a stopped page can carry on without opening anything twice.
 */
export async function runRestore(db: TabMindDB, browser: BrowserAdapter, journalId: string, opts: RunOptions): Promise<RestoreJournal> {
  if (!(await acquireLease(db, RESTORE_JOB, opts.owner))) throw new RestoreBusy();
  let j: RestoreJournal;
  const save = async () => { await db.journals.put(j); opts.onProgress?.(j); };
  try {
    const stored = await db.journals.get(journalId);
    if (!stored) throw new Error('This restore no longer exists.');
    const session = await browser.sessionId();
    const inv = await browser.inventory();
    j = stored.browserSession === session
      ? { ...stored, ops: reconcileOps(stored.ops, inv.tabs) }
      // After a browser restart old tab and window ids mean nothing, so compare by address again.
      : { ...stored, browserSession: session, windows: {}, ops: rebase(stored, inv.tabs) };
    const openWindows = new Set(inv.windows.map((w) => w.windowId));
    j.windows = Object.fromEntries(Object.entries(j.windows).filter(([, w]) => openWindows.has(w)));
    if (j.destination.kind === 'existing' && !openWindows.has(j.destination.windowId)) j.destination = { kind: 'new' };
    j.status = 'running'; j.finishedAt = null;
    j.ops = j.ops.map((o) => (o.state === 'failed' || o.state === 'cancelled' ? { ...o, state: 'pending', error: null } : o));
    await save();

    for (let i = 0; i < j.ops.length; i++) {
      if (j.ops[i]!.state !== 'pending') continue;
      if (opts.signal.aborted) break;
      if (!(await renewLease(db, RESTORE_JOB, opts.owner))) { j.status = 'interrupted'; break; }
      const set = (patch: Partial<RestoreJournal['ops'][number]>) => { j.ops = j.ops.map((o, k) => (k === i ? { ...o, ...patch } : o)); };
      const op = j.ops[i]!;
      set({ state: 'creating', matchesBefore: countMatches((await browser.inventory()).tabs, op.url) });
      await save();
      try {
        const slot = String(op.windowSlot);
        const target = j.destination.kind === 'existing' ? j.destination.windowId : j.windows[slot];
        if (target === undefined) {
          const made = await browser.createWindow({ url: op.url, pinned: op.pinned });
          j.windows = { ...j.windows, [slot]: made.windowId };
          set({ state: 'created', tabId: made.tabId });
        } else {
          set({ state: 'created', tabId: await browser.createTab({ url: op.url, windowId: target, pinned: op.pinned }) });
        }
        await save();
      } catch (e) {
        if (j.ops[i]!.state === 'created') throw e; // the tab opened; only the journal write failed
        set({ state: 'failed', error: friendly(e) });
        await save();
        const goneWindow = /No window with id|Invalid window/i.test(String((e as Error)?.message));
        // The person closed the destination. Reopening it uninvited would be rude, so stop here.
        if (goneWindow) { j.ops = j.ops.map((o) => (o.state === 'pending' ? { ...o, state: 'cancelled' } : o)); j.status = 'stopped'; break; }
      }
      await sleep(opts.throttleMs ?? THROTTLE_MS, opts.signal);
    }
    if (opts.signal.aborted) { j.ops = j.ops.map((o) => (o.state === 'pending' ? { ...o, state: 'cancelled' } : o)); j.status = 'stopped'; }
    else if (j.status === 'running') j.status = 'finished';
    j.finishedAt = Date.now();
    await save();
    const opened = j.ops.filter((o) => o.state === 'created').length;
    if (j.status === 'finished' && opened && !j.ops.some((o) => o.state === 'failed')) await recordResume(db, opened).catch(() => undefined);
    return j;
  } finally {
    await releaseLease(db, RESTORE_JOB, opts.owner).catch(() => undefined);
  }
}

function rebase(j: RestoreJournal, live: Awaited<ReturnType<BrowserAdapter['inventory']>>['tabs']): RestoreJournal['ops'] {
  const free = new Map<string, number>();
  return j.ops.map((o) => {
    if (o.state !== 'created' && o.state !== 'creating') return o;
    const used = free.get(o.url) ?? 0;
    const open = countMatches(live, o.url) > used;
    if (open) free.set(o.url, used + 1);
    return open ? { ...o, state: 'created' as const, tabId: null } : { ...o, state: 'pending' as const, tabId: null };
  });
}

const friendly = (e: unknown): string => {
  const m = String((e as Error)?.message ?? e);
  return /No window with id|Invalid window/i.test(m) ? 'The window was closed.' : m.slice(0, 200);
};

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  if (!ms || signal.aborted) { r(); return; }
  const done = () => { clearTimeout(t); signal.removeEventListener('abort', done); r(); };
  const t = setTimeout(done, ms);
  signal.addEventListener('abort', done);
});

/** Finds restores whose page went away. A live lease means someone is still working on it. */
export async function findInterrupted(db: TabMindDB): Promise<RestoreJournal[]> {
  if (await leaseActive(db, RESTORE_JOB)) return [];
  const rows = await db.journals.where('status').anyOf('running', 'interrupted').toArray();
  for (const r of rows) if (r.status === 'running') { r.status = 'interrupted'; await db.journals.put(r); }
  return rows.sort((a, b) => b.startedAt - a.startedAt);
}

export const discardJournal = (db: TabMindDB, id: string): Promise<number> => db.journals.update(id, { status: 'stopped', finishedAt: Date.now() });
