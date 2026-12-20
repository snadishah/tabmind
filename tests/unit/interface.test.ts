import { expect, test } from 'vitest';
import type { SavedEntry } from '../../src/domain/model';
import { suggestGroups } from '../../src/domain/grouping';
import { buildIndex, searchWords, splitByOwnMatch, type SearchDoc } from '../../src/domain/search';
import { placeInColumns } from '../../src/organizer/columns';
import { suggestName } from '../../src/services/save';

const f = (id: string, size: number) => ({ id, size });
test('folders fill the shortest column first', () => {
  expect(Object.fromEntries(placeInColumns([f('a', 10), f('b', 3), f('c', 3), f('d', 1)], 2, new Map()))).toEqual({ a: 0, b: 1, c: 1, d: 1 });
  expect(new Set(placeInColumns([f('a', 1), f('b', 1)], 1, new Map()).values())).toEqual(new Set([0]));
});
test('folders stay in their column when sizes change', () => {
  const before = placeInColumns([f('a', 10), f('b', 3), f('c', 3)], 2, new Map());
  expect(placeInColumns([f('a', 2), f('b', 9), f('c', 9)], 2, before)).toEqual(before);
});
test('fewer columns never leave a folder out of range', () => {
  const wide = placeInColumns([f('a', 1), f('b', 1), f('c', 1)], 3, new Map());
  expect(Math.max(...placeInColumns([f('a', 1), f('b', 1), f('c', 1)], 2, wide).values())).toBeLessThan(2);
  expect(placeInColumns([], 2, wide).size).toBe(0);
});

const doc = (id: string, title: string, workspace: string): SearchDoc => ({ id, kind: 'saved', title, url: `https://${id}.example/`, workspace, note: '', excerpt: '', time: 0 });
test('a word in a workspace name offers the workspace, not all of its links', () => {
  const docs = [doc('a', 'Cover letter', 'Routing notes'), doc('b', 'Routing tables', 'Routing notes'), doc('c', 'Pasta', 'Dinner')];
  const r = splitByOwnMatch(searchWords(buildIndex(docs), 'routing'), (d) => d.workspace);
  expect(r.workspaces).toEqual(['Routing notes']);
  expect(r.links.map((h) => h.doc.id)).toEqual(['b']);
});

const entry = (id: string, title: string) => ({ id, title, url: `https://${id}.example/` }) as unknown as SavedEntry;
test('workspace names come from the two biggest groups, and a taken name gets a date', () => {
  const groups = [{ name: 'Small', entryIds: ['a', 'b'] }, { name: 'Routing protocol', entryIds: ['a', 'b', 'c', 'd'] }, { name: 'AI internship', entryIds: ['a', 'b', 'c'] }, { name: 'Lonely', entryIds: ['z'] }];
  expect(suggestName([], groups, new Set(), 0)).toBe('Routing protocol and AI internship');
  expect(suggestName([], groups, new Set(['routing protocol and ai internship']), 0)).toMatch(/^Routing protocol and AI internship, .+/);
  expect(suggestName([entry('a', 'Only page')], [], new Set(), 0)).toBe('Only page');
  expect(suggestName([entry('a', 'Pasta'), entry('b', 'Volcano')], [], new Set(), 0)).toMatch(/^Tabs from /);
});

const item = (id: string, title: string) => ({ id, title, url: `https://${id}.example/`, windowSlot: 0 });
test('pages that only share a calendar word are not a group', () => {
  expect(suggestGroups([item('a', 'Physics week 9'), item('b', 'Weather this week'), item('c', 'Monday lunch menu'), item('d', 'Monday bus times')]).groups).toEqual([]);
});
test('a name never starts with a bare number or a small foreign word', () => {
  const g = suggestGroups([1, 2, 3, 4].map((n) => item(`p${n}`, `Paramètres de sécurité ${n} sur 44 dans la console`))).groups;
  expect(g).toHaveLength(1); expect(g[0]!.label).toMatch(/^[A-ZÀ-Ý]/); expect(g[0]!.terms).not.toContain('de');
});
