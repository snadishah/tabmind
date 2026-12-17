import type { TabMindDB } from '../db/database';
import type { Excerpt, SavedEntry, VectorRecord } from '../domain/model';
import { hash } from '../domain/snapshot';
import { encoderText, PREPROCESS_VERSION } from '../domain/text';
import type { Encoder } from './encoder';
import { DIM, ENCODER_KEY } from './protocol';

export const vectorKey = (text: string): string => `${ENCODER_KEY}:${PREPROCESS_VERSION}:${hash(text)}`;
export const entryText = (e: Pick<SavedEntry, 'title' | 'url'>): string => encoderText(e.title, e.url);

/** Every text that current data still needs. Anything else is stale. */
export async function neededTexts(db: TabMindDB): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const current = (await db.workspaces.toArray()).map((w) => w.currentSnapshotId);
  for (const s of await db.snapshots.bulkGet(current)) for (const e of s?.entries ?? []) { const t = entryText(e); out.set(vectorKey(t), t); }
  for (const x of await db.excerpts.toArray()) out.set(vectorKey(x.text), x.text);
  return out;
}

export async function pruneVectors(db: TabMindDB): Promise<number> {
  const needed = await neededTexts(db);
  const stale = (await db.vectors.toCollection().primaryKeys()).filter((k) => !needed.has(k));
  await db.vectors.bulkDelete(stale);
  return stale.length;
}

export interface IndexProgress { done: number; total: number }

/** Adds missing vectors only. A vector is stored only if its source still exists at that moment. */
export async function indexMissing(db: TabMindDB, encoder: Encoder, signal: AbortSignal, onProgress: (p: IndexProgress) => void): Promise<number> {
  await pruneVectors(db);
  const needed = [...await neededTexts(db)];
  const have = new Set(await db.vectors.toCollection().primaryKeys());
  const missing = needed.filter(([k]) => !have.has(k));
  if (!missing.length) return 0;
  let done = 0;
  onProgress({ done, total: missing.length });
  let writes: Promise<unknown> = Promise.resolve();
  await encoder.embed(missing.map(([, t]) => t), {
    signal,
    onBatch: (start, results) => {
      writes = writes.then(async () => {
        const rows: VectorRecord[] = results.map((r, i) => ({ key: missing[start + i]![0], dim: DIM, data: r.data as Float32Array<ArrayBuffer>, spans: r.spans }));
        await db.transaction('rw', db.vectors, db.workspaces, db.snapshots, db.excerpts, async () => {
          const still = await neededTexts(db);
          await db.vectors.bulkPut(rows.filter((r) => still.has(r.key)));
        });
        done += rows.length;
        onProgress({ done, total: missing.length });
      });
    },
  });
  await writes;
  return done;
}

export const excerptText = (x: Excerpt): string => x.text;
