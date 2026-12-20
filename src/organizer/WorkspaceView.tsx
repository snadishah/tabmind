import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { describeDbError } from '../db/database';
import * as A from '../domain/arrangement';
import { when, whenInline } from '../domain/dates';
import { explain } from '../domain/grouping';
import type { Arrangement, Inventory, Workspace } from '../domain/model';
import { openedTabs, planRestore } from '../domain/restore';
import { displayUrl, SKIP_TEXT } from '../domain/url';
import type { SkipReason } from '../domain/model';
import { bump } from '../services/counters';
import { deleteWorkspace, dropHistory, goBackTo, history, loadWorkspace, moveLinks, patchWorkspace, removeLinks, setArrangement, undoDelete, type FullWorkspace } from '../services/workspaces';
import { announce, Button, Dialog, EditableText, IconButton, Menu, plural, tint, toast } from '../ui/bits';
import { useEnv, useLiveQuery } from '../ui/env';
import { Icon } from '../ui/icons';
import { useGrouping } from '../ui/meaning';
import type { RestoreControl } from '../ui/restoring';
import { GroupList, type RowItem } from './GroupList';
import { Inspector } from './Inspector';
import { RestoreDialog } from './RestoreDialog';
import { TabMap, type MapWindow } from '../ui/TabMap';
import { makeGroupWorker, pick } from './TabsView';
import { ExportDialog } from './Transfer';

const STATE_BADGE = { open: { text: 'Open', tone: 'good' as const }, duplicate: { text: 'Duplicate', tone: 'warn' as const }, changed: { text: 'Moved on', tone: 'warn' as const }, unsupported: { text: 'Can’t reopen', tone: 'warn' as const }, missing: null };

