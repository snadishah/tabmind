import { useEffect, useRef, useState } from 'react';
import { describeDbError } from '../db/database';
import { exportWorkspaces, previewImport, runImport, type ImportPreview } from '../services/transfer';
import { Button, Dialog, plural, toast } from '../ui/bits';
import { useEnv } from '../ui/env';
import { downloadText, fileStamp } from '../ui/files';
import { Icon } from '../ui/icons';

export function ExportDialog({ ids, name, onClose }: { ids?: string[]; name?: string; onClose: () => void }) {
  const { db } = useEnv();
  const [full, setFull] = useState(false);
  const [notes, setNotes] = useState(false);
  const [info, setInfo] = useState<{ links: number; spaces: number; shortened: number; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = ids?.join();
  useEffect(() => {
    let on = true;
    exportWorkspaces(db, { ...(key ? { ids: key.split(',') } : {}), fullAddresses: full, notes }).then(
      ({ file, shortened }) => { if (on) setInfo({ links: file.workspaces.reduce((n, w) => n + w.links.length, 0), spaces: file.workspaces.length, shortened, text: JSON.stringify(file, null, 2) }); },
      (e) => { if (on) setError(describeDbError(e)); });
    return () => { on = false; };
  }, [db, key, full, notes]);
  return (
    <Dialog title={name ? `Export ${name}` : 'Export all workspaces'} onClose={onClose} about="Creates a JSON file with titles, addresses and group names. Saved page text, earlier versions and usage counts are never included."
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" icon="export" why={!info ? 'Preparing the file' : !info.spaces ? 'There is nothing to export yet' : null} onClick={() => { downloadText(`tabmind-${fileStamp()}.json`, info!.text); toast('Export file created.'); onClose(); }}>Export {info ? plural(info.links, 'link') : ''}</Button></>}>
      <div>
        <label className="check"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /><span>Include my notes</span></label>
        <label className="check"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /><span>Keep full addresses<br /><span className="hint">Some addresses contain keys or emails. Only turn this on for a file you’ll keep to yourself.</span></span></label>
      </div>
      {info && !full && info.shortened > 0 && <div className="notice"><Icon name="info" />{plural(info.shortened, 'address', 'addresses')} will lose private parts, so {info.shortened === 1 ? 'that link' : 'those links'} may open differently.</div>}
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
    </Dialog>
  );
}

export function ImportDialog({ onClose, go }: { onClose: () => void; go: (h: string) => void }) {
  const { db } = useEnv();
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [picks, setPicks] = useState(new Set<number>());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const read = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setPreview(null);
    try { const p = await previewImport(db, await f.text()); setPreview(p); setPicks(new Set(p.workspaces.flatMap((w, i) => (w.duplicate === null && w.count ? [i] : [])))); }
    catch (e) { setError(describeDbError(e)); }
    if (input.current) input.current.value = '';
  };
  const run = async () => {
    if (!preview || busy) return;
    setBusy(true);
    try { const made = await runImport(db, preview.workspaces.filter((_, i) => picks.has(i))); onClose(); go(`#/w/${made[0]!.id}`); toast(`Imported ${plural(made.length, 'workspace')}.`); }
    catch (e) { setError(describeDbError(e)); setBusy(false); }
  };
  return (
    <Dialog title="Import workspaces" width={540} onClose={onClose} about="Choose a JSON file that TabMind exported. You’ll see what’s inside before anything is added, and no tabs are opened."
      footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" why={!preview ? 'Choose a file first' : !picks.size ? 'Tick at least one workspace' : busy ? 'Importing' : null} onClick={() => void run()}>Import {picks.size ? plural(picks.size, 'workspace') : ''}</Button></>}>
      <label className="stacked">Export file<input ref={input} type="file" accept="application/json,.json" className="field" onChange={(e) => void read(e.target.files?.[0])} /></label>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
      {preview && <ul className="picklist" tabIndex={0} aria-label="Workspaces in this file">{preview.workspaces.map((w, i) => (
        <li key={i}><label className={`check ${w.count ? '' : 'off'}`}><input type="checkbox" disabled={!w.count} checked={picks.has(i)} onChange={() => { const s = new Set(picks); if (!s.delete(i)) s.add(i); setPicks(s); }} />
          <span className="grow"><span className="clip" style={{ display: 'block' }}>{w.name}</span><span className="quiet tiny num">{plural(w.count, 'link')}{w.skipped > 0 && `, ${w.skipped} left out because they can’t be reopened safely`}</span></span>
          {w.duplicate !== null && <span className="badge warn">Already here</span>}</label></li>
      ))}</ul>}
    </Dialog>
  );
}
