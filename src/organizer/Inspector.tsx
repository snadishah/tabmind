import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { describeDbError } from '../db/database';
import { when, whenInline } from '../domain/dates';
import type { Reason } from '../domain/grouping';
import { highlight, snippet, type Hit } from '../domain/search';
import { displayUrl, hostOf, redactUrl } from '../domain/url';
import { excerptBlock, saveExcerpt } from '../services/excerpts';
import { setNote } from '../services/workspaces';
import { Button, Dialog, IconButton, Marked, Monogram, plural, toast } from '../ui/bits';
import { useEnv, useLiveQuery } from '../ui/env';
import { Icon } from '../ui/icons';

export interface InspectorItem {
  id: string; title: string; url: string;
  /** Present for saved links. */
  entryId?: string | undefined; savedAt?: number | undefined;
  tabId?: number | undefined;
  group?: { name: string; reason: Reason } | undefined;
  hit?: { hit: Hit; query: string } | undefined;
  actions?: ReactNode;
}

export function Inspector({ item, onClose }: { item: InspectorItem; onClose: () => void }) {
  const { db, tabs, prefs, demo } = useEnv();
  const [full, setFull] = useState(false);
  const [asking, setAsking] = useState(false);
  const excerpt = useLiveQuery(['excerpts'], () => db.excerpts.where('url').equals(item.url).first(), [db, item.url]);
  useEffect(() => setFull(false), [item.id]);
  const hidden = redactUrl(item.url).redacted;
  const block = excerptBlock(item.url, { ...prefs, keepDays: null });
  const go = async () => {
    try { if (item.tabId !== undefined) await tabs.focusTab(item.tabId); else { const w = await tabs.currentWindowId(); if (w !== null) await tabs.createTab({ url: item.url, windowId: w, pinned: false }); toast('Opened in a new tab.'); } }
    catch { toast('That tab was closed before it could be shown.'); }
  };
  // On narrower windows the panel floats over the folders. It takes the side that leaves the chosen row in view.
  const [side, setSide] = useState<'left' | 'right'>('right');
  useLayoutEffect(() => {
    const row = document.querySelector(`[data-row="${CSS.escape(item.id)}"]`)?.getBoundingClientRect(), main = document.querySelector('main')?.getBoundingClientRect();
    setSide(row && main && row.left > main.left + main.width / 2 ? 'left' : 'right');
  }, [item.id]);
  return (
    <aside className="inspector" data-side={side} aria-label="Link details">
      <header><Monogram url={item.url} title={item.title} /><span className="grow quiet small clip">{hostOf(item.url)}</span><IconButton icon="close" label="Close details" onClick={onClose} /></header>
      <h2>{item.title || 'Untitled page'}</h2>
      <p className="address">{full ? item.url : displayUrl(item.url)}</p>
      {hidden && <Button kind="plain" compact onClick={() => setFull(!full)} style={{ alignSelf: 'start', marginLeft: -10 }}>{full ? 'Hide private part' : 'Show full address'}</Button>}
      <div className="line">
        <Button compact icon="play" onClick={() => void go()}>{item.tabId !== undefined ? 'Go to tab' : 'Open link'}</Button>
        {item.actions}
      </div>
      {item.savedAt !== undefined && <p className="quiet small">Saved {whenInline(item.savedAt)}</p>}
      {item.hit && <Evidence {...item.hit} />}
      {item.group && (
        <section><h3>Why it’s in {item.group.name}</h3>
          {item.group.reason.words.length > 0 && <p className="line">{item.group.reason.words.map((w) => <span key={w} className="badge">{w}</span>)}</p>}
          <p className="quiet small">{item.group.reason.words.length ? 'Words in this title that also appear in the group. ' : 'No shared words. The language model placed it by similar meaning, or you moved it here. '}{item.group.reason.sameSite > 0 && `${plural(item.group.reason.sameSite, 'other link')} from the same site.`}</p>
        </section>
      )}
      {item.entryId && <NoteField key={item.entryId} entryId={item.entryId} />}
      <section><h3>Page text</h3>
        {excerpt ? <>
          <p className="excerpt small">{excerpt.text.slice(0, 600)}{excerpt.text.length > 600 && '…'}</p>
          <p className="quiet tiny">{plural(excerpt.text.length, 'character')}, saved {whenInline(excerpt.savedAt)}. {excerpt.expiresAt ? `Deleted automatically ${when(excerpt.expiresAt)}.` : 'Kept until you delete it.'}</p>
          <Button compact icon="trash" onClick={async () => { await db.excerpts.delete(excerpt.id); toast('Deleted saved page text.', { undo: () => db.excerpts.put(excerpt) }); }}>Delete page text</Button>
        </> : <>
          <p className="quiet small">Search covers the title, address and notes. The page’s own text isn’t searched unless you save it.</p>
          {item.tabId !== undefined && <Button compact icon="import" why={block} onClick={() => setAsking(true)}>Save page text…</Button>}
        </>}
      </section>
      {asking && item.tabId !== undefined && <ReadPage tabId={item.tabId} url={item.url} demo={demo} onClose={() => setAsking(false)} />}
    </aside>
  );
}

