import { useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { describeDbError } from '../../db/database';
import { when } from '../../domain/dates';
import type { LiveTab } from '../../domain/model';
import { buildIndex, highlight, searchWords, splitByOwnMatch, type Hit } from '../../domain/search';
import { displayUrl, hostOf, skipReason } from '../../domain/url';
import { PENDING_QUERY, type Message } from '../../platform/messages';
import { excerptBlock, saveExcerpt } from '../../services/excerpts';
import { NothingToSave, saveTabs, type SaveResult } from '../../services/save';
import { collectDocs, type FoundDoc } from '../../services/docs';
import { listWorkspaces } from '../../services/workspaces';
import { Button, Dialog, IconButton, Marked, Monogram, plural, tint, Toasts, announce } from '../../ui/bits';
import { EnvProvider, makeEnv, useEnv, useInventory, useLiveQuery, usePrefs } from '../../ui/env';
import { Icon, Mark } from '../../ui/icons';
import { TabMap } from '../../ui/TabMap';

const base = makeEnv(false, null, null, () => false);

export function Popup() {
  const [prefs, setPrefs] = usePrefs();
  const env = useMemo(() => prefs && { ...base, prefs, setPrefs }, [prefs, setPrefs]);
  return env ? <EnvProvider value={env}><Home /><Toasts /></EnvProvider> : null;
}

async function open(m: Omit<Message, 'type'>, query?: string) {
  if (query) await browser.storage.session.set({ [PENDING_QUERY]: query });
  await browser.runtime.sendMessage({ type: 'open-organizer', ...m } satisfies Message);
  window.close();
}

function Home() {
  const { db, tabs, prefs } = useEnv();
  const { inv, windowId, error, refresh } = useInventory(tabs);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const spaces = useLiveQuery(['workspaces'], () => listWorkspaces(db), [db]);
  const last = useLiveQuery(['workspaces', 'snapshots', 'arrangements'], async () => {
    const w = (await listWorkspaces(db)).find((x) => x.archivedAt === null);
    if (!w) return null;
    const [s, a] = await Promise.all([db.snapshots.get(w.currentSnapshotId), db.arrangements.get(w.currentSnapshotId)]);
    return { w, entries: s?.entries ?? [], at: new Map(a?.groups.flatMap((g) => g.entryIds.map((i) => [i, g] as const))) };
  }, [db]);
  const docs = useLiveQuery(['workspaces', 'snapshots', 'notes', 'excerpts'], () => collectDocs(db, inv?.tabs ?? [], prefs.excludedSites), [db, inv, prefs.excludedSites]);
  const index = useMemo(() => buildIndex(docs ?? []), [docs]);
  const found = useMemo(() => splitByOwnMatch<FoundDoc>(query.trim() ? searchWords(index, query) : [], (d) => d.workspaceId), [index, query]);
  const hits = found.links.slice(0, 8);
  const named = found.workspaces.flatMap((id) => spaces?.find((w) => w.id === id) ?? []).slice(0, 3);

  const here = inv?.tabs.filter((t) => t.windowId === windowId) ?? [];
  const canSave = here.filter((t) => !skipReason(t, prefs.excludedSites)).length;
  const openNow = useMemo(() => new Set(inv?.tabs.map((t) => t.url)), [inv]);
  const active = here.find((t) => t.active);

  const save = async () => {
    if (busy.current || windowId === null) return;
    busy.current = true; setSaving(true); setProblem(null);
    try { const r = await saveTabs(db, tabs, { scope: { kind: 'window', windowId }, excludedSites: prefs.excludedSites }); setSaved(r); announce(`Saved ${plural(r.snapshot.entries.length, 'link')}. Your tabs stay open.`); }
    catch (e) { const m = e instanceof NothingToSave ? e.message : describeDbError(e); setProblem(m); announce(m); }
    finally { busy.current = false; setSaving(false); }
  };
  const go = async (h: Hit) => {
    if (h.doc.kind === 'live') { try { await tabs.focusTab(Number(h.doc.id.slice(5))); window.close(); } catch { refresh(); setProblem('That tab was just closed.'); } return; }
    const w = h.doc.id.split('/')[0]!;
    await open({ route: `#/w/${w}` }, query);
  };

  return (
    <main className="pop" tabIndex={-1}>
      <header className="pop-head">
        <Mark size={28} />
        <h1 className="sr">TabMind</h1>
        <div className="pop-search">
          <Icon name="search" size={18} />
          <input ref={input} className="field" type="search" name="q" autoComplete="off" spellCheck={false} aria-label="Search saved links and open tabs" placeholder="Search saved links and open tabs…" value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } if (e.key === 'Enter' && query.trim()) void open({}, query.trim()); if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLButtonElement>('.hit')?.focus(); } }} />
        </div>
      </header>
      {query.trim() ? (
        <>
          <div className="hits" onKeyDown={(e) => {
            const list = [...document.querySelectorAll<HTMLButtonElement>('.hit')]; const i = list.indexOf(document.activeElement as HTMLButtonElement);
            if (e.key === 'ArrowDown') { e.preventDefault(); list[Math.min(i + 1, list.length - 1)]?.focus(); }
            if (e.key === 'ArrowUp') { e.preventDefault(); if (i <= 0) input.current?.focus(); else list[i - 1]?.focus(); }
          }}>
            {named.map((w) => (
              <button key={w.id} type="button" className="hit" style={tint(w.color)} onClick={() => void open({ route: `#/w/${w.id}` })}>
                <span className="hit-folder"><Icon name="tabs" size={16} /></span>
                <span className="grow"><span className="t clip" dir="auto"><Marked parts={highlight(w.name, query)} /></span><span className="quiet tiny">Workspace</span></span>
              </button>
            ))}
            {hits.map((h) => (
              <button key={h.doc.id} type="button" className="hit" onClick={() => void go(h)}>
                <Monogram url={h.doc.url} title={h.doc.title} />
                <span className="grow"><span className="t clip"><Marked parts={highlight(h.doc.title || displayUrl(h.doc.url), query)} /></span><span className="quiet tiny clip" style={{ display: 'block' }}>{h.doc.kind === 'live' ? `Open tab on ${hostOf(h.doc.url)}` : `${h.doc.workspace}, ${hostOf(h.doc.url)}`}</span></span>
              </button>
            ))}
            {!hits.length && !named.length && docs && <p className="quiet small" style={{ padding: 8 }}>No page shares a word with this. The organizer can also match by meaning.</p>}
          </div>
          <footer className="pop-foot"><Button kind="plain" compact icon="search" onClick={() => void open({}, query.trim())}>Search in organizer</Button></footer>
        </>
      ) : (
        <>
          <div className="pop-main">
            <div className="pop-now"><strong className="num">{inv ? plural(here.length, 'tab') : 'Reading tabs…'}</strong><span className="quiet small">{inv && `in this window, ${inv.tabs.length} in all`}</span></div>
            {here.length > 0 && <TabMap summary={`${plural(here.length, 'tab')} in this window`} windows={[{ key: 'here', name: 'This window', tabs: here.map((t) => ({ id: String(t.tabId), title: t.title, url: t.url, color: saved ? saved.workspace.color : null, group: null, front: t.active })) }]} onPick={(id) => void tabs.focusTab(Number(id)).then(() => window.close(), () => { refresh(); setProblem('That tab was just closed.'); })} />}
            {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
            {problem && <div className="notice bad"><Icon name="warn" />{problem}</div>}
            {saved ? (
              <div className="stack">
                <div className="notice good"><Icon name="check" /><div><strong>Saved {plural(saved.snapshot.entries.length, 'link')}</strong><br />Your tabs stay open.{saved.skipped.length > 0 && ` ${plural(saved.skipped.length, 'tab')} left out, such as browser or excluded pages.`}</div></div>
                <Button kind="primary" onClick={() => void open({ route: `#/w/${saved.workspace.id}` })}>Open this workspace</Button>
              </div>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                <Button kind="primary" onClick={() => void save()} why={saving ? 'Saving now' : inv && !canSave ? 'This window has no web pages to save' : !inv ? 'Tabs are not readable yet' : null}>{saving ? 'Saving…' : 'Save current window'}</Button>
                <p className="quiet tiny">Saves titles and addresses on this device. Tabs stay open.</p>
              </div>
            )}
            {last ? (
              <button type="button" className="pop-last" style={tint(last.w.color)} onClick={() => void open({ route: `#/w/${last.w.id}` })}>
                <span className="tab clip">Last workspace</span>
                <span className="sheet"><span className="grow"><strong className="clip" dir="auto">{last.w.name}</strong><span className="quiet small num">{plural(last.entries.length, 'link')}, {when(last.w.updatedAt)}</span></span><Icon name="play" /></span>
                <span className="last-tabs" aria-hidden="true">{last.entries.slice(0, 26).map((e) => { const g = last.at.get(e.id); return <i key={e.id} className={`tile ${g ? '' : 'plain'} ${openNow.has(e.url) ? '' : 'missing'}`} style={g && tint(g.color)} />; })}</span>
              </button>
            ) : spaces && !saved && (
              <div className="notice"><Icon name="demo" /><div>New here? See 38 made-up tabs sorted into tasks. Your own tabs aren’t used.<br /><Button compact style={{ marginTop: 8 }} onClick={() => void open({ demo: true })}>Try the demo</Button></div></div>
            )}
          </div>
          <footer className="pop-foot">
            <Button kind="plain" compact icon="tabs" onClick={() => void open({ route: '#/tabs' })}>Review groups</Button>
            {active && <Button kind="plain" compact icon="import" why={excerptBlock(active.url, { ...prefs, keepDays: prefs.keepTextDays })} onClick={() => setReading(true)}>Save page text</Button>}
            <IconButton icon="settings" label="Settings" onClick={() => void open({ route: '#/settings' })} />
          </footer>
        </>
      )}
      {reading && active && <PageText tab={active} onClose={() => setReading(false)} />}
    </main>
  );
}

