import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { dayKey, type DateFilter } from '../domain/dates';
import type { Workspace } from '../domain/model';
import { purgeExpired } from '../services/excerpts';
import { listWorkspaces } from '../services/workspaces';
import { PENDING_QUERY } from '../platform/messages';
import { SimulatedBrowser } from '../platform/simulated';
import { DEMO_MORNING } from '../domain/demo';
import { announce, Button, Dialog, IconButton, plural, tint, toast, Toasts, undoLast } from '../ui/bits';
import { EnvProvider, makeEnv, useEnv, useInventory, useLiveQuery, usePrefs } from '../ui/env';
import { Icon, Mark } from '../ui/icons';
import { useIndexer } from '../ui/meaning';
import { useRestore } from '../ui/restoring';
import { ImportDialog } from './Transfer';
import { SearchView } from './SearchView';
import { SettingsView } from './SettingsView';
import { TabsView, useLiveDraft } from './TabsView';
import { WorkspaceView } from './WorkspaceView';

const demo = new URLSearchParams(location.search).has('demo');
let gpu = false;
/** Test data exists only in development and fixture builds. Release builds drop this whole branch. */
const fixtures = __FIXTURES__ && demo ? await import('../dev/datasets') : null;
const DataSwitch = __FIXTURES__ && demo ? (await import('../dev/DataSwitch')).default : null;
const set = fixtures?.chosenSet();
const base = makeEnv(demo, fixtures && set && set !== 'demo' ? { name: set, windows: fixtures.datasets[set] } : null, () => new Worker(new URL('../ml/encoder.worker.ts', import.meta.url), { type: 'module' }), () => gpu);

export function Root() {
  const [prefs, setPrefs] = usePrefs();
  gpu = !!prefs?.gpu;
  const env = useMemo(() => prefs && { ...base, prefs, setPrefs }, [prefs, setPrefs]);
  return env ? <EnvProvider value={env}><Organizer /></EnvProvider> : null;
}

type Route = { page: 'tabs' } | { page: 'archived' } | { page: 'settings' } | { page: 'w'; id: string };
const parse = (h: string): Route => {
  const [, page, id] = h.replace(/^#/, '').split('/');
  return page === 'w' && id ? { page, id } : page === 'archived' || page === 'settings' ? { page } : { page: 'tabs' };
};
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !(t instanceof HTMLInputElement && /^(checkbox|radio)$/.test(t.type)));