function ReadPage({ tabId, url, demo, onClose }: { tabId: number; url: string; demo: boolean; onClose: () => void }) {
  const { db, tabs, prefs } = useEnv();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    // The browser only shows its question when asked directly from this click.
    const answer = tabs.requestSiteAccess(url);
    setBusy(true); setError(null);
    try {
      if (!(await answer)) { setError('You kept this site private, so nothing was read. Title and address search still work.'); return; }
      await saveExcerpt(db, tabs, tabId, url, { ...prefs, keepDays: prefs.keepTextDays });
      toast('Saved page text on this device.'); onClose();
    } catch (e) { setError(describeDbError(e)); }
    finally { setBusy(false); await tabs.dropSiteAccess(url).catch(() => undefined); }
  };
  return (
    <Dialog title="Save page text?" onClose={onClose} footer={<><Button onClick={onClose}>Not now</Button><Button kind="primary" why={busy ? 'Reading the page' : null} onClick={() => void run()}>{busy ? 'Reading…' : 'Save text'}</Button></>}
      about={<>TabMind will read the visible text of this page on <strong>{hostOf(url)}</strong> once and keep up to 8,000 characters for search.</>}>
      <ul className="bullets small"><li>Forms, fields, menus and editable areas are left out.</li><li>{prefs.keepTextDays ? `The text is deleted after ${prefs.keepTextDays} days. ` : 'The text stays until you delete it. '}You can change this in Settings.</li>{!demo && <li>Your browser will ask for access to this site. TabMind gives the access back straight after reading.</li>}</ul>
      {error && <div className="notice bad" role="alert"><Icon name="warn" />{error}</div>}
    </Dialog>
  );
}

export function NoteField({ entryId }: { entryId: string }) {
  const { db } = useEnv();
  const [text, setText] = useState<string | null>(null);
  const [state, setState] = useState('');
  const latest = useRef<string | null>(null);
  useEffect(() => {
    let on = true;
    void db.notes.get(entryId).then((n) => { if (on) setText(n?.text ?? ''); });
    return () => { on = false; if (latest.current !== null) void setNote(db, entryId, latest.current); };
  }, [db, entryId]);
  const save = async () => { if (latest.current === null) return; const v = latest.current; latest.current = null; try { await setNote(db, entryId, v); setState('Saved'); } catch (e) { latest.current = v; setState(describeDbError(e)); } };
  return (
    <section>
      <label className="stacked">Your note<textarea className="field" value={text ?? ''} disabled={text === null} maxLength={4000} placeholder="What were you doing with this page?" onChange={(e) => { setText(e.target.value); latest.current = e.target.value; setState(''); }} onBlur={() => void save()} /></label>
      <p className="quiet tiny" role="status" style={{ minHeight: 18 }}>{state}</p>
    </section>
  );
}

function Evidence({ hit, query }: { hit: Hit; query: string }) {
  return (
    <section><h3>Why it matched</h3>
      {hit.evidence.length > 0 ? <ul className="bullets small">{hit.evidence.map((e) => <li key={e.field}><span className="quiet">{e.field === 'saved text' ? 'Page text' : e.field.charAt(0).toUpperCase() + e.field.slice(1)}:</span> {e.words.slice(0, 6).map((w, i) => <span key={w}>{i > 0 && ', '}<mark>{w}</mark></span>)}</li>)}</ul>
        : <p className="quiet small">No shared words. The language model on this device found the meaning close to:</p>}
      {hit.meaning && !hit.evidence.length && <p className="excerpt small">{hit.meaning.slice(0, 300)}</p>}
      {hit.doc.excerpt && hit.evidence.some((e) => e.field === 'saved text') && <p className="excerpt small"><Marked parts={highlight(snippet(hit.doc.excerpt, query), query)} /></p>}
    </section>
  );
}