export function WorkspaceView({ id, live, restore, go, spaces }: { id: string; live: { inv: Inventory | null; windowId: number | null }; restore: RestoreControl; go: (h: string) => void; spaces: Workspace[] }) {
  const { db, tabs } = useEnv();
  const full = useLiveQuery(['workspaces', 'snapshots', 'arrangements'], () => loadWorkspace(db, id).then((f) => f ?? 'gone' as const, () => 'gone' as const), [db, id]);
  const [session, setSession] = useState<string | null>(null);
  useEffect(() => { void tabs.sessionId().then(setSession); }, [tabs]);
  const journals = useLiveQuery(['journals'], () => db.journals.where('workspaceId').equals(id).toArray(), [db, id]);
  const [selected, setSelected] = useState(new Set<string>());
  const [inspected, setInspected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'restore' | 'export' | 'history' | 'delete' | null>(null);
  const [onlyIds, setOnlyIds] = useState<string[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { run, stop, status } = useGrouping(makeGroupWorker);
  const f = full && full !== 'gone' ? full : null;
  const plan = useMemo(() => (f && live.inv && session ? planRestore(f.snapshot.entries, live.inv.tabs, openedTabs(journals ?? [], session)) : []), [f, live.inv, journals, session]);
  const byId = useMemo(() => new Map(f?.snapshot.entries.map((e) => [e.id, e])), [f]);
  const items = useMemo(() => {
    const st = new Map(plan.map((r) => [r.entry.id, STATE_BADGE[r.state]]));
    return new Map<string, RowItem>(f?.snapshot.entries.map((e) => { const b = st.get(e.id); return [e.id, { id: e.id, title: e.title, url: e.url, badges: [...(e.pinned ? [{ text: 'Pinned' }] : []), ...(b ? [b] : [])] }]; }));
  }, [f, plan]);
  const maps = useMemo(() => {
    const open = new Set(plan.filter((r) => r.state === 'open').map((r) => r.entry.id));
    const at = new Map(f?.arrangement.groups.flatMap((g) => g.entryIds.map((i) => [i, g] as const)));
    const windows = new Map<number, MapWindow>();
    for (const e of f?.snapshot.entries ?? []) {
      let w = windows.get(e.windowSlot);
      if (!w) windows.set(e.windowSlot, (w = { key: String(e.windowSlot), name: `Window ${windows.size + 1}`, tabs: [] }));
      const g = at.get(e.id);
      w.tabs.push({ id: e.id, title: e.title || displayUrl(e.url), url: e.url, color: g?.color ?? null, group: g?.id ?? null, missing: plan.length > 0 && !open.has(e.id) });
    }
    return [...windows.values()];
  }, [f, plan]);
  const sorting = useRef<(() => void) | null>(null);
  const commit = useCallback(async (a: Arrangement) => { try { await setArrangement(db, a); } catch (e) { setProblem(describeDbError(e)); } }, [db]);

  if (full === undefined) return <div className="page"><p className="quiet" role="status">Opening workspace…</p></div>;
  if (!f) return <div className="page"><h1>This workspace isn’t here</h1><p className="quiet lead">It was deleted, or its saved copy can’t be read. Damaged records are kept in Settings.</p><Button onClick={() => go('#/tabs')}>Go to open tabs</Button></div>;

  const { workspace: w, snapshot, arrangement: a } = f;
  const missing = plan.filter((r) => r.state === 'missing' || r.state === 'duplicate').length;
  const guard = async (fn: () => Promise<unknown>) => { setProblem(null); try { await fn(); } catch (e) { setProblem(describeDbError(e)); } };
  const suggest = () => guard(async () => {
    const input = A.freeEntries(a).flatMap((i) => { const e = byId.get(i); return e ? [{ id: i, title: e.title, url: e.url, windowSlot: e.windowSlot }] : []; });
    const r = await run(input, a.dismissed);
    if (!r) return;
    const now = await loadWorkspace(db, id);
    if (!now || now.snapshot.id !== snapshot.id) return; // the workspace changed while sorting
    const before = now.arrangement;
    sorting.current?.();
    await setArrangement(db, A.applySuggestions(before, r.groups));
    void bump(db, 'suggestionsShown', r.groups.length);
    toast(r.groups.length ? `Suggested ${plural(r.groups.length, 'group')}.` : 'No clear groups found among the loose links.', { undo: () => commit(before) });
  });
  const back = (snapId: string) => () => goBackTo(db, id, snapId);
  const removeIds = (ids: string[]) => guard(async () => { await removeLinks(db, f, ids); setSelected(new Set()); if (inspected && ids.includes(inspected)) setInspected(null); toast(`Removed ${plural(ids.length, 'link')}. Earlier versions still have ${ids.length === 1 ? 'it' : 'them'}.`, { undo: back(snapshot.id) }); });
  const sendTo = (to: Workspace, ids: string[]) => guard(async () => {
    const r = await moveLinks(db, f, to.id, ids); setSelected(new Set());
    toast(`Moved ${plural(ids.length, 'link')} to ${to.name}.`, { undo: () => db.transaction('rw', db.workspaces, db.snapshots, db.arrangements, db.damaged, async () => { await goBackTo(db, id, r.fromPrev); await goBackTo(db, to.id, r.toPrev); }) });
  });
  const archive = () => guard(async () => { await patchWorkspace(db, id, { archivedAt: Date.now() }); go('#/tabs'); toast(`Archived ${w.name}.`, { undo: () => patchWorkspace(db, id, { archivedAt: null }) }); });
  const entry = inspected ? byId.get(inspected) : undefined;
  const group = entry && a.groups.find((g) => g.entryIds.includes(entry.id));
  const others = spaces.filter((s) => s.id !== id);
  const chosen = [...selected];

  return (
    <div className="split" data-inspector={!!entry}>
      <div className="page" style={tint(w.color)}>
        <div className="title-row">
          <div className="grow">
            <h1 className="ws-title"><EditableText value={w.name} label="Workspace name" editing={renaming} setEditing={setRenaming} onSave={(name) => void guard(async () => { await patchWorkspace(db, id, { name, named: true }); toast(`Renamed to ${name}.`, { undo: () => patchWorkspace(db, id, { name: w.name, named: w.named }) }); })} /></h1>
            <p className="quiet lead">{plural(snapshot.entries.length, 'link')}, saved {whenInline(snapshot.capturedAt)}{live.inv && `, ${missing ? `${missing} not open` : 'all open now'}`}{w.archivedAt !== null && ', archived'}</p>
          </div>
          <Menu label="Workspace options" trigger={<IconButton icon="more" label="Workspace options" />} items={[
            { label: 'Rename', onSelect: () => requestAnimationFrame(() => setRenaming(true)) },
            { label: 'Versions…', icon: 'history', onSelect: () => setDialog('history') },
            { label: 'Export…', icon: 'export', onSelect: () => setDialog('export') },
            w.archivedAt === null ? { label: 'Archive', icon: 'archive', onSelect: () => void archive() } : { label: 'Move back from archive', icon: 'archive', onSelect: () => void guard(() => patchWorkspace(db, id, { archivedAt: null })) },
            'line', { label: 'Delete…', icon: 'trash', danger: true, onSelect: () => setDialog('delete') },
          ]} />
        </div>
        <TabMap windows={maps} summary={`${plural(snapshot.entries.length, 'saved link')} in window order, ${missing} not open. ${a.groups.map((g) => `${g.name}: ${g.entryIds.length}`).join(', ')}`} onPick={(i) => pick(i, setInspected)} />
        <div className="actions">
          <Button kind="primary" onClick={() => { setOnlyIds(null); setDialog('restore'); }}>{missing || !live.inv ? 'Restore missing…' : 'Restore…'}</Button>
          {status.phase === 'idle' ? <Button why={A.freeEntries(a).length < 2 ? 'Every link is already in a group you kept' : null} onClick={() => void suggest()}>Suggest groups</Button>
            : <><Button onClick={() => { stop(); announce('Stopped.'); }}>Stop</Button><span className="quiet small" role="status">{status.phase === 'reading' ? 'Reading titles on this device…' : 'Sorting…'}</span></>}
        </div>
        {problem && <div className="notice bad" role="alert"><Icon name="warn" />{problem}</div>}
        <WorkspaceNote key={w.id} w={w} />
        <GroupList sorting={sorting} arrangement={a} items={items} selected={selected} setSelected={setSelected} inspected={inspected} inspect={(i) => setInspected(inspected === i ? null : i)} commit={commit}
          onCorrected={(n) => void bump(db, 'linksCorrected', n)} onKept={() => void bump(db, 'suggestionsKept')} onDismissed={() => void bump(db, 'suggestionsDismissed')}
          selectionExtra={<>
            {others.length > 0 && <Menu label="Move to another workspace" align="start" trigger={<Button compact>Send to workspace…</Button>} items={others.map((o) => ({ label: o.name, color: o.color, onSelect: () => void sendTo(o, chosen) }))} />}
            <Button compact onClick={() => { setOnlyIds(chosen); setDialog('restore'); }}>Open selected…</Button>
            <Button compact onClick={() => void removeIds(chosen)}>Remove</Button></>} />
        {Object.keys(snapshot.skipped).length > 0 && <p className="quiet small left">Left out when saving: {Object.entries(snapshot.skipped).map(([k, n]) => `${SKIP_TEXT[k as SkipReason].toLowerCase()} (${n})`).join(', ')}.</p>}
      </div>
      {entry && <Inspector onClose={() => { setInspected(null); document.querySelector<HTMLElement>(`[data-row="${entry.id}"] .row-title`)?.focus(); }}
        item={{ id: entry.id, entryId: entry.id, title: entry.title, url: entry.url, savedAt: entry.capturedAt, tabId: live.inv?.tabs.find((t) => t.url === entry.url)?.tabId, group: group && { name: group.name, reason: explain(entry, group.entryIds.map((i) => byId.get(i)!)) },
          actions: <Button compact kind="plain" icon="trash" onClick={() => void removeIds([entry.id])}>Remove</Button> }} />}
      {dialog === 'restore' && session && <RestoreDialog full={f} only={onlyIds} plan={plan} live={live} restore={restore} journals={journals ?? []} session={session} onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog ids={[id]} name={w.name} onClose={() => setDialog(null)} />}
      {dialog === 'history' && <Versions full={f} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <Dialog title={`Delete ${w.name}?`} onClose={() => setDialog(null)} about={`Deletes ${plural(snapshot.entries.length, 'saved link')}, its notes, earlier versions and any page text only it uses. Your open tabs aren’t affected.`}
        footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button kind="danger" onClick={() => void guard(async () => { const d = await deleteWorkspace(db, id); setDialog(null); go('#/tabs'); toast(`Deleted ${w.name}.`, { undo: () => undoDelete(db, d) }); })}>Delete workspace</Button></>} />}
    </div>
  );
}

function WorkspaceNote({ w }: { w: Workspace }) {
  const { db } = useEnv();
  const [text, setText] = useState(w.note);
  const [open, setOpen] = useState(!!w.note);
  // Saves shortly after typing stops too, so closing the page doesn't lose the note.
  useEffect(() => { if (text === w.note) return; const t = setTimeout(() => void patchWorkspace(db, w.id, { note: text }).catch(() => undefined), 400); return () => clearTimeout(t); }, [db, text, w.id, w.note]);
  if (!open) return <div><Button kind="plain" compact className="add-note" onClick={() => setOpen(true)}>Add a note about where you left off</Button></div>;
  return <textarea className="field ws-note" autoFocus={!w.note} aria-label="Workspace note" rows={2} maxLength={4000} placeholder="Where did you leave off?" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== w.note) void patchWorkspace(db, w.id, { note: text }).then(() => announce('Note saved.'), (e) => toast(describeDbError(e))); if (!text) setOpen(false); }} />;
}