function Organizer() {
  const { db, tabs, encoder, prefs } = useEnv();
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  const [query, setQuery] = useState('');
  const [dates, setDates] = useState<DateFilter>({ kind: 'any' });
  const [rail, setRail] = useState(false);
  const [help, setHelp] = useState(false);
  const [importing, setImporting] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const live = useInventory(tabs);
  const spaces = useLiveQuery(['workspaces'], () => listWorkspaces(db), [db]);
  const sizes = useLiveQuery(['workspaces', 'snapshots'], async () => { const ws = await listWorkspaces(db); const snaps = await db.snapshots.bulkGet(ws.map((w) => w.currentSnapshotId)); return new Map(ws.flatMap((w, i) => (snaps[i] ? [[w.id, snaps[i].entries.length] as const] : []))); }, [db]);
  const draft = useLiveDraft(live.inv, live.windowId);
  const restore = useRestore();
  const indexer = useIndexer();
  const searching = query.trim() !== '' || dates.kind !== 'any';

  const go = useCallback((hash: string) => { setQuery(''); setDates({ kind: 'any' }); setRail(false); if (location.hash !== hash) location.hash = hash; }, []);
  useEffect(() => {
    const on = () => { setRoute(parse(location.hash)); setQuery(''); setDates({ kind: 'any' }); main.current?.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  // The drawer exists only on narrow windows. It takes focus when it opens, and closes on Escape or when the window grows.
  useEffect(() => {
    if (!rail) return;
    document.querySelector<HTMLElement>('.rail a[href^="#"]')?.focus();
    const wide = matchMedia('(min-width: 821px)');
    const close = () => setRail(false);
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.preventDefault(); close(); document.querySelector<HTMLElement>('.rail-toggle')?.focus(); };
    wide.addEventListener('change', close); addEventListener('keydown', key);
    return () => { wide.removeEventListener('change', close); removeEventListener('keydown', key); };
  }, [rail]);
  useEffect(() => { void purgeExpired(db).catch(() => undefined); }, [db]);
  useEffect(() => { if (!prefs.meaning) encoder?.dispose(); }, [prefs.meaning, encoder]);
  useEffect(() => () => encoder?.dispose(), [encoder]);

  useEffect(() => {
    const take = async () => {
      const q = (await browser.storage.session.get(PENDING_QUERY))[PENDING_QUERY];
      if (typeof q !== 'string') return;
      await browser.storage.session.remove(PENDING_QUERY);
      setQuery(q.slice(0, 300)); search.current?.focus();
    };
    void take();
    const on = (c: Record<string, { newValue?: unknown }>, area: string) => { if (area === 'session' && c[PENDING_QUERY]?.newValue) setTimeout(() => void take(), 60); };
    browser.storage.onChanged.addListener(on);
    return () => browser.storage.onChanged.removeListener(on);
  }, []);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing(e.target)) { e.preventDefault(); void undoLast().then((ok) => { if (!ok) announce('Nothing to undo.'); }); }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key === '/') { e.preventDefault(); search.current?.focus(); search.current?.select(); }
      if (e.key === '?') { e.preventDefault(); setHelp(true); }
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, []);

  const active = spaces?.filter((w) => w.archivedAt === null) ?? [];
  const archived = spaces?.filter((w) => w.archivedAt !== null) ?? [];
  const at = (r: Route['page'], id?: string) => (!searching && route.page === r && (r !== 'w' || (route as { id?: string }).id === id) ? 'page' : undefined);
  const link = (w: Workspace) => (
    <li key={w.id}><a href={`#/w/${w.id}`} className="ws" title={w.name} style={tint(w.color)} aria-current={at('w', w.id)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(`#/w/${w.id}`); }}><span className="edge" /><span className="clip grow" dir="auto">{w.name}</span>{sizes?.has(w.id) && <span className="num quiet tiny" aria-hidden="true">{sizes.get(w.id)!.toLocaleString()}</span>}</a></li>
  );
  const nav = (hash: string, page: Route['page'], icon: 'tabs' | 'archive' | 'settings', text: string, n?: number) => (
    <a href={hash} className="nav" aria-current={at(page)} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(hash); }}><Icon name={icon} /><span className="grow">{text}</span>{n !== undefined && <span className="num quiet tiny">{n.toLocaleString()}</span>}</a>
  );
  const strip = restore.run.running && restore.run.journal;

  return (
    <div className="app" data-rail={rail}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to links</a>
      {rail && <div className="rail-scrim" onClick={() => setRail(false)} aria-hidden="true" />}
      <nav className="rail" aria-label="Workspaces">
        <div className="brand"><Mark size={26} /><span translate="no">TabMind</span></div>
        {nav('#/tabs', 'tabs', 'tabs', demo ? 'Demo tabs' : 'Open tabs', live.inv?.tabs.length)}
        <h2>Workspaces</h2>
        <ul className="ws-list">{active.map(link)}{spaces && !active.length && <li className="quiet small none">Saved tabs show up here.</li>}</ul>
        <div className="rail-foot">
          {archived.length > 0 && nav('#/archived', 'archived', 'archive', 'Archived', archived.length)}
          <button type="button" className="nav" onClick={() => { setRail(false); setImporting(true); }}><Icon name="import" /><span className="grow">Import</span></button>
          {nav('#/settings', 'settings', 'settings', 'Settings')}
          <button type="button" className="nav" onClick={() => { setRail(false); setHelp(true); }}><Icon name="keyboard" /><span className="grow">Shortcuts</span></button>
          <a className="nav" href={demo ? '/organizer.html' : '/organizer.html?demo'}><Icon name="demo" /><span className="grow">{demo ? 'Leave demo' : 'Try the demo'}</span></a>
        </div>
      </nav>

      <div className="pane">
        <header className="top">
          <IconButton className="rail-toggle" icon="menu" label="Show workspaces" aria-expanded={rail} onClick={() => setRail(true)} />
          <div className="searchbox"><Icon name="search" />
            <input ref={search} className="field" type="search" name="q" autoComplete="off" spellCheck={false} aria-label="Search saved links and open tabs" placeholder="Where was that page about…" value={query} maxLength={300}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } if (e.key === 'ArrowDown' && searching) { e.preventDefault(); document.querySelector<HTMLElement>('main .named-tab, main .row-title')?.focus(); } }} />
            {!query && <kbd aria-hidden="true">/</kbd>}
          </div>
          <DateField value={dates} onChange={setDates} />
        </header>
        {demo && <DemoGuide tabs={tabs as SimulatedBrowser} open={live.inv?.tabs.length ?? null} last={active[0]} here={route.page === 'w' && !searching ? route.id : null} opening={!!restore.run.running} go={go} />}
        {strip && <div className="strip" role="status"><span className="num grow">Opening links: {strip.ops.filter((o) => o.state === 'created').length} of {strip.ops.length}</span><Button compact onClick={restore.stop}>Stop</Button></div>}
        {!restore.run.running && restore.interrupted.map((j) => {
          const done = j.ops.filter((o) => o.state === 'created').length;
          return <div className="strip warn" key={j.id}><Icon name="warn" size={16} /><span className="grow num">A restore of {spaces?.find((w) => w.id === j.workspaceId)?.name ?? 'a workspace'} stopped partway, {done} of {j.ops.length} opened.</span><Button compact onClick={() => { go(`#/w/${j.workspaceId}`); void restore.resume(j.id).then(() => announce('Restore finished.')); }}>Open the rest</Button><Button kind="plain" compact onClick={() => void restore.discard(j.id)}>Leave it</Button></div>;
        })}
        <main id="main" ref={main} tabIndex={-1}>
          {searching ? <SearchView spaces={spaces ?? []} query={query} dates={dates} live={live} indexer={indexer} go={go} onClear={() => { setQuery(''); setDates({ kind: 'any' }); search.current?.focus(); }} />
            : route.page === 'settings' ? <SettingsView indexer={indexer} openImport={() => setImporting(true)} />
            : route.page === 'archived' ? <ArchivedView list={archived} />
            : route.page === 'w' ? <WorkspaceView key={route.id} id={route.id} live={live} restore={restore} go={go} spaces={active} />
            : <TabsView live={live} draft={draft} go={go} spaces={active} restore={restore} />}
        </main>
      </div>
      {importing && <ImportDialog onClose={() => setImporting(false)} go={go} />}
      {help && <Shortcuts onClose={() => setHelp(false)} />}
      <Toasts />
      {DataSwitch && <DataSwitch />}
    </div>
  );
}

