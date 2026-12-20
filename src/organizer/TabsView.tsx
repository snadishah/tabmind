import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeDbError } from '../db/database';
import * as A from '../domain/arrangement';
import { explain } from '../domain/grouping';
import type { Arrangement, Inventory, LiveTab, SavedEntry, Workspace } from '../domain/model';
import { KEEP_TEXT, reviewClose } from '../domain/pause';
import { byPosition } from '../domain/snapshot';
import { displayUrl, skipReason, SKIP_TEXT } from '../domain/url';
import { bump } from '../services/counters';
import { closeSaved } from '../services/pause';
import { NothingToSave, saveTabs, type SaveResult, type SaveScope } from '../services/save';
import { announce, Button, Dialog, plural, Segmented, toast } from '../ui/bits';
import { useEnv } from '../ui/env';
import { Icon, Mark } from '../ui/icons';
import { useGrouping } from '../ui/meaning';
import { TabMap, type MapWindow } from '../ui/TabMap';
import type { RestoreControl } from '../ui/restoring';
import { GroupList, type RowItem } from './GroupList';
import { Inspector } from './Inspector';

type Live = { inv: Inventory | null; windowId: number | null; error: string | null; refresh: () => void };
const makeGroupWorker = () => new Worker(new URL('../ml/grouping.worker.ts', import.meta.url), { type: 'module' });
export { makeGroupWorker };

