import { expect, test } from 'vitest';
import { suggestGroups, type GroupItem } from '../../src/domain/grouping';
import { encoderText, pageTitle } from '../../src/domain/text';

const item = (id: string, title: string, windowSlot = 0, url = `https://${id}.example/`): GroupItem => ({ id, title, url, windowSlot });

test('a site name at the end of a title is dropped, a real ending is kept', () => {
  expect(pageTitle('Undo a commit - Stack Overflow', 'https://stackoverflow.com/q/1')).toBe('Undo a commit');
  expect(pageTitle('acme/api: Issue 7 · GitHub', 'https://github.com/acme/api/issues/7')).toBe('acme/api: Issue 7');
  expect(pageTitle('Lab notes - Google Docs', 'https://docs.google.com/document/d/x')).toBe('Lab notes');
  expect(pageTitle('Hotels in Paris, France', 'https://staylist.example/paris')).toBe('Hotels in Paris, France');
  expect(pageTitle('GitHub', 'https://github.com/')).toBe('GitHub');
  expect(pageTitle('  ', 'https://a.example/')).toBe('');
});

test('a one-subject site keeps its name for grouping, a general site does not', () => {
  expect(encoderText('Raised beds', 'https://growguide.example/')).toBe('Raised beds. growguide');
  expect(encoderText('Raised beds - YouTube', 'https://www.youtube.com/')).toBe('Raised beds');
  expect(encoderText('', 'https://github.com/')).toBe('github.com');
});

test('a word in every title does not tie different topics together, even across windows', () => {
  const topics = ['routing protocol', 'garden planning', 'tax return', 'guitar practice'];
  const items = Array.from({ length: 800 }, (_, i) => item(`n${i}`, `${topics[i % 4]!}: note ${i}`, Math.floor(i / 200)));
  const { groups, unsorted } = suggestGroups(items);
  expect(unsorted).toHaveLength(0);
  expect(groups.map((g) => g.entryIds.length)).toEqual([200, 200, 200, 200]);
  for (const g of groups) expect(new Set(g.entryIds.map((id) => Number(id.slice(1)) % 4)).size).toBe(1);
});

test('every link lands in one place only, and a dismissed group stays gone', () => {
  const items = ['Kyoto temples guide', 'Kyoto temples map', 'Kyoto temples hours', 'Postgres index tuning', 'Postgres index bloat', 'Postgres index scan', 'Pasta'].map((t, i) => item(`k${i}`, t));
  const first = suggestGroups(items);
  expect([...first.groups.flatMap((g) => g.entryIds), ...first.unsorted].sort()).toEqual(items.map((i) => i.id).sort());
  const again = suggestGroups(items, { dismissed: [first.groups[0]!.entryIds] });
  expect(again.groups).toHaveLength(first.groups.length - 1);
  expect(again.unsorted).toEqual(expect.arrayContaining(first.groups[0]!.entryIds));
});
