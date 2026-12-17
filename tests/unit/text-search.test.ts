import { expect, test } from 'vitest';
import { rangeOf, when } from '../../src/domain/dates';
import { averageLink } from '../../src/domain/cluster';
import { suggestGroups, explain } from '../../src/domain/grouping';
import { DEMO_WINDOWS } from '../../src/domain/demo';
import { buildIndex, highlight, searchWords, snippet, type SearchDoc } from '../../src/domain/search';
import { pathWords, stem, tokens } from '../../src/domain/text';
import { chunkText } from '../../src/ml/chunk';

const doc = (id: string, title: string, x: Partial<SearchDoc> = {}): SearchDoc => ({ id, kind: 'saved', title, url: `https://${id}.example/`, workspace: '', note: '', excerpt: '', time: 0, ...x });
test('related word forms share a stem', () => {
  expect(new Set(['router', 'routers', 'routing', 'routed'].map(stem)).size).toBe(1);
  expect(stem('converging')).toBe(stem('convergence')); expect(stem('debugging')).toBe(stem('debug')); expect(stem('class')).toBe('class'); expect(stem('c++')).toBe('c++');
});
test('paths lose ids and secrets', () => { expect(pathWords('https://a.example/fooBar/9f8e7d6c5b/index.html?token=zzz')).toBe('foo Bar index'); expect(tokens('the of 12345678')).toEqual([]); });
test('question from the brief finds the page by words', () => {
  const idx = buildIndex(DEMO_WINDOWS.flat().map((t, i) => doc(`d${i}`, t.title, { url: t.url })));
  const top = searchWords(idx, 'where was that page about routers converging slowly?').slice(0, 5).map((h) => h.doc.title);
  expect(top).toContain('Why OSPF convergence takes so long after a link failure');
});
test('search covers notes, workspace names and saved text, with evidence', () => {
  const idx = buildIndex([doc('a', 'Plain', { note: 'ask Sana about quotas' }), doc('b', 'Other', { workspace: 'Quota research' }), doc('c', 'Third', { excerpt: 'long text on quotas' }), doc('z', 'Zed')]);
  const hits = searchWords(idx, 'quota'); expect(hits.map((h) => h.doc.id).sort()).toEqual(['a', 'b', 'c']); expect(hits[0]!.evidence[0]!.words).toEqual(['quotas']);
  expect(searchWords(idx, 'quo')).toHaveLength(3); expect(searchWords(idx, '   ')).toEqual([]); expect(searchWords(idx, '<script>')).toEqual([]);
});
test('highlight never loses text', () => { const h = highlight('Routers & routing <b>', 'router'); expect(h.map((x) => x.text).join('')).toBe('Routers & routing <b>'); expect(h.filter((x) => x.hit)).toHaveLength(2); });
test('snippet surrounds the match', () => expect(snippet(`${'x '.repeat(200)}needle ${'y '.repeat(200)}`, 'needle')).toContain('needle'));
test('average link', () => {
  const s = Float32Array.from([1, .9, .1, .9, 1, .1, .1, .1, 1]); expect(averageLink(s, 3, 0.5)).toEqual([[0, 1], [2]]); expect(averageLink(s, 3, 1)).toEqual([[0, 1, 2]]); expect(averageLink(new Float32Array(), 0, 1)).toEqual([]);
  expect(() => averageLink(new Float32Array(1), 601, 1)).toThrow();
});
test('demo tabs fall into the three promised topics', () => {
  const items = DEMO_WINDOWS.flatMap((w, windowSlot) => w.map((t, i) => ({ id: `${windowSlot}-${i}`, title: t.title, url: t.url, windowSlot })));
  const r = suggestGroups(items); const labels = r.groups.slice(0, 3).map((g) => g.label.toLowerCase()).join('|');
  expect(labels).toMatch(/intern/); expect(labels).toMatch(/rout/); expect(labels).toMatch(/react/);
  expect(new Set([...r.groups.flatMap((g) => g.entryIds), ...r.unsorted]).size).toBe(38);
  const again = suggestGroups(items, { dismissed: [r.groups[0]!.entryIds] }); expect(again.groups.some((g) => g.label === r.groups[0]!.label)).toBe(false);
});
test('more tabs than the clustering limit are split by window', () => {
  const items = Array.from({ length: 1300 }, (_, i) => ({ id: `${i}`, title: `Topic${i % 40} page`, url: `https://s${i % 40}.example/${i}`, windowSlot: i % 2 }));
  const r = suggestGroups(items); expect(r.groups.flatMap((g) => g.entryIds).length + r.unsorted.length).toBe(1300);
});
test('explain lists only words that really are shared', () => {
  const a = { id: 'a', title: 'Router lab', url: 'https://x.example/1' }, b = { id: 'b', title: 'Routing notes', url: 'https://x.example/2' };
  expect(explain(a, [a, b])).toEqual({ words: ['Router'], sameSite: 1, total: 1 });
});
test('date ranges follow local days, including a daylight-saving change', () => {
  const now = new Date(2026, 11, 23, 0, 5);
  expect(rangeOf({ kind: 'today' }, now)).toEqual({ from: +new Date(2026, 11, 23), to: +new Date(2026, 11, 24) });
  expect(rangeOf({ kind: 'yesterday' }, now)).toEqual({ from: +new Date(2026, 11, 22), to: +new Date(2026, 11, 23) });
  expect(rangeOf({ kind: 'custom', from: '2026-03-07', to: '2026-03-08' }, now)).toEqual({ from: +new Date(2026, 2, 7), to: +new Date(2026, 2, 9) });
  expect(rangeOf({ kind: 'custom', from: '2026-03-09', to: '2026-03-08' }, now)).toBe('invalid'); expect(rangeOf({ kind: 'custom', from: '2026-02-31', to: '' }, now)).toBe('invalid');
  expect(rangeOf({ kind: 'custom', from: '', to: '' }, now)).toBeNull(); expect(when(+now, +now)).toMatch(/^Today/);
});
test('chunks respect the limit and cover all text', () => {
  const count = (s: string) => s.split(/\s+/).filter(Boolean).length; const text = `${'word '.repeat(50)}. Short one. ${'more '.repeat(9)}`;
  const c = chunkText(text, 10, count); expect(c.every((x) => count(x.text) <= 10)).toBe(true); expect(c.map((x) => x.text).join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, '')); expect(c.every((x) => text.slice(x.start, x.end) === x.text)).toBe(true);
});