function PageText({ tab, onClose }: { tab: LiveTab; onClose: () => void }) {
  const { db, tabs, prefs } = useEnv();
  const [state, set] = useState<{ busy?: boolean; error?: string; done?: number }>({});
  const run = async () => {
    set({ busy: true });
    try { const x = await saveExcerpt(db, tabs, tab.tabId, tab.url, { ...prefs, keepDays: prefs.keepTextDays }); set({ done: x.text.length }); }
    catch (e) { set({ error: /Cannot access|permission|Missing host/i.test((e as Error).message) ? 'The browser didn’t allow reading this page. Click the TabMind button while the page is in front, then try again.' : describeDbError(e) }); }
  };
  return (
    <Dialog title="Save page text" onClose={onClose} width={344} footer={state.done ? <Button kind="primary" compact onClick={onClose}>Done</Button> : <Button kind="primary" compact why={state.busy ? 'Reading the page' : null} onClick={() => void run()}>{state.busy ? 'Reading…' : 'Save text'}</Button>}
      about={state.done ? undefined : <>Keeps up to 8,000 characters of visible text from <strong>{hostOf(tab.url)}</strong> for search. Forms, fields and editable areas are left out. {prefs.keepTextDays ? `Deleted after ${prefs.keepTextDays} days.` : 'Kept until you delete it.'}</>}>
      {state.done && <div className="notice good" role="status"><Icon name="check" />Saved {plural(state.done, 'character')} on this device.</div>}
      {state.error && <div className="notice bad" role="alert"><Icon name="warn" />{state.error}</div>}
    </Dialog>
  );
}