/** Says what the demo is, and what to try next. It follows what the visitor has already done. */
function DemoGuide({ tabs, open, last, here, opening, go }: { opening: boolean; tabs: SimulatedBrowser; open: number | null; last: Workspace | undefined; here: string | null; go: (h: string) => void }) {
  const [skipped, setSkipped] = useState(false);
  const morning = skipped && open !== null && open <= DEMO_MORNING.size;
  const step = !last ? 'Look around, correct a group, then save.'
    : opening ? 'Opening only what’s missing. The hollow tabs in the picture fill in.'
    : morning ? here ? 'It’s the next morning. Hollow tabs in the picture are gone. Restore them.' : 'It’s the next morning and most tabs are gone. Bring the task back.'
    : skipped ? 'Everything is back, and nothing opened twice. Try the search too.' : 'Saved. Now see what the next morning looks like.';
  return (
    <div className="demo-bar" role="region" aria-label="Demo"><Icon name="demo" size={16} />
      <span className="grow">Demo with made-up tabs. Nothing here reads or changes your browser. <strong>{step}</strong></span>
      {opening ? null : morning && last ? !here && <Button compact onClick={() => go(`#/w/${last.id}`)}>Open the saved workspace</Button>
        : <Button compact onClick={() => { const n = tabs.closeWhere((t) => !DEMO_MORNING.has(t.url)); setSkipped(true); toast(n ? `It’s the next morning. ${plural(n, 'demo tab')} closed.` : 'The demo tabs are already closed.'); }}>Skip to next morning</Button>}
    </div>
  );
}

const RANGES: Record<DateFilter['kind'], string> = { any: 'Any time', today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month: 'Last 30 days', custom: 'Choose dates…' };
function DateField({ value, onChange }: { value: DateFilter; onChange: (d: DateFilter) => void }) {
  return (
    <div className="dates">
      <select className="field" aria-label="Saved when" value={value.kind} onChange={(e) => { const kind = e.target.value as DateFilter['kind']; onChange(kind === 'custom' ? { kind, from: '', to: dayKey(Date.now()) } : { kind }); }}>
        {Object.entries(RANGES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </select>
      {value.kind === 'custom' && <><input type="date" className="field" aria-label="From" value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} /><input type="date" className="field" aria-label="To" value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} /></>}
    </div>
  );
}

function ArchivedView({ list }: { list: Workspace[] }) {
  const { db } = useEnv();
  return (
    <div className="page"><h1>Archived</h1><p className="quiet lead">Kept and searchable, out of the way.</p>
      <ul className="plain-list">{list.map((w) => <li key={w.id} style={tint(w.color)}><span className="swatch" /><a className="grow clip" href={`#/w/${w.id}`}>{w.name}</a>
        <Button compact aria-label={`Move ${w.name} back`} onClick={async () => { await db.workspaces.update(w.id, { archivedAt: null }); toast(`Moved ${w.name} back to workspaces.`, { undo: () => db.workspaces.update(w.id, { archivedAt: w.archivedAt }) }); }}>Move back</Button></li>)}</ul>
      {!list.length && <p className="empty quiet">Nothing is archived. Archive a workspace from its options when you’re done with it.</p>}
    </div>
  );
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const mac = /Mac/i.test(navigator.platform);
  const mod = mac ? '⌘' : 'Ctrl';
  const [keys, setKeys] = useState<{ name: string; key: string }[]>([]);
  useEffect(() => { void browser.commands.getAll().then((c) => setKeys(c.map((x) => ({ name: x.description || x.name || '', key: x.shortcut || 'Not set' }))), () => undefined); }, []);
  const rows: [string, string][] = [['Search', '/'], ['Undo the last change', `${mod} Z`], ['Select a range of links', 'Shift, then click'], ['Clear search or close a panel', 'Esc'], ['Show this list', '?']];
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <dl className="keys">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd><kbd>{b}</kbd></dd></div>)}{keys.map((k) => <div key={k.name}><dt>{k.name}</dt><dd><kbd>{k.key}</kbd></dd></div>)}</dl>
      <p className="quiet small">Every drag also works from the Move button on a link. Change the last two in your browser’s extension shortcut settings.</p>
    </Dialog>
  );
}