/** Opens a tab's details from the map and brings its row into view. */
export function pick(id: string, inspect: (id: string) => void) {
  inspect(id);
  requestAnimationFrame(() => { const row = document.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`); row?.scrollIntoView({ block: 'center' }); row?.querySelector<HTMLElement>('.row-title')?.focus({ preventScroll: true }); });
}

type Scope = 'window' | 'all';
/** Groups made while reviewing open tabs. Kept above the router so visiting another page doesn't lose them. */
export function useLiveDraft(inv: Inventory | null, windowId: number | null) {
  const { demo, prefs } = useEnv();
  const [scope, setScope] = useState<Scope>(demo ? 'all' : 'window');
  const [arrangement, setArrangement] = useState<Arrangement>(() => A.emptyArrangement('draft', []));
  const [ran, setRan] = useState(false);
  const ids = useRef(new Map<number, string>());
  const shown = useMemo(() => (inv?.tabs ?? []).filter((t) => scope === 'all' || t.windowId === windowId).sort(byPosition), [inv, scope, windowId]);
  const { usable, left } = useMemo(() => {
    const usable: { id: string; tab: LiveTab }[] = [], left: { tab: LiveTab; reason: NonNullable<ReturnType<typeof skipReason>> }[] = [];
    for (const tab of shown) {
      const reason = skipReason(tab, prefs.excludedSites);
      if (reason) { left.push({ tab, reason }); continue; }
      let id = ids.current.get(tab.tabId);
      if (!id) ids.current.set(tab.tabId, (id = crypto.randomUUID()));
      usable.push({ id, tab });
    }
    return { usable, left };
  }, [shown, prefs.excludedSites]);
  const view = useMemo(() => A.normalize(arrangement, usable.map((u) => u.id)), [arrangement, usable]);
  const changeScope = useCallback((s: Scope) => { setScope(s); setRan(false); }, []);
  return { scope, setScope: changeScope, usable, left, arrangement: view, setArrangement, ran, setRan, entryIdByTab: ids.current };
}
type Draft = ReturnType<typeof useLiveDraft>;

export function TabsView({ live, draft, go, spaces, restore }: { live: Live; draft: Draft; go: (h: string) => void; spaces: Workspace[]; restore: RestoreControl }) {
  const { db, demo, prefs } = useEnv();
  const { usable, left, arrangement: a, setArrangement, ran, setRan } = draft;
  const [selected, setSelected] = useState(new Set<string>());
  const [inspected, setInspected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'save' | 'pause'; ids?: string[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fellBack, setFellBack] = useState(false);
  const { run, stop, status } = useGrouping(makeGroupWorker);

  const byId = useMemo(() => new Map(usable.map((u) => [u.id, u.tab])), [usable]);
  const items = useMemo(() => {
    const seen = new Map<string, number>();
    usable.forEach((u) => seen.set(u.tab.url, (seen.get(u.tab.url) ?? 0) + 1));
    return new Map<string, RowItem>(usable.map(({ id, tab }) => [id, {
      id, title: tab.title.trim(), url: tab.url,
      badges: [...(tab.active ? [{ text: 'In front', tone: 'accent' as const }] : []), ...(tab.pinned ? [{ text: 'Pinned' }] : []), ...(tab.audible ? [{ text: 'Playing' }] : []), ...(tab.suspended ? [{ text: 'Asleep' }] : []), ...((seen.get(tab.url) ?? 0) > 1 ? [{ text: 'Duplicate', tone: 'warn' as const }] : [])],
    }]));
  }, [usable]);
  const maps = useMemo(() => {
    const at = new Map(a.groups.flatMap((g) => g.entryIds.map((i) => [i, g] as const)));
    const windows = new Map<number, MapWindow>();
    for (const { id, tab } of usable) {
      let w = windows.get(tab.windowId);
      if (!w) windows.set(tab.windowId, (w = { key: String(tab.windowId), name: tab.windowId === live.windowId ? 'This window' : `Window ${windows.size + 1}`, tabs: [] }));
      const g = at.get(id);
      w.tabs.push({ id, title: tab.title.trim() || displayUrl(tab.url), url: tab.url, color: g?.color ?? null, group: g?.id ?? null, front: tab.active });
    }
    return [...windows.values()];
  }, [usable, a.groups, live.windowId]);
  const sorting = useRef<(() => void) | null>(null);
  const latest = useRef(a); latest.current = a;
  const latestTabs = useRef(byId); latestTabs.current = byId;

  const suggest = useCallback(async () => {
    setProblem(null);
    const free = A.freeEntries(latest.current);
    const input = free.flatMap((id) => { const t = latestTabs.current.get(id); return t ? [{ id, title: t.title, url: t.url, windowSlot: t.windowId }] : []; });
    try {
      const r = await run(input, latest.current.dismissed);
      if (!r) return;
      setFellBack(r.fellBack);
      sorting.current?.();
      setArrangement(A.applySuggestions(latest.current, r.groups));
      announce(r.groups.length ? `${plural(r.groups.length, 'group')} suggested.` : 'No clear groups found.');
      void bump(db, 'suggestionsShown', r.groups.length);
    } catch (e) { setProblem((e as Error).message); }
  }, [run, setArrangement, db]);
  // First visit suggests once. After that, only the button does, so nothing moves by surprise.
  useEffect(() => { if (!ran && usable.length >= 4) { setRan(true); void suggest(); } }, [ran, usable.length, setRan, suggest]);
  useEffect(() => { setSelected((s) => (([...s].every((i) => byId.has(i))) ? s : new Set([...s].filter((i) => byId.has(i))))); }, [byId]);

  const windows = new Set(usable.map((u) => u.tab.windowId).concat(left.map((l) => l.tab.windowId))).size;
  const total = usable.length + left.length;
  const tab = inspected ? byId.get(inspected) : undefined;
  const group = inspected ? a.groups.find((g) => g.entryIds.includes(inspected)) : undefined;
  const doc = (id: string) => { const t = byId.get(id)!; return { id, title: t.title, url: t.url }; };

  return (
    <div className="split" data-inspector={!!tab}>
      <div className="page">
        <div className="title-row">
          <div className="grow"><h1>{demo ? 'Demo tabs' : 'Open tabs'}</h1><p className="quiet lead">{live.inv ? !total ? 'Nothing to sort yet' : `${plural(total, 'tab')} in ${plural(windows, 'window')}${a.groups.length ? `, sorted into ${plural(a.groups.length, 'group')}` : ''}` : live.error ? '' : 'Reading your tabs…'}</p></div>
          <Segmented label="Which tabs" value={draft.scope} onChange={draft.setScope} options={[{ value: 'window', label: 'This window' }, { value: 'all', label: 'All windows' }]} />
        </div>
        {live.error && <div className="notice bad" role="alert"><Icon name="warn" /><div className="grow">{live.error}</div><Button compact onClick={live.refresh}>Try again</Button></div>}
        <TabMap windows={maps} summary={`${plural(usable.length, 'tab')} drawn in window order. ${a.groups.map((g) => `${g.name}: ${g.entryIds.length}`).join(', ')}`} onPick={(id) => pick(id, setInspected)} />
        <div className="actions">
          <Button kind="primary" why={usable.length ? null : 'There are no web pages here to save'} onClick={() => setDialog({ kind: 'save' })}>Save {plural(usable.length, 'tab')}</Button>
          {status.phase === 'idle' ? <Button why={usable.length < 2 ? 'Grouping needs at least two tabs' : null} onClick={() => void suggest()}>Suggest groups</Button>
            : <><Button onClick={() => { stop(); announce('Stopped.'); }}>Stop</Button><span className="quiet small" role="status">{status.phase === 'reading' ? 'Reading titles on this device…' : 'Sorting…'}</span></>}
          <Button kind="plain" why={usable.length ? null : 'There are no web pages here to save'} onClick={() => setDialog({ kind: 'pause' })}>Pause this task…</Button>
        </div>
        {problem && <div className="notice bad" role="alert"><Icon name="warn" />{problem}</div>}
        {fellBack && prefs.meaning && <div className="notice"><Icon name="info" /><span>The language model couldn’t start, so these groups use shared words only.</span></div>}
        <GroupList sorting={sorting} arrangement={a} items={items} selected={selected} setSelected={setSelected} inspected={inspected} inspect={(id) => setInspected(inspected === id ? null : id)}
          commit={setArrangement} onCorrected={(n) => void bump(db, 'linksCorrected', n)} onKept={() => void bump(db, 'suggestionsKept')} onDismissed={() => void bump(db, 'suggestionsDismissed')}
          emptyText={live.inv ? <div className="empty"><Mark size={44} /><h2>No web pages open</h2><p>Open the pages for something you’re working on. They show up here on their own, sorted by task and ready to save.</p>{!demo && <p><a href="/organizer.html?demo">See it with 38 made-up tabs</a></p>}</div> : 'Tabs will appear here in a moment.'}
          selectionExtra={<Button compact kind="primary" onClick={() => setDialog({ kind: 'save', ids: [...selected] })}>Save selected</Button>} />
        {left.length > 0 && <details className="left"><summary>{plural(left.length, 'tab')} can’t be saved</summary><ul>{left.map((l) => <li key={l.tab.tabId}><span className="clip grow">{l.reason === 'sign-in-link' || l.reason === 'excluded-site' ? displayUrl(l.tab.url).split(/[/?#]/)[0] : l.tab.title || 'Untitled'}</span><span className="badge">{SKIP_TEXT[l.reason]}</span></li>)}</ul></details>}
      </div>
      {tab && inspected && <Inspector onClose={() => { const id = inspected; setInspected(null); document.querySelector<HTMLElement>(`[data-row="${id}"] .row-title`)?.focus(); }}
        item={{ id: inspected, title: tab.title.trim(), url: tab.url, tabId: tab.tabId, group: group && { name: group.name, reason: explain(doc(inspected), group.entryIds.filter((i) => byId.has(i)).map(doc)) } }} />}
      {dialog && live.windowId !== null && <SaveDialog mode={dialog.kind} count={dialog.ids?.length ?? usable.length} spaces={spaces} draft={draft} restore={restore}
        scope={dialog.ids ? { kind: 'selection', tabIds: dialog.ids.flatMap((i) => byId.get(i)?.tabId ?? []) } : draft.scope === 'all' ? { kind: 'all-windows' } : { kind: 'window', windowId: live.windowId }}
        onClose={() => setDialog(null)} onSaved={(r) => { setSelected(new Set()); toast(`Saved ${plural(r.snapshot.entries.length, 'link')} to ${r.workspace.name}. Your tabs stay open.`); }} go={go} />}
    </div>
  );
}

function SaveDialog({ mode, count, spaces, draft, scope, restore, onClose, onSaved, go }: { mode: 'save' | 'pause'; count: number; spaces: Workspace[]; draft: Draft; scope: SaveScope; restore: RestoreControl; onClose: () => void; onSaved: (r: SaveResult) => void; go: (h: string) => void }) {
  const { db, tabs, prefs } = useEnv();
  const [name, setName] = useState('');
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const lock = useRef(false);
  const save = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const r = await saveTabs(db, tabs, { scope, name, ...(into ? { into } : {}), excludedSites: prefs.excludedSites, draft: { arrangement: draft.arrangement, entryIdByTab: draft.entryIdByTab } });
      if (mode === 'pause') { setSaved(r); announce('Saved. Now choose which tabs to close, if any.'); }
      else { onSaved(r); onClose(); go(`#/w/${r.workspace.id}`); }
    } catch (e) { setError(e instanceof NothingToSave ? e.message : describeDbError(e)); }
    finally { lock.current = false; setBusy(false); }
  };
  if (saved) return <CloseReview saved={saved} restore={restore} onClose={() => { onClose(); go(`#/w/${saved.workspace.id}`); }} />;
  return (
    <Dialog title={mode === 'pause' ? 'Pause this task' : `Save ${plural(count, 'tab')}`} onClose={onClose}
      about={mode === 'pause' ? 'First TabMind saves these tabs and checks the saved copy. Then you can review which tabs to close. Nothing closes unless you tick it.' : 'Saves titles, addresses and your groups on this device. Your tabs stay open.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" why={busy ? 'Saving now' : null} onClick={() => void save()}>{busy ? 'Saving…' : mode === 'pause' ? 'Save and review' : 'Save'}</Button></>}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label className="stacked">Save to<select className="field" value={into} onChange={(e) => setInto(e.target.value)}><option value="">New workspace</option>{spaces.map((w) => <option key={w.id} value={w.id}>New version of {w.name}</option>)}</select></label>
        {!into ? <label className="stacked">Name<input className="field" name="workspace" autoComplete="off" maxLength={120} placeholder="Optional. Named from its groups if left empty" value={name} onChange={(e) => setName(e.target.value)} /></label>
          : <p className="hint">Replaces the workspace’s current links. The earlier version stays in its history.</p>}
        <button type="submit" hidden />
      </form>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
    </Dialog>
  );
}

function CloseReview({ saved, restore, onClose }: { saved: SaveResult; restore: RestoreControl; onClose: () => void }) {
  const { db, tabs, prefs } = useEnv();
  const [inv, setInv] = useState<Inventory | null>(null);
  const [ticked, setTicked] = useState(new Set<number>());
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<SavedEntry[] | null>(null);
  const load = useCallback(() => tabs.inventory().then(setInv, (e: Error) => setError(e.message)), [tabs]);
  useEffect(() => { void load(); }, [load]);
  const rows = inv ? reviewClose(inv, saved.savedTabs, prefs.excludedSites) : [];
  const open = rows.filter((r) => !r.blocked);
  const run = async () => {
    setBusy(true); setError(null);
    const r = await closeSaved(db, tabs, saved.snapshot, saved.savedTabs, [...ticked], prefs.excludedSites).catch((e: Error) => ({ ok: false as const, closed: [] as number[], message: e.message }));
    setBusy(false);
    if (r.ok) { setClosed(r.closed.map((id) => saved.savedTabs.get(id)!)); announce(`Closed ${plural(r.closed.length, 'tab')}.`); }
    else { setError(r.message); setTicked(new Set()); setSure(false); await load(); }
  };
  if (closed) return (
    <Dialog title={`Closed ${plural(closed.length, 'tab')}`} onClose={onClose} footer={<><Button onClick={async () => { const w = await tabs.currentWindowId(); onClose(); void restore.start({ workspaceId: saved.workspace.id, snapshotId: saved.snapshot.id, entries: closed, keepWindows: false, destination: w === null ? { kind: 'new' } : { kind: 'existing', windowId: w } }); }}>Reopen {plural(closed.length, 'tab')}</Button><Button kind="primary" onClick={onClose}>Go to workspace</Button></>}
      about={`All of them are saved in ${saved.workspace.name}. Reopening loads each page again from its address.`} />
  );
  const why = busy ? 'Closing now' : !ticked.size ? 'Tick at least one tab' : !sure ? 'Confirm that you have no unsaved work' : null;
  return (
    <Dialog title="Saved. Close any of these tabs?" width={600} onClose={onClose} locked={busy} closeLabel="Keep all tabs open"
      about={<>{plural(saved.snapshot.entries.length, 'link')} saved to <strong>{saved.workspace.name}</strong> and checked. Closing is optional.</>}
      footer={<><Button onClick={onClose} why={busy ? 'Closing now' : null}>Keep all open</Button><Button kind="danger" why={why} onClick={() => void run()}>{busy ? 'Closing…' : `Close ${plural(ticked.size, 'tab')}`}</Button></>}>
      <div className="notice warn"><Icon name="warn" /><span>TabMind can’t see unsaved work. Forms, drafts, sign-ins and video positions in a closed tab are lost.</span></div>
      <label className={`check ${open.length ? '' : 'off'}`}><input type="checkbox" disabled={!open.length} checked={open.length > 0 && ticked.size === open.length} onChange={(e) => setTicked(new Set(e.target.checked ? open.map((r) => r.tab.tabId) : []))} /><span>Tick all {plural(open.length, 'tab')} that can close</span></label>
      <ul className="picklist" tabIndex={0} aria-label="Saved tabs">{rows.map((r) => (
        <li key={r.tab.tabId}><label className={`check ${r.blocked ? 'off' : ''}`}><input type="checkbox" disabled={!!r.blocked} checked={ticked.has(r.tab.tabId)} onChange={() => { const s = new Set(ticked); if (!s.delete(r.tab.tabId)) s.add(r.tab.tabId); setTicked(s); }} /><span className="grow"><span className="clip" style={{ display: 'block' }}>{r.tab.title || displayUrl(r.tab.url)}</span>{r.blocked && <span className="tiny">{KEEP_TEXT[r.blocked]}</span>}</span></label></li>
      ))}</ul>
      <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>I’ve checked the ticked tabs for unsaved work</span></label>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
    </Dialog>
  );
}
