import { useCallback, useEffect, useRef, useState } from 'react';
import { describeDbError } from '../db/database';
import type { Destination, RestoreJournal, SavedEntry } from '../domain/model';
import { createJournal, discardJournal, findInterrupted, runRestore } from '../services/restore';
import { plural, toast } from './bits';
import { useEnv } from './env';

export interface RestoreRun { journal: RestoreJournal | null; running: boolean; error: string | null }

/** Holds the one restore this page may run, so its progress outlives the preview dialog. */
export function useRestore() {
  const { db, tabs, pageId } = useEnv();
  const [run, setRun] = useState<RestoreRun>({ journal: null, running: false, error: null });
  const [interrupted, setInterrupted] = useState<RestoreJournal[]>([]);
  const ctl = useRef<AbortController | null>(null);
  /** True while a dialog shows the progress. Otherwise the result arrives as a message. */
  const watching = useRef(false);
  const check = useCallback(() => { if (!ctl.current) void findInterrupted(db).then(setInterrupted, () => undefined); }, [db]);
  useEffect(() => { check(); const t = setInterval(check, 5000); return () => clearInterval(t); }, [check]);

  const drive = useCallback(async (get: () => Promise<string>) => {
    if (ctl.current) return;
    const c = (ctl.current = new AbortController());
    setRun({ journal: null, running: true, error: null });
    try {
      const j = await runRestore(db, tabs, await get(), { owner: pageId, signal: c.signal, onProgress: (x) => setRun({ journal: x, running: true, error: null }) });
      setRun({ journal: j, running: false, error: null });
      if (!watching.current) { const n = j.ops.filter((o) => o.state === 'created').length, bad = j.ops.length - n; toast(`Opened ${plural(n, 'link')}.${bad ? ` ${bad} not opened.` : ''}`); }
    } catch (e) { const m = describeDbError(e); setRun((r) => ({ ...r, running: false, error: m })); if (!watching.current) toast(m); }
    finally { ctl.current = null; check(); }
  }, [db, tabs, pageId, check]);

  const start = useCallback((x: { workspaceId: string; snapshotId: string; entries: SavedEntry[]; destination: Destination; keepWindows: boolean }) => drive(async () => (await createJournal(db, tabs, x)).id), [drive, db, tabs]);
  const resume = useCallback((id: string) => drive(async () => id), [drive]);
  const stop = useCallback(() => ctl.current?.abort(), []);
  const clear = useCallback(() => { if (!ctl.current) setRun({ journal: null, running: false, error: null }); }, []);
  const discard = useCallback(async (id: string) => { await discardJournal(db, id); check(); }, [db, check]);
  return { run, watching, start, resume, stop, clear, interrupted, discard };
}
export type RestoreControl = ReturnType<typeof useRestore>;
