import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { TabMindDB } from '../db/database';
import { watchQuery, type TableName } from '../db/live';
import { DEMO_WINDOWS } from '../domain/demo';
import type { Inventory } from '../domain/model';
import { Encoder } from '../ml/encoder';
import type { BrowserAdapter } from '../platform/adapter';
import { SimulatedBrowser, type SimTab } from '../platform/simulated';
import { WebExtBrowser } from '../platform/webext';
import { DEFAULT_PREFS, readPrefs, watchPrefs, writePrefs, type Prefs } from '../services/prefs';

export interface Env { demo: boolean; db: TabMindDB; tabs: BrowserAdapter; encoder: Encoder | null; pageId: string; prefs: Prefs; setPrefs: (p: Partial<Prefs>) => Promise<void> }
const Ctx = createContext<Env | null>(null);
export const EnvProvider = Ctx.Provider;
export const useEnv = (): Env => { const e = useContext(Ctx); if (!e) throw new Error('EnvProvider is missing'); return e; };

/** The demo gets its own database and an in-memory browser, so it can't reach real tabs or saves. */
export function makeEnv(demo: boolean, fixture: { name: string; windows: SimTab[][] } | null, makeWorker: (() => Worker) | null, gpu: () => boolean): Omit<Env, 'prefs' | 'setPrefs'> {
  return {
    demo, db: new TabMindDB(demo ? `tabmind-demo${fixture ? `-${fixture.name}` : ''}` : 'tabmind'), tabs: demo ? new SimulatedBrowser(fixture?.windows ?? DEMO_WINDOWS, { session: crypto.randomUUID(), latency: 60 }) : new WebExtBrowser(),
    encoder: makeWorker && new Encoder(makeWorker, { modelPath: browser.runtime.getURL('/models/' as '/'), wasmPath: browser.runtime.getURL('/ort/' as '/') }, gpu),
    pageId: crypto.randomUUID(),
  };
}

export function usePrefs(): [Prefs | null, (p: Partial<Prefs>) => Promise<void>] {
  const [prefs, set] = useState<Prefs | null>(null);
  useEffect(() => { void readPrefs().then(set, () => set(DEFAULT_PREFS)); return watchPrefs(set); }, []);
  useEffect(() => {
    if (!prefs) return;
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = prefs.theme === 'system' ? (dark.matches ? 'dark' : 'light') : prefs.theme; document.documentElement.dataset.density = prefs.density; };
    apply(); dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [prefs]);
  return [prefs, useCallback(async (p) => { set((c) => c && { ...c, ...p }); set(await writePrefs(p)); }, [])];
}

/** Browser events are only hints. Every update comes from a fresh reading, and late readings are ignored. */
export function useInventory(tabs: BrowserAdapter): { inv: Inventory | null; windowId: number | null; error: string | null; refresh: () => void } {
  const [state, set] = useState<{ inv: Inventory | null; windowId: number | null; error: string | null }>({ inv: null, windowId: null, error: null });
  const turn = useRef(0);
  const refresh = useCallback(() => {
    const mine = ++turn.current;
    Promise.all([tabs.inventory(), tabs.currentWindowId()]).then(
      ([inv, windowId]) => { if (mine === turn.current) set({ inv, windowId, error: null }); },
      (e: unknown) => { if (mine === turn.current) set({ inv: null, windowId: null, error: (e as Error).message }); });
  }, [tabs]);
  useEffect(() => {
    refresh();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = tabs.onChange(() => { clearTimeout(t); t = setTimeout(refresh, 120); });
    return () => { off(); clearTimeout(t); };
  }, [tabs, refresh]);
  return useMemo(() => ({ ...state, refresh }), [state, refresh]);
}


/** The query's latest result, refreshed when any page changes one of the named tables. Undefined until the first result. */
export function useLiveQuery<T>(tables: readonly TableName[], query: () => Promise<T>, deps: readonly unknown[]): T | undefined {
  const { db } = useEnv();
  const [value, set] = useState<{ v: T } | undefined>();
  useEffect(() => watchQuery(db, tables, query, (v) => set({ v })), [db, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return value?.v;
}
