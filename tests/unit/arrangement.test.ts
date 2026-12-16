import { expect, test } from 'vitest';
import * as A from '../../src/domain/arrangement';

const base = () => A.applySuggestions(A.emptyArrangement('s', ['a', 'b', 'c', 'd', 'e']), [{ entryIds: ['a', 'b'], label: 'One', terms: [] }, { entryIds: ['c', 'd'], label: 'Two', terms: [] }]);
const all = (x: ReturnType<typeof base>) => [...x.unsorted, ...x.groups.flatMap((g) => g.entryIds)].sort().join('');

test('suggestions cover links once and leave the rest unsorted', () => { const x = base(); expect(x.groups.map((g) => g.entryIds)).toEqual([['a', 'b'], ['c', 'd']]); expect(x.unsorted).toEqual(['e']); });
test('moving pins, keeps every link and survives regrouping', () => {
  let x = base(); const [one, two] = x.groups;
  x = A.moveEntries(x, ['b'], two!.id, 0);
  expect(x.groups.find((g) => g.id === two!.id)!.entryIds).toEqual(['b', 'c', 'd']); expect(x.pins).toEqual(['b']); expect(all(x)).toBe('abcde');
  x = A.applySuggestions(x, [{ entryIds: ['a', 'b', 'e'], label: 'Three', terms: [] }]);
  expect(A.groupOf(x, 'b')).toBe(two!.id); expect(A.groupOf(x, 'a')).not.toBe(one!.id); expect(all(x)).toBe('abcde');
});
test('kept and named groups are never touched by suggestions', () => {
  let x = base(); x = A.renameGroup(x, x.groups[0]!.id, 'Mine');
  const y = A.applySuggestions(x, [{ entryIds: ['a', 'c', 'e'], label: 'Z', terms: [] }]);
  expect(y.groups[0]).toMatchObject({ name: 'Mine', entryIds: ['a', 'b'] }); expect(all(y)).toBe('abcde');
});
test('dismiss returns links to unsorted and remembers', () => { let x = base(); x = A.dismissGroup(x, x.groups[0]!.id); expect(x.unsorted).toEqual(['e', 'a', 'b']); expect(x.dismissed).toEqual([['a', 'b']]); });
test('merge, split, nudge, remove', () => {
  let x = base(); const [one, two] = x.groups.map((g) => g.id);
  const m = A.mergeGroups(x, one!, two!); expect(m.groups).toHaveLength(1); expect(m.groups[0]!.entryIds).toEqual(['c', 'd', 'a', 'b']);
  expect(A.mergeGroups(x, one!, one!)).toBe(x); expect(A.moveEntries(x, ['a'], 'nope')).toBe(x);
  const s = A.newGroupFrom(x, ['a', 'c'], 'Split'); expect(s.next.groups.find((g) => g.id === s.groupId)!.entryIds).toEqual(['a', 'c']); expect(all(s.next)).toBe('abcde');
  expect(A.nudge(x, 'b', -1).groups[0]!.entryIds).toEqual(['b', 'a']); expect(A.nudge(x, 'a', -1).groups[0]!.entryIds).toEqual(['a', 'b']);
  x = A.removeEntries(x, ['a', 'b']); expect(x.groups).toHaveLength(1);
});
test('normalize repairs repeats, strangers and gaps', () => {
  const x = A.normalize({ ...base(), unsorted: ['a', 'zzz'] }, ['a', 'b', 'c', 'd', 'e']); expect(all(x)).toBe('abcde');
});
