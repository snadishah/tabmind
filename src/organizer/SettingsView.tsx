import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { describeDbError } from '../db/database';
import { normalizeSite } from '../domain/url';
import { MODEL_ID } from '../ml/protocol';
import { COUNTERS, exportCounters, readCounters, resetCounters, type CounterName } from '../services/counters';
import { purgeSite } from '../services/excerpts';
import { clearEverything } from '../services/workspaces';
import { Button, Dialog, IconButton, plural, Segmented, toast } from '../ui/bits';
import { useEnv, useLiveQuery } from '../ui/env';
import { downloadText, fileStamp } from '../ui/files';
import { Icon } from '../ui/icons';
import { useEncoderState, type useIndexer } from '../ui/meaning';
import { ExportDialog } from './Transfer';

const Section = ({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) => <section className="set"><div><h2>{title}</h2>{about && <p className="quiet small">{about}</p>}</div><div className="stack">{children}</div></section>;
const size = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(1)} MB`);

export function SettingsView({ indexer, openImport }: { indexer: ReturnType<typeof useIndexer>; openImport: () => void }) {
  const { db, tabs, prefs, setPrefs, encoder, demo } = useEnv();
  const state = useEncoderState();
  const [dialog, setDialog] = useState<'export' | 'clear' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sites, setSites] = useState<string[]>([]);
  const [readable, setReadable] = useState<boolean | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const counts = useLiveQuery(['workspaces', 'snapshots', 'excerpts', 'vectors', 'notes', 'damaged', 'counters'], async () => ({
    spaces: await db.workspaces.count(), versions: await db.snapshots.count(), texts: await db.excerpts.count(), vectors: await db.vectors.count(), notes: await db.notes.count(), damaged: await db.damaged.count(), uses: await readCounters(db),
  }), [db]);
  const loadAccess = useCallback(() => { void tabs.siteAccess().then(setSites); void tabs.canReadTabs().then(setReadable); }, [tabs]);
  useEffect(loadAccess, [loadAccess]);
  useEffect(() => { void navigator.storage.estimate().then((e) => setUsed(e.usage ?? null), () => undefined); }, [counts]);

  return (
    <div className="page settings">
      <h1>Settings</h1>
      <p className="quiet lead">Everything TabMind keeps is on this device. It has no account, no server and sends nothing.</p>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
      <Section title="Appearance">
        <div className="set-line"><span className="grow">Theme</span><Segmented label="Theme" value={prefs.theme} onChange={(theme) => void setPrefs({ theme })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div>
        <div className="set-line"><span className="grow">List spacing</span><Segmented label="List spacing" value={prefs.density} onChange={(density) => void setPrefs({ density })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'dense', label: 'Dense' }]} /></div>
      </Section>
      <Section title="Sites never saved" about="Tabs from these sites, and anything under them, are left out of saves, groups and search of open tabs.">
        <SiteList label="Site to leave out" list={prefs.excludedSites} onChange={(excludedSites) => setPrefs({ excludedSites })} />
      </Section>
      <Section title="Match by meaning" about="A small language model packaged with TabMind compares titles, so a search can find a page that uses different words. It runs on this device.">
        <label className="check"><input type="checkbox" checked={prefs.meaning} onChange={(e) => void setPrefs({ meaning: e.target.checked })} /><span>Use the language model<br /><span className="hint">Off means grouping and search use shared words only.</span></span></label>
        <label className={`check ${prefs.meaning ? '' : 'off'}`}><input type="checkbox" disabled={!prefs.meaning} checked={prefs.gpu} onChange={(e) => { void setPrefs({ gpu: e.target.checked }); encoder?.dispose(); }} /><span>Try the graphics processor<br /><span className="hint">Experimental. Falls back to the main processor if it isn’t available.</span></span></label>
        {prefs.meaning && <div className="notice" role="status"><Icon name="info" /><span className="grow">
          {state.status === 'ready' ? `Loaded in ${(state.ms / 1000).toFixed(1)} s on the ${state.device === 'webgpu' ? 'graphics' : 'main'} processor.` : state.status === 'loading' ? 'Loading the model…' : state.status === 'failed' ? `The model couldn’t start: ${state.message}` : 'Loads the first time it’s needed.'}
          {indexer.progress ? ` Preparing ${indexer.progress.done} of ${indexer.progress.total} saved titles.` : indexer.missing > 0 ? ` ${plural(indexer.missing, 'saved title')} not prepared yet.` : ''}</span>
          {indexer.progress ? <Button compact onClick={indexer.stop}>Stop</Button> : indexer.paused && indexer.missing > 0 ? <Button compact onClick={indexer.resume}>Continue</Button>
            : state.status === 'idle' || state.status === 'failed' ? <Button compact onClick={() => { if (state.status === 'failed') encoder?.dispose(); void encoder?.load().catch(() => undefined); }}>{state.status === 'failed' ? 'Try again' : 'Load now'}</Button> : null}</div>}
      </Section>
      <Section title="Saved page text" about="Only pages where you chose Save page text. Forms and editable areas are never read.">
        <div className="set-line"><label className="grow" htmlFor="keep">Delete automatically</label><select id="keep" className="field" value={prefs.keepTextDays ?? 'never'} onChange={(e) => void setPrefs({ keepTextDays: e.target.value === 'never' ? null : (Number(e.target.value) as 7 | 30 | 90) })}><option value="7">After 7 days</option><option value="30">After 30 days</option><option value="90">After 90 days</option><option value="never">Never</option></select></div>
        <p className="hint">Applies to text you save from now on.</p>
        <h3>Sites whose text is never kept</h3>
        <SiteList label="Site whose text is never kept" list={prefs.noTextSites} onChange={async (noTextSites) => { const added = noTextSites.filter((s) => !prefs.noTextSites.includes(s)); await setPrefs({ noTextSites }); let n = 0; for (const s of added) n += await purgeSite(db, s); if (n) toast(`Deleted ${plural(n, 'saved text')} from that site.`); }} />
        <div className="set-line"><span className="grow">{plural(counts?.texts ?? 0, 'page')} with saved text</span><Button compact why={counts?.texts ? null : 'No page text is saved'} onClick={async () => { const all = await db.excerpts.toArray(); await db.excerpts.clear(); toast(`Deleted text from ${plural(all.length, 'page')}.`, { undo: () => db.excerpts.bulkPut(all) }); }}>Delete all page text</Button></div>
      </Section>
      <Section title="Permissions" about="What the browser lets TabMind do, and why.">
        <ul className="plain-list">
          <li><span className="grow"><strong>Read tab titles and addresses</strong><br /><span className="quiet small">Needed to save, group and restore. Private windows are off limits.</span></span><span className={`badge ${readable ? 'good' : 'bad'}`}>{readable ? 'On' : readable === null ? 'Checking' : 'Off'}</span></li>
          <li><span className="grow"><strong>Store data on this device</strong><br /><span className="quiet small">Keeps your workspaces and settings.</span></span><span className="badge good">On</span></li>
          <li><span className="grow"><strong>Read the page in front when you ask</strong><br /><span className="quiet small">Used only by Save page text.</span></span><span className="badge good">On request</span></li>
          {sites.map((s) => <li key={s}><span className="grow clip">Read pages on {s}</span><Button compact aria-label={`Remove access to ${s}`} onClick={() => void tabs.dropSiteAccess(s).then(loadAccess)}>Remove access</Button></li>)}
        </ul>
        {!sites.length && <p className="hint">No site has given TabMind lasting access.</p>}
      </Section>
      <Section title="Your data">
        <p>{plural(counts?.spaces ?? 0, 'workspace')}, {plural(counts?.versions ?? 0, 'version')}, {plural(counts?.notes ?? 0, 'note')}, {plural(counts?.vectors ?? 0, 'prepared title')}{used !== null && `. About ${size(used)} in use`}.</p>
        <div className="line"><Button icon="export" why={counts?.spaces ? null : 'There is nothing to export yet'} onClick={() => setDialog('export')}>Export all…</Button><Button icon="import" onClick={openImport}>Import…</Button></div>
        {!!counts?.damaged && <div className="notice warn"><Icon name="warn" /><span className="grow">{plural(counts.damaged, 'saved record')} couldn’t be read and {counts.damaged === 1 ? 'was' : 'were'} set aside.</span><Button compact onClick={async () => downloadText(`tabmind-damaged-${fileStamp()}.json`, JSON.stringify(await db.damaged.toArray(), null, 2))}>Download</Button><Button compact onClick={async () => { const all = await db.damaged.toArray(); await db.damaged.clear(); toast('Deleted the damaged records.', { undo: () => db.damaged.bulkPut(all) }); }}>Delete</Button></div>}
        <Button kind="danger" icon="trash" onClick={() => setDialog('clear')} style={{ alignSelf: 'start' }}>Delete all {demo ? 'demo ' : ''}data…</Button>
      </Section>
      <Section title="Usage counts" about="Plain totals kept only here. They hold no titles, addresses or dates.">
        <dl className="counts num">{(Object.keys(COUNTERS) as CounterName[]).map((k) => <div key={k}><dt>{COUNTERS[k]}</dt><dd>{counts?.uses[k] ?? 0}</dd></div>)}</dl>
        <div className="line"><Button compact onClick={async () => downloadText(`tabmind-counts-${fileStamp()}.json`, await exportCounters(db))}>Export counts</Button><Button compact onClick={async () => { const all = await db.counters.toArray(); await resetCounters(db); toast('Reset usage counts.', { undo: () => db.counters.bulkPut(all) }); }}>Reset counts</Button></div>
      </Section>
      <Section title="About"><p className="small quiet">TabMind {__VERSION__}. Uses {MODEL_ID} (Apache 2.0), Transformers.js and ONNX Runtime. <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer">Third-party notices</a></p></Section>
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'clear' && <ClearDialog demo={demo} onClose={() => setDialog(null)} run={async () => { try { indexer.stop(); await clearEverything(db); setDialog(null); indexer.resume(); toast('Deleted all TabMind data. Your tabs weren’t touched.'); } catch (e) { setDialog(null); setError(describeDbError(e)); } }} />}
    </div>
  );
}

function ClearDialog({ demo, onClose, run }: { demo: boolean; onClose: () => void; run: () => Promise<void> }) {
  const [sure, setSure] = useState(false);
  return <Dialog title={demo ? 'Delete all demo data?' : 'Delete all TabMind data?'} onClose={onClose} about="Deletes every workspace, version, note, page text, prepared title, restore record and usage count. This can’t be undone. Your open tabs and settings stay as they are."
    footer={<><Button onClick={onClose}>Cancel</Button><Button kind="danger" why={sure ? null : 'Tick the box to confirm'} onClick={() => void run()}>Delete all data</Button></>}><label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span>Delete everything for good</span></label></Dialog>;
}

function SiteList({ label, list, onChange }: { label: string; list: string[]; onChange: (l: string[]) => Promise<unknown> }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    const site = normalizeSite(text);
    if (!site) { setError('Enter a site such as bank.example.'); return; }
    if (list.includes(site)) { setError(`${site} is already on the list.`); return; }
    await onChange([...list, site].sort()); setText(''); setError(null);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <form className="line" noValidate onSubmit={(e) => { e.preventDefault(); void add(); }}><input className="field grow" name="site" autoComplete="off" spellCheck={false} aria-label={label} aria-invalid={!!error} placeholder="bank.example…" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} /><Button type="submit">Add site</Button></form>
      {error && <p className="small error" role="alert">{error}</p>}
      {list.length > 0 && <ul className="chips">{list.map((s) => <li key={s}>{s}<IconButton icon="close" label={`Remove ${s}`} onClick={() => void onChange(list.filter((x) => x !== s))} /></li>)}</ul>}
    </div>
  );
}
