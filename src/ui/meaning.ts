import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GroupItem, GroupMethod } from '../domain/grouping';
import type { GroupSuggestion } from '../domain/model';
import { encoderText } from '../domain/text';
import { acquireLease, releaseLease } from '../db/lease';
import { aborted, type EncoderState } from '../ml/encoder';
import type { GroupReply, GroupRequest } from '../ml/grouping.worker';
import type { Encoded } from '../ml/protocol';
import { indexMissing, neededTexts, vectorKey, type IndexProgress } from '../ml/vectors';
import { useEnv, useLiveQuery } from './env';

const IDLE: EncoderState = { status: 'idle' };
export function useEncoderState(): EncoderState {
  const { encoder } = useEnv();
  return useSyncExternalStore(encoder?.subscribe ?? (() => () => undefined), encoder?.getState ?? (() => IDLE));
}

/** Vectors for any texts. Saved ones come from storage; open-tab ones stay in memory only. */
export function useEmbed(): (texts: readonly string[], signal: AbortSignal) => Promise<Map<string, Encoded>> {
  const { db, encoder } = useEnv();
  const memory = useRef(new Map<string, Encoded>());
  return useCallback(async (texts, signal) => {
    const out = new Map<string, Encoded>();
    const unique = [...new Set(texts)];
    const stored = await db.vectors.bulkGet(unique.map(vectorKey));
    const missing: string[] = [];
    unique.forEach((t, i) => { const v = stored[i] ?? memory.current.get(t); if (v) out.set(t, v); else missing.push(t); });
    if (missing.length) {
      if (!encoder) throw new Error('Meaning match is not available.');
      const made = await encoder.embed(missing, { signal });
      if (memory.current.size > 1500) memory.current.clear();
      made.forEach((v, i) => { memory.current.set(missing[i]!, v); out.set(missing[i]!, v); });
    }
    if (signal.aborted) throw aborted();
    return out;
  }, [db, encoder]);
}

export interface Suggested { groups: GroupSuggestion[]; unsorted: string[]; method: GroupMethod; fellBack: boolean }
export type GroupingStatus = { phase: 'idle' } | { phase: 'reading' | 'sorting' };

/** Runs grouping in workers. Stop ends the work itself, not only its display. */
export function useGrouping(makeWorker: () => Worker) {
  const { prefs, encoder } = useEnv();
  const embed = useEmbed();
  const [status, setStatus] = useState<GroupingStatus>({ phase: 'idle' });
  const current = useRef<AbortController | null>(null);
  const stop = useCallback(() => { current.current?.abort(); current.current = null; setStatus({ phase: 'idle' }); }, []);
  useEffect(() => stop, [stop]);
  const run = useCallback(async (items: GroupItem[], dismissed: string[][]): Promise<Suggested | null> => {
    current.current?.abort();
    const ctl = (current.current = new AbortController());
    let vectors: [string, Float32Array][] | null = null;
    let fellBack = false;
    try {
      if (prefs.meaning && encoder && items.length > 1) {
        setStatus({ phase: 'reading' });
        try {
          const texts = items.map((i) => encoderText(i.title, i.url));
          const made = await embed(texts, ctl.signal);
          vectors = items.map((i, n) => [i.id, made.get(texts[n]!)!.data.slice(0, 384)]);
        } catch (e) { if ((e as Error).name === 'AbortError') throw e; fellBack = true; }
      }
      setStatus({ phase: 'sorting' });
      const result = await new Promise<Omit<Suggested, 'fellBack'>>((resolve, reject) => {
        const w = makeWorker();
        const end = () => { w.terminate(); };
        ctl.signal.addEventListener('abort', () => { end(); reject(aborted()); }, { once: true });
        w.onmessage = ({ data }: MessageEvent<GroupReply>) => { end(); if (data.ok) resolve(data.result); else reject(new Error(data.message)); };
        w.onerror = (e) => { end(); reject(new Error(e.message || 'Grouping stopped unexpectedly.')); };
        w.postMessage({ items, vectors, dismissed } satisfies GroupRequest);
      });
      return ctl.signal.aborted ? null : { ...result, fellBack };
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      throw e;
    } finally { if (current.current === ctl) { current.current = null; setStatus({ phase: 'idle' }); } }
  }, [prefs.meaning, encoder, embed, makeWorker]);
  return { run, stop, status };
}

/** Keeps vectors for saved links in step with what is saved. One TabMind page does this at a time. */
export function useIndexer() {
  const { db, encoder, prefs, pageId } = useEnv();
  const [progress, setProgress] = useState<IndexProgress | null>(null);
  const [paused, setPaused] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const missing = useLiveQuery(['workspaces', 'snapshots', 'notes', 'excerpts', 'vectors'], async () => {
    if (!prefs.meaning) return 0;
    const need = await neededTexts(db);
    const have = new Set(await db.vectors.toCollection().primaryKeys());
    return [...need.keys()].filter((k) => !have.has(k)).length;
  }, [db, prefs.meaning]);
  const running = useRef(false);
  useEffect(() => {
    if (!missing || !encoder || paused || running.current || encoder.state.status === 'failed') return;
    const t = setTimeout(async () => {
      if (running.current || !(await acquireLease(db, 'index', pageId))) return;
      running.current = true;
      const c = (ctl.current = new AbortController());
      try { await indexMissing(db, encoder, c.signal, setProgress); } catch { /* stopped, or the model state already says why */ }
      finally { running.current = false; ctl.current = null; setProgress(null); await releaseLease(db, 'index', pageId).catch(() => undefined); }
    }, 400);
    return () => clearTimeout(t);
  }, [missing, encoder, paused, db, pageId]);
  const stop = useCallback(() => { setPaused(true); ctl.current?.abort(); }, []);
  const resume = useCallback(() => setPaused(false), []);
  return useMemo(() => ({ progress, missing: missing ?? 0, paused, stop, resume }), [progress, missing, paused, stop, resume]);
}
