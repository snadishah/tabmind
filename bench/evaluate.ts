import { suggestGroups, type GroupOptions } from '../src/domain/grouping';
import { hostOf } from '../src/domain/url';
import { buildIndex, searchHybrid, searchWords, type SearchDoc } from '../src/domain/search';
import { ari, data, embed, manualMoves, mean, pageText, type Page } from './lib';

export type Method = 'site only' | 'words' | 'meaning';
export async function evalGrouping(split: string, method: Method, o: GroupOptions = {}) {
  const byId = new Map(data.pages.map((p) => [p.id, p]));
  const rows = [];
  for (const s of data.sessions.filter((x) => x.split === split)) {
    const pages = s.tabs.map((t) => byId.get(t)!);
    const vecs = method === 'meaning' ? await embed(pages.map(pageText)) : [];
    const items = pages.map((p) => ({ id: p.id, title: p.title, url: p.url, windowSlot: 0 }));
    const label = new Map<string, string>();
    if (method === 'site only') {
      const hosts = new Map<string, string[]>();
      for (const p of pages) hosts.set(hostOf(p.url), [...(hosts.get(hostOf(p.url)) ?? []), p.id]);
      for (const [h, ids] of hosts) if (ids.length > 1) ids.forEach((i) => label.set(i, h));
    } else {
      const r = suggestGroups(items, { ...o, ...(method === 'meaning' ? { vectors: new Map(pages.map((p, i) => [p.id, vecs[i]!])) } : {}) });
      r.groups.forEach((g, n) => g.entryIds.forEach((i) => label.set(i, `g${n}`)));
    }
    const truth = pages.map((p) => p.topic ?? `solo-${p.id}`);
    const pred = pages.map((p) => label.get(p.id) ?? `solo-${p.id}`);
    rows.push({ ari: ari(truth, pred), unassigned: pages.filter((p) => !label.has(p.id)).length / pages.length, moves: manualMoves(truth.map((t) => (t.startsWith('solo') ? 'unsorted' : t)), pred.map((t) => (t.startsWith('solo') ? 'unsorted' : t))), tabs: pages.length });
  }
  return { each: rows.map((r) => r.ari), ari: mean(rows.map((r) => r.ari)), worst: Math.min(...rows.map((r) => r.ari)), unassigned: mean(rows.map((r) => r.unassigned)), moves: mean(rows.map((r) => r.moves)), tabs: mean(rows.map((r) => r.tabs)) };
}

const toDoc = (p: Page): SearchDoc => ({ id: p.id, kind: 'saved', title: p.title, url: p.url, workspace: '', note: '', excerpt: '', time: 0 });
export async function evalSearch(split: string, method: Method, floor?: number) {
  const pages = data.pages.filter((p) => p.split === split);
  const qs = data.queries.filter((q) => q.split === split);
  const index = buildIndex(pages.map(toDoc));
  const pv = method === 'meaning' ? new Map((await embed(pages.map(pageText))).map((v, i) => [pages[i]!.id, v])) : null;
  const qv = method === 'meaning' ? await embed(qs.map((q) => q.text)) : [];
  let r5 = 0, r1 = 0; const missed: string[] = [];
  qs.forEach((q, i) => {
    const ids = method === 'site only' ? pages.filter((p) => hostOf(p.url).split('.').some((h) => q.text.toLowerCase().includes(h))).map((p) => p.id)
      : (pv ? searchHybrid(index, q.text, qv[i]!, (d) => [{ data: pv.get(d.id)!, dim: 384, texts: [d.title] }], floor) : searchWords(index, q.text)).map((h) => h.doc.id);
    if (ids.slice(0, 5).includes(q.target)) r5++; else missed.push(q.text);
    if (ids[0] === q.target) r1++;
  });
  return { recall5: r5 / qs.length, recall1: r1 / qs.length, n: qs.length, missed };
}
