import { useEffect, useMemo, useRef, useState } from 'react';
import type { Inventory, RestoreJournal } from '../domain/model';
import { openedTabs, planRestore, unresolved, type CopyRule, type PlanRow, type RestoreState } from '../domain/restore';
import { displayUrl } from '../domain/url';
import type { FullWorkspace } from '../services/workspaces';
import { Button, Dialog, plural } from '../ui/bits';
import { Icon } from '../ui/icons';
import type { RestoreControl } from '../ui/restoring';

const TEXT: Record<RestoreState, { label: string; tone: string }> = {
  missing: { label: 'Missing', tone: 'accent' }, open: { label: 'Already open', tone: 'good' }, duplicate: { label: 'Second copy', tone: 'warn' },
  changed: { label: 'Moved on', tone: 'warn' }, unsupported: { label: 'Can’t reopen', tone: '' },
};

export function RestoreDialog({ full, only, live, restore, journals, session, onClose }: { full: FullWorkspace; only: string[] | null; plan: PlanRow[]; live: { inv: Inventory | null; windowId: number | null }; restore: RestoreControl; journals: RestoreJournal[]; session: string; onClose: () => void }) {
  const [rule, setRule] = useState<CopyRule>('every-copy');
  const [dest, setDest] = useState('new');
  const [picks, setPicks] = useState(new Map<string, boolean>());
  const [mine, setMine] = useState(false);
  const { run } = restore;
  const counted = useRef({ open: 0 });
  useEffect(() => { if (!restore.run.running) restore.clear(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { watching } = restore;
  useEffect(() => { if (!mine) return; watching.current = true; return () => { watching.current = false; }; }, [mine, watching]);

  const rows = useMemo(() => {
    const all = live.inv ? planRestore(full.snapshot.entries, live.inv.tabs, openedTabs(journals, session), rule) : [];
    return only ? all.filter((r) => only.includes(r.entry.id)) : all;
  }, [live.inv, full, journals, session, rule, only]);
  const chosen = rows.filter((r) => r.selectable && (picks.get(r.entry.id) ?? r.selected));
  const n = (s: RestoreState) => rows.filter((r) => r.state === s).length;
  const windows = live.inv?.windows.filter((w) => w.normal && !w.private) ?? [];
  const slots = new Set(chosen.map((r) => r.entry.windowSlot)).size;

  if (mine && (run.running || run.journal || run.error)) {
    const j = run.journal;
    const opened = j?.ops.filter((o) => o.state === 'created').length ?? 0;
    const failed = j?.ops.filter((o) => o.state === 'failed') ?? [];
    const rest = j ? unresolved(j).length : 0;
    return (
      <Dialog title={run.running ? 'Opening links' : run.error ? 'Restore stopped' : j?.status === 'finished' && !failed.length ? 'Restored' : 'Partly restored'} width={640} sticky={run.running} onClose={onClose}
        footer={run.running ? <Button onClick={(e) => { if (e.detail < 2) restore.stop(); /* not the second half of a double click */ }}>Stop</Button> : <>{j && rest > 0 && <Button onClick={() => void restore.resume(j.id)}>Try the other {rest}</Button>}<Button kind="primary" onClick={onClose}>Done</Button></>}>
        <p className="num big" role="status">{run.running ? `${opened} of ${j?.ops.length ?? chosen.length} opened` : `Opened ${plural(opened, 'link')}.`}</p>
        {run.running && j && <progress max={j.ops.length} value={opened} aria-label="Links opened" />}
        {!run.running && <ul className="bullets small num">
          {counted.current.open > 0 && <li>{plural(counted.current.open, 'link')} already open, left alone</li>}
          {rest - failed.length > 0 && <li>{plural(rest - failed.length, 'link')} not started</li>}
          {failed.map((o) => <li key={o.id}>{o.title || displayUrl(o.url)}: {o.error}</li>)}
        </ul>}
        {run.error && <div className="notice bad" role="alert"><Icon name="warn" />{run.error}</div>}
      </Dialog>
    );
  }
  const why = run.running ? 'Another restore is running' : !live.inv ? 'Reading your tabs' : !chosen.length ? 'Nothing is ticked' : null;
  const begin = () => {
    counted.current.open = n('open'); setMine(true);
    void restore.start({ workspaceId: full.workspace.id, snapshotId: full.snapshot.id, entries: chosen.map((r) => r.entry), keepWindows: dest === 'new', destination: dest === 'new' ? { kind: 'new' } : { kind: 'existing', windowId: Number(dest) } });
  };
  return (
    <Dialog title={only ? `Open ${plural(only.length, 'selected link')}` : `Restore ${full.workspace.name}`} width={640} onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" why={why} onClick={begin}>Open {plural(chosen.length, 'link')}</Button></>}
      about={<span>{[[n('missing'), 'missing'], [n('open'), 'already open'], [n('duplicate'), 'second copies'], [n('changed'), 'moved on'], [n('unsupported'), 'can’t reopen']].filter(([c]) => c).map(([c, t]) => `${c} ${t}`).join(', ')}.{chosen.length === 0 && n('open') === rows.length && ' There is nothing to restore.'}</span>}>
      <div className="options">
        <label className="stacked">Open in<select className="field" value={dest} onChange={(e) => setDest(e.target.value)}><option value="new">{slots > 1 ? `${slots} new windows, as saved` : 'A new window'}</option>{windows.map((w, i) => <option key={w.windowId} value={w.windowId}>{w.windowId === live.windowId ? 'This window' : `Window ${i + 1}, ${plural(live.inv!.tabs.filter((t) => t.windowId === w.windowId).length, 'tab')}`}</option>)}</select></label>
        <label className="stacked">Saved more than once<select className="field" value={rule} onChange={(e) => { setRule(e.target.value as CopyRule); setPicks(new Map()); }}><option value="every-copy">Open every missing copy</option><option value="one-of-each">Open one of each</option></select></label>
      </div>
      <ul className="picklist" tabIndex={0} aria-label="Links to open">{rows.map((r) => (
        <li key={r.entry.id}><label className={`check ${r.selectable ? '' : 'off'}`}>
          <input type="checkbox" disabled={!r.selectable} checked={r.selectable && (picks.get(r.entry.id) ?? r.selected)} onChange={(e) => setPicks(new Map(picks).set(r.entry.id, e.target.checked))} />
          <span className="grow"><span className="clip" style={{ display: 'block' }}>{r.entry.title || displayUrl(r.entry.url)}</span><span className="quiet tiny clip" style={{ display: 'block' }}>{r.nowAt ? `That tab now shows ${displayUrl(r.nowAt)}` : displayUrl(r.entry.url)}</span></span>
          <span className={`badge ${TEXT[r.state].tone}`}>{TEXT[r.state].label}</span></label></li>
      ))}</ul>
      <p className="quiet small">Pages load again from their addresses. Form entries, sign-ins, unsaved work and video positions don’t come back.</p>
    </Dialog>
  );
}
