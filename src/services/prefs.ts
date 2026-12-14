import { z } from 'zod';
import { browser } from 'wxt/browser';

export const PrefsSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).catch('system').default('system'),
  density: z.enum(['comfortable', 'dense']).catch('comfortable').default('comfortable'),
  meaning: z.boolean().catch(true).default(true),
  gpu: z.boolean().catch(false).default(false),
  excludedSites: z.array(z.string().max(253)).max(1000).catch([]).default([]),
  noTextSites: z.array(z.string().max(253)).max(1000).catch([]).default([]),
  keepTextDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]).catch(30).default(30),
});
export type Prefs = z.infer<typeof PrefsSchema>;
export const DEFAULT_PREFS: Prefs = PrefsSchema.parse({});
const KEY = 'prefs';

export const readPrefs = async (): Promise<Prefs> => {
  const r = PrefsSchema.safeParse((await browser.storage.local.get(KEY))[KEY] ?? {});
  return r.success ? r.data : DEFAULT_PREFS;
};
let last: Promise<unknown> = Promise.resolve();
/** Writes one at a time, so two quick changes can't overwrite each other. */
export function writePrefs(patch: Partial<Prefs>): Promise<Prefs> {
  const job = last.then(async () => {
    const next = PrefsSchema.parse({ ...(await readPrefs()), ...patch });
    await browser.storage.local.set({ [KEY]: next });
    return next;
  });
  last = job.catch(() => undefined);
  return job;
}
export function watchPrefs(cb: (p: Prefs) => void): () => void {
  const on = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && KEY in changes) void readPrefs().then(cb); };
  browser.storage.onChanged.addListener(on);
  return () => browser.storage.onChanged.removeListener(on);
}