const ORIGIN = { capture: 'Saved from tabs', edit: 'Links changed', import: 'Imported', rollback: 'Went back to an earlier version' };
function Versions({ full, onClose }: { full: FullWorkspace; onClose: () => void }) {
  const { db } = useEnv();
  const list = useLiveQuery(['workspaces', 'snapshots'], () => history(db, full.workspace.id), [db, full.workspace.id]);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const current = full.snapshot.id;
  return (
    <Dialog title="Versions" width={540} onClose={onClose} about="Every save and every change to the links keeps the version before it."
      footer={list && list.length > 1 ? asking ? <><span className="grow small">Delete {plural(list.length - 1, 'earlier version')} for good?</span><Button compact onClick={() => setAsking(false)}>Cancel</Button><Button compact kind="danger" onClick={() => void dropHistory(db, full.workspace.id).then((n) => { setAsking(false); announce(`Deleted ${plural(n, 'earlier version')}.`); }, (e) => setError(describeDbError(e)))}>Delete earlier versions</Button></> : <Button compact kind="plain" onClick={() => setAsking(true)}>Delete earlier versions…</Button> : undefined}>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
      <ul className="plain-list">{list?.map((s) => (
        <li key={s.id}><span className="grow"><strong>{when(s.capturedAt)}</strong><br /><span className="quiet small">{ORIGIN[s.origin]}, {plural(s.entries.length, 'link')}</span></span>
          {s.id === current ? <span className="badge accent">Current</span> : <Button compact aria-label={`Go back to version from ${when(s.capturedAt)}`} onClick={() => void goBackTo(db, full.workspace.id, s.id).then(() => { onClose(); toast('Went back to that version.', { undo: () => goBackTo(db, full.workspace.id, current) }); }, (e) => setError(describeDbError(e)))}>Go back to this</Button>}</li>
      ))}</ul>
    </Dialog>
  );
}
