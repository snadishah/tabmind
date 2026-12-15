import { expect, test } from 'vitest';
import type { LiveTab, RestoreJournal, SavedEntry } from '../../src/domain/model';
import { openedTabs, planRestore, reconcileOps, makeOps } from '../../src/domain/restore';

const e = (id: string, url: string, order = 0): SavedEntry => ({ id, url, title: id, order, windowSlot: 0, pinned: false, capturedAt: 0 });
const t = (tabId: number, url: string, x: Partial<LiveTab> = {}): LiveTab => ({ tabId, windowId: 1, index: 0, url, title: '', pinned: false, active: false, audible: false, suspended: false, private: false, ...x });
const states = (r: ReturnType<typeof planRestore>) => r.map((x) => x.state);
const A = 'https://a.example/', B = 'https://b.example/';
const none = new Map<string, number>();

test('one open tab satisfies one saved copy', () => {
  const saved = [e('1', A, 0), e('2', A, 1), e('3', B, 2)];
  expect(states(planRestore(saved, [t(1, A)], none))).toEqual(['open', 'duplicate', 'missing']);
  expect(states(planRestore(saved, [t(1, A), t(2, A)], none))).toEqual(['open', 'open', 'missing']);
  expect(planRestore(saved, [], none, 'one-of-each').filter((r) => r.selected).map((r) => r.entry.id)).toEqual(['1', '3']);
  expect(planRestore(saved, [], none).filter((r) => r.selected)).toHaveLength(3);
});
test('different fragments are different pages; private tabs never count', () => {
  expect(states(planRestore([e('1', `${A}#a`), e('2', `${A}#b`, 1)], [t(1, `${A}#a`)], none))).toEqual(['open', 'missing']);
  expect(states(planRestore([e('1', A)], [t(1, A, { private: true })], none))).toEqual(['missing']);
});
test('a tab we opened that moved on is “changed” and not reopened by default', () => {
  const [row] = planRestore([e('1', A)], [t(9, B)], new Map([['1', 9]]));
  expect(row).toMatchObject({ state: 'changed', selected: false, selectable: true, nowAt: B });
});
test('unsupported saved addresses cannot be selected', () => {
  expect(planRestore([e('1', 'javascript:alert(1)')], [], none)[0]).toMatchObject({ state: 'unsupported', selectable: false });
});
test('tab ids from another browser session are ignored', () => {
  const j = (session: string): RestoreJournal => ({ id: 'j', workspaceId: 'w', snapshotId: 's', browserSession: session, startedAt: 0, finishedAt: 0, status: 'finished', destination: { kind: 'new' }, windows: {}, ops: [{ ...makeOps([e('1', A)], true)[0]!, state: 'created', tabId: 9 }] });
  expect(openedTabs([j('old')], 'now').size).toBe(0);
  expect(openedTabs([j('now')], 'now').get('1')).toBe(9);
});
test('an operation caught mid-create resolves from what is really open', () => {
  const op = { ...makeOps([e('1', A)], true)[0]!, state: 'creating' as const, matchesBefore: 1 };
  expect(reconcileOps([op], [t(1, A)])[0]!.state).toBe('pending');
  expect(reconcileOps([op], [t(1, A), t(5, A)])[0]).toMatchObject({ state: 'created', tabId: 5 });
});
