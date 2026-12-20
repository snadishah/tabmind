import { useEffect, useMemo, useRef, useState } from 'react';
import { rangeOf, whenInline, type DateFilter } from '../domain/dates';
import type { Inventory, Workspace } from '../domain/model';
import { buildIndex, highlight, searchHybrid, searchWords, snippet, splitByOwnMatch, type Hit, type SearchDoc } from '../domain/search';
import { displayUrl, hostOf } from '../domain/url';
import { entryText } from '../ml/vectors';
import type { Encoded } from '../ml/protocol';
import { DIM } from '../ml/protocol';
import { collectDocs, type FoundDoc } from '../services/docs';
import { Button, Marked, Monogram, plural, tint } from '../ui/bits';
import { useEnv, useLiveQuery } from '../ui/env';
import { Icon } from '../ui/icons';
import { useEmbed, useEncoderState, type useIndexer } from '../ui/meaning';
import { Inspector } from './Inspector';

const LIMIT = 50;
export function SearchView({ query, dates, live, indexer, spaces, go, onClear }: { spaces: Workspace[]; query: string; dates: DateFilter; live: { inv: Inventory | null }; indexer: ReturnType<typeof useIndexer>; go: (h: string) => void; onClear: () => void }) {
  const { db, prefs } = useEnv();
  const embed = useEmbed();
  const state = useEncoderState();
  const [inspected, setInspected] = useState<string | null>(null);
  const [limit, setLimit] = useState(LIMIT);
  const [meant, setMeant] = useState<{ key: string; hits: Hit[] } | null>(null);
  const docs = useLiveQuery(['workspaces', 'snapshots', 'notes', 'excerpts'], () => collectDocs(db, live.inv?.tabs ?? [], prefs.excludedSites), [db, live.inv, prefs.excludedSites]);
  const range = useMemo(() => rangeOf(dates), [dates]);
  // Open tabs were not saved at any time, so a date filter leaves them out.
  const pool = useMemo(() => (range === 'invalid' ? [] : (docs ?? []).filter((d) => !range || (d.kind === 'saved' && d.time >= range.from && d.time < range.to))), [docs, range]);
  const index = useMemo(() => buildIndex(pool), [pool]);
  const q = query.trim();
  const words = useMemo(() => (q ? searchWords(index, q) : [...pool].sort((a, b) => b.time - a.time).map((doc): Hit => ({ doc, score: 0, evidence: [], meaning: null }))), [index, q, pool]);
  const key = `${q}\n${pool.length}\n${JSON.stringify(dates)}`;
  const useMeaning = prefs.meaning && state.status !== 'failed' && q.length > 2;

  const turn = useRef(0);
  useEffect(() => {
    if (!useMeaning || !pool.length) { setMeant(null); return; }
    const c = new AbortController();
    const mine = ++turn.current;
    const t = setTimeout(async () => {
      try {
        const textsOf = (d: SearchDoc) => [entryText(d), ...(d.excerpt ? [d.excerpt] : [])];
        const all = await embed([q, ...pool.flatMap(textsOf)], c.signal);
        const hits = searchHybrid(index, q, all.get(q)!.data, (d) => textsOf(d).map((text) => { const v: Encoded = all.get(text)!; return { data: v.data, dim: DIM, texts: pairs(v.spans).map(([s, e]) => text.slice(s, e)) }; }));
        if (mine === turn.current) setMeant({ key, hits });
      } catch { /* stopped by newer typing, or the model state explains it */ }
    }, 180);
    return () => { clearTimeout(t); c.abort(); };
  }, [useMeaning, q, index, pool, embed, key]);
  useEffect(() => setLimit(LIMIT), [key]);

  const ready = meant?.key === key;
  const found = useMemo(() => splitByOwnMatch<FoundDoc>(ready ? meant.hits : words, (d) => d.workspaceId), [ready, meant, words]);
  const hits = found.links;
  const named = q ? found.workspaces.flatMap((id) => spaces.find((w) => w.id === id) ?? []) : [];
  const shown = hits.slice(0, limit);
  const hit = hits.find((h) => h.doc.id === inspected);
  const d = hit?.doc as FoundDoc | undefined;
  return (
    <div className="split" data-inspector={!!hit}>
      <div className="page">
        <div className="title-row"><div className="grow"><h1>{q ? 'Search' : 'Saved in this period'}</h1>
          <p className="quiet lead" role="status">{!docs ? 'Reading saved links…' : range === 'invalid' ? '' : `${plural(hits.length, 'result')}${useMeaning && !ready && pool.length ? ', still matching by meaning…' : ''}`}</p></div>
          <Button kind="plain" onClick={onClear}>Clear search</Button></div>
        {range === 'invalid' && <div className="notice bad" role="alert"><Icon name="warn" />Those dates don’t work together. The first day must come before the last.</div>}
        {q && !prefs.meaning && <div className="notice"><Icon name="info" />Matching words only. Turn on matching by meaning in Settings.</div>}
        {q && prefs.meaning && state.status === 'failed' && <div className="notice warn" role="alert"><Icon name="warn" />The language model couldn’t start, so this matches words only.</div>}
        {indexer.progress && <div className="notice"><Icon name="info" /><span className="grow" role="status">Preparing saved titles for meaning search: {indexer.progress.done} of {indexer.progress.total}</span><Button compact onClick={indexer.stop}>Stop</Button></div>}
        {named.length > 0 && <section aria-label="Workspaces with that name" className="named"><ul>{named.slice(0, 6).map((w) => (
          <li key={w.id}><button type="button" className="named-tab" style={tint(w.color)} aria-label={`Open workspace ${w.name}`} onClick={() => go(`#/w/${w.id}`)}><Icon name="tabs" /><span className="clip" dir="auto"><Marked parts={highlight(w.name, q)} /></span></button></li>
        ))}</ul></section>}
        <ul className="sheet results">{shown.map((h) => {
          const x = h.doc as FoundDoc;
          return (
            <li key={x.id} className={`row ${inspected === x.id ? 'inspected' : ''}`}>
              <Monogram url={x.url} title={x.title} />
              <button type="button" className="row-title" aria-pressed={inspected === x.id} onClick={() => setInspected(inspected === x.id ? null : x.id)}>
                <span className="clip t" dir="auto"><Marked parts={highlight(x.title || displayUrl(x.url), q)} /></span>
                <span className="clip d">{hostOf(x.url)}{x.kind === 'saved' && `, saved ${whenInline(x.time)}`}{q && !h.evidence.length && h.meaning ? ', similar meaning' : ''}</span>
                {hint(h, q)}
              </button>
              {x.openTabId !== null && <span className="badge good">Open</span>}{x.archived && <span className="badge">Archived</span>}
              {x.workspaceId && <Button compact kind="plain" className="to-ws" aria-label={`Go to ${x.workspace}`} onClick={() => go(`#/w/${x.workspaceId}`)}><span className="clip">{x.workspace}</span></Button>}
            </li>
          );
        })}</ul>
        {hits.length > limit && <Button onClick={() => setLimit(limit + LIMIT)}>Show {Math.min(LIMIT, hits.length - limit)} more</Button>}
        {docs && !hits.length && !named.length && range !== 'invalid' && <div className="empty"><p>{q ? 'Nothing saved or open matches that.' : 'Nothing was saved in this period.'}</p><p className="quiet small">Search covers titles, addresses, notes, workspace names and page text you chose to save. It can’t see browsing history or text you didn’t save.</p></div>}
      </div>
      {hit && d && <Inspector onClose={() => setInspected(null)} item={{ id: d.id, title: d.title, url: d.url, entryId: d.entryId ?? undefined, savedAt: d.kind === 'saved' ? d.time : undefined, tabId: d.openTabId ?? undefined, hit: q ? { hit, query: q } : undefined }} />}
    </div>
  );
}
/** When a note or saved page text matched, but not the title, show the line that did. */
function hint(h: Hit, q: string) {
  const own = h.evidence.map((e) => e.field);
  if (!q || own.includes('title')) return null;
  const [name, text] = own.includes('note') ? ['Note', h.doc.note] : own.includes('saved text') ? ['Page text', h.doc.excerpt] : [];
  return text ? <span className="clip d hint-line">{name}: <Marked parts={highlight(snippet(text, q, 110), q)} /></span> : null;
}
const pairs = (s: readonly number[]): [number, number][] => Array.from({ length: s.length / 2 }, (_, i) => [s[i * 2]!, s[i * 2 + 1]!]);
