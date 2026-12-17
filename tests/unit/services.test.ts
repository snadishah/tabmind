import { Dexie } from 'dexie';
import { beforeEach, expect, test } from 'vitest';
import { TabMindDB, describeDbError } from '../../src/db/database';
import { acquireLease, renewLease } from '../../src/db/lease';
import type { SavedEntry } from '../../src/domain/model';
import { openedTabs, planRestore } from '../../src/domain/restore';
import { SimulatedBrowser, type SimTab } from '../../src/platform/simulated';
import { exportCounters, readCounters, recordResume } from '../../src/services/counters';
import { excerptBlock, purgeExpired, saveExcerpt } from '../../src/services/excerpts';
import { closeSaved } from '../../src/services/pause';
import { createJournal, findInterrupted, runRestore } from '../../src/services/restore';
import { NothingToSave, saveTabs } from '../../src/services/save';
import { exportWorkspaces, previewImport, runImport } from '../../src/services/transfer';
import * as W from '../../src/services/workspaces';
import { neededTexts, pruneVectors, vectorKey } from '../../src/ml/vectors';

let db: TabMindDB; let n = 0;
beforeEach(() => { db = new TabMindDB(`t${n++}-${Math.random()}`); });
const u = (x: string) => `https://${x}.example/`;
const win = (...x: (string | SimTab)[]): SimTab[] => x.map((t) => (typeof t === 'string' ? { url: u(t), title: `Page ${t}` } : t));
const all = { scope: { kind: 'all-windows' as const }, excludedSites: [] as string[] };
const inventory = async (b: SimulatedBrowser) => JSON.stringify(await b.inventory());
const signal = () => new AbortController().signal;
const missing = async (b: SimulatedBrowser, entries: SavedEntry[], d = db) => planRestore(entries, (await b.inventory()).tabs, openedTabs(await d.journals.toArray(), b.session)).filter((r) => r.selected).map((r) => r.entry);
const journal = async (b: SimulatedBrowser, s: Awaited<ReturnType<typeof saveTabs>>, entries?: SavedEntry[], existing?: number) =>
  createJournal(db, b, { workspaceId: s.workspace.id, snapshotId: s.snapshot.id, entries: entries ?? await missing(b, s.snapshot.entries), keepWindows: true, destination: existing ? { kind: 'existing', windowId: existing } : { kind: 'new' } });

test('saving keeps duplicates, order and windows, and changes no tab', async () => {
  const b = new SimulatedBrowser([win('a', { url: u('p'), title: 'P', pinned: true }, 'a', { url: 'chrome://settings', title: 'S' }), win('a', 'b')]);
  const before = await inventory(b);
  const r = await saveTabs(db, b, { ...all, name: 'Mine' });
  expect(await inventory(b)).toBe(before); expect(b.closed).toEqual([]); expect(b.created).toEqual([]);
  expect(r.snapshot.entries.map((e) => [e.url, e.windowSlot, e.pinned])).toEqual([[u('a'), 0, false], [u('p'), 0, true], [u('a'), 0, false], [u('a'), 1, false], [u('b'), 1, false]]);
  expect(r.snapshot.skipped).toEqual({ 'browser-page': 1 }); expect((await W.loadWorkspace(db, r.workspace.id))!.snapshot).toEqual(r.snapshot);
});
test('a tab that closes or navigates mid-save is handled from the second reading', async () => {
  const b = new SimulatedBrowser([win('a', 'b', 'c')]);
  const real = b.inventory.bind(b); let calls = 0;
  b.inventory = async () => { const r = await real(); if (++calls === 1) { b.navigate(2, u('moved'), 'Moved'); b.closeWhere((t) => t.tabId === 3); } return r; };
  const r = await saveTabs(db, b, all);
  expect(r.snapshot.entries.map((e) => e.url)).toEqual([u('a'), u('moved')]); expect(r.snapshot.skipped).toEqual({ disappeared: 1 });
});
test('nothing savable is an explained error and writes nothing', async () => {
  await expect(saveTabs(db, new SimulatedBrowser([win({ url: 'about:blank', title: '' }, { url: u('x'), title: '', private: true })]), all)).rejects.toThrow(NothingToSave); expect(await db.snapshots.count()).toBe(0);
});
test.each(['QuotaExceededError', 'AbortError'])('%s leaves no partial record, and closes nothing', async (name) => {
  const b = new SimulatedBrowser([win('a', 'b')]); const before = await inventory(b);
  const fail = () => { throw new DOMException('no', name); };
  db.workspaces.hook('creating', fail);
  const err = await saveTabs(db, b, all).catch((e: unknown) => e);
  expect(describeDbError(err)).toMatch(name === 'QuotaExceededError' ? /out of storage/ : /interrupted|Nothing was changed/);
  expect([await db.workspaces.count(), await db.snapshots.count(), await db.arrangements.count()]).toEqual([0, 0, 0]); expect(await inventory(b)).toBe(before);
});
test('restore opens only what is missing; a second restore opens nothing', async () => {
  const b = new SimulatedBrowser([win('a', 'b', 'a', 'c'), win('d', 'e')]); const s = await saveTabs(db, b, all);
  b.closeWhere((t) => [2, 3, 5, 6].includes(t.tabId));
  const j = await runRestore(db, b, (await journal(b, s)).id, { owner: 'x', signal: signal(), throttleMs: 0 });
  expect(j.status).toBe('finished'); expect(b.created).toEqual([u('b'), u('a'), u('d'), u('e')]); expect(new Set(Object.values(j.windows)).size).toBe(2);
  expect(await missing(b, s.snapshot.entries)).toEqual([]); expect((await readCounters(db)).restores).toBe(1);
});
test('a redirected tab is not opened again', async () => {
  const b = new SimulatedBrowser([win('a', 'b')]); const s = await saveTabs(db, b, all); b.closeWhere((t) => t.tabId === 2);
  await runRestore(db, b, (await journal(b, s)).id, { owner: 'x', signal: signal(), throttleMs: 0 });
  b.navigate((await b.inventory()).tabs.find((t) => t.url === u('b'))!.tabId, u('login')); expect(await missing(b, s.snapshot.entries)).toEqual([]);
  b.session = 'after-restart'; expect(await missing(b, s.snapshot.entries)).toHaveLength(1);
});
test('page terminated after three creates resumes without a duplicate', async () => {
  const b = new SimulatedBrowser([win('keep', 'a', 'b', 'c', 'd', 'e')]); const s = await saveTabs(db, b, all); b.closeWhere((t) => t.tabId > 1);
  const j = await journal(b, s, undefined, 1); let made = 0;
  // The browser opens the third tab, then the page dies before it can record that.
  b.afterCreate = () => { if (++made === 3) return new Promise(() => undefined); };
  void runRestore(db, b, j.id, { owner: 'dead', signal: signal(), throttleMs: 0 });
  await new Promise((r) => setTimeout(r, 120)); expect(b.created).toHaveLength(3); expect((await db.journals.get(j.id))!.ops[2]!.state).toBe('creating');
  b.afterCreate = null;
  await expect(runRestore(db, b, j.id, { owner: 'new', signal: signal(), throttleMs: 0 })).rejects.toThrow(/still running/); expect(await findInterrupted(db)).toEqual([]);
  await db.leases.update('restore', { expiresAt: 0 }); expect((await findInterrupted(db)).map((x) => x.id)).toEqual([j.id]);
  const done = await runRestore(db, b, j.id, { owner: 'new', signal: signal(), throttleMs: 0 });
  expect(done.status).toBe('finished'); expect([...b.created].sort()).toEqual(['a', 'b', 'c', 'd', 'e'].map(u));
});
test('resuming after a browser restart ignores old ids', async () => {
  const b = new SimulatedBrowser([win('keep', 'a', 'b')]); const s = await saveTabs(db, b, all); b.closeWhere((t) => t.tabId > 1);
  const c = new AbortController(); b.afterCreate = () => c.abort(); const j = await runRestore(db, b, (await journal(b, s, undefined, 1)).id, { owner: 'x', signal: c.signal, throttleMs: 0 });
  expect(j.ops.map((o) => o.state)).toEqual(['created', 'cancelled']);
  const b2 = new SimulatedBrowser([win('z', 'zz', 'zzz')], { session: 'two' });
  const r = await runRestore(db, b2, j.id, { owner: 'y', signal: signal(), throttleMs: 0 }); expect(b2.created).toEqual([u('a'), u('b')]); expect(r.browserSession).toBe('two');
});
test('two simultaneous restores: one runs, one is refused', async () => {
  const b = new SimulatedBrowser([win('keep', 'a', 'b', 'c')], { latency: 5 }); const s = await saveTabs(db, b, all); b.closeWhere((t) => t.tabId > 1);
  const [x, y] = [await journal(b, s), await journal(b, s)];
  const r = await Promise.allSettled([runRestore(db, b, x.id, { owner: '1', signal: signal(), throttleMs: 0 }), runRestore(db, b, y.id, { owner: '2', signal: signal(), throttleMs: 0 })]);
  expect(r.map((z) => z.status).sort()).toEqual(['fulfilled', 'rejected']); expect(b.created).toHaveLength(3);
});
test('Stop ends new work, and retry handles only what is left', async () => {
  const b = new SimulatedBrowser([win('keep', 'a', 'b', 'c')]); const s = await saveTabs(db, b, all); b.closeWhere((t) => t.tabId > 1); const c = new AbortController(); b.afterCreate = () => c.abort();
  const j = await runRestore(db, b, (await journal(b, s, undefined, 1)).id, { owner: 'x', signal: c.signal, throttleMs: 0 }); expect(j.status).toBe('stopped'); expect(b.created).toHaveLength(1);
  b.afterCreate = null; b.beforeCreate = (url) => { if (url === u('b')) throw new Error('blocked'); };
  const k = await runRestore(db, b, j.id, { owner: 'x', signal: signal(), throttleMs: 0 }); expect(k.ops.map((o) => o.state)).toEqual(['created', 'failed', 'created']); expect(k.ops[1]!.error).toBe('blocked');
  b.beforeCreate = null; const l = await runRestore(db, b, j.id, { owner: 'x', signal: signal(), throttleMs: 0 }); expect(l.ops.every((o) => o.state === 'created')).toBe(true); expect(b.created).toHaveLength(3);
});
test('closing the destination window stops the restore instead of reopening it', async () => {
  const b = new SimulatedBrowser([win('keep'), win('a', 'b', 'c')]); const s = await saveTabs(db, b, all); b.closeWindow(2); let k = 0;
  b.afterCreate = () => { if (++k === 1) b.closeWindow(3); };
  const j = await runRestore(db, b, (await journal(b, s)).id, { owner: 'x', signal: signal(), throttleMs: 0 }); expect(j.status).toBe('stopped'); expect(b.created).toHaveLength(1); expect(j.ops.map((o) => o.state)).toEqual(['created', 'failed', 'cancelled']);
});
test('leases expire and old holders notice', async () => {
  expect(await acquireLease(db, 'j', 'a', 0)).toBe(true); expect(await acquireLease(db, 'j', 'b', 1000)).toBe(false); expect(await acquireLease(db, 'j', 'b', 20_000)).toBe(true); expect(await renewLease(db, 'j', 'a')).toBe(false);
});

const pausable = () => new SimulatedBrowser([win('front', 'a', 'b', { url: u('pin'), title: '', pinned: true }, { url: u('loud'), title: '', audible: true })]);
test('pause closes only ticked, unchanged, idle tabs', async () => {
  const b = pausable(); const s = await saveTabs(db, b, all); const r = await closeSaved(db, b, s.snapshot, s.savedTabs, [2, 3], []); expect(r).toEqual({ ok: true, closed: [2, 3] }); expect(b.closed).toEqual([u('a'), u('b')]);
});
test.each([['pinned', [2, 4]], ['audible', [2, 5]], ['active', [2, 1]], ['unknown', [2, 99]]])('a %s tab in the selection blocks the whole step', async (_, ids) => {
  const b = pausable(); const s = await saveTabs(db, b, all); expect((await closeSaved(db, b, s.snapshot, s.savedTabs, ids, [])).ok).toBe(false); expect(b.closed).toEqual([]);
});
test('navigation after the preview, a reused id, a new exclusion or a lost save closes nothing', async () => {
  const b = pausable(); const s = await saveTabs(db, b, all); b.navigate(3, `${u('b')}#edited`);
  expect((await closeSaved(db, b, s.snapshot, s.savedTabs, [2, 3], [])).ok).toBe(false); expect((await closeSaved(db, b, s.snapshot, s.savedTabs, [2], ['a.example'])).ok).toBe(false);
  await db.snapshots.delete(s.snapshot.id); expect(await closeSaved(db, b, s.snapshot, s.savedTabs, [2], [])).toMatchObject({ ok: false, closed: [] }); expect(b.closed).toEqual([]);
});
test('the last tab is never closed', async () => {
  const b = new SimulatedBrowser([[{ url: u('a'), title: 'A' }]]); const s = await saveTabs(db, b, all); const inv = b.inventory.bind(b); b.inventory = async () => { const i = await inv(); return { ...i, tabs: i.tabs.map((t) => ({ ...t, active: false })) }; };
  expect((await closeSaved(db, b, s.snapshot, s.savedTabs, [1], [])).ok).toBe(false); expect(b.closed).toEqual([]);
});

test('edits write new versions, go back works, history can be dropped', async () => {
  const s = await saveTabs(db, new SimulatedBrowser([win('a', 'b', 'c')]), all); const id = s.workspace.id; const f = (await W.loadWorkspace(db, id))!;
  await W.setNote(db, s.snapshot.entries[0]!.id, 'hello'); await W.removeLinks(db, f, [s.snapshot.entries[0]!.id]);
  expect((await W.loadWorkspace(db, id))!.snapshot.entries).toHaveLength(2); expect(await db.snapshots.get(s.snapshot.id)).toEqual(s.snapshot);
  await W.goBackTo(db, id, s.snapshot.id); expect((await W.loadWorkspace(db, id))!.snapshot.entries).toHaveLength(3); expect((await W.history(db, id)).map((x) => x.origin)).toEqual(['rollback', 'edit', 'capture']);
  expect(await W.dropHistory(db, id)).toBe(2); expect((await W.loadWorkspace(db, id))!.snapshot.entries).toHaveLength(3); expect(await db.notes.count()).toBe(1);
  await expect(W.removeLinks(db, (await W.loadWorkspace(db, id))!, s.snapshot.entries.map((e) => e.id))).rejects.toThrow(/at least one/);
});
test('moving links between workspaces is all or nothing', async () => {
  const a = await saveTabs(db, new SimulatedBrowser([win('a', 'b')]), all), b = await saveTabs(db, new SimulatedBrowser([win('c')]), all);
  await W.moveLinks(db, (await W.loadWorkspace(db, a.workspace.id))!, b.workspace.id, [a.snapshot.entries[0]!.id]); expect((await W.loadWorkspace(db, b.workspace.id))!.snapshot.entries.map((e) => e.url)).toEqual([u('c'), u('a')]);
  await expect(W.moveLinks(db, (await W.loadWorkspace(db, a.workspace.id))!, b.workspace.id, [a.snapshot.entries[1]!.id])).rejects.toThrow(); expect((await W.loadWorkspace(db, a.workspace.id))!.snapshot.entries).toHaveLength(1);
});
test('delete removes everything derived, undo brings it back, vectors go stale', async () => {
  const b = new SimulatedBrowser([win('a', 'b')]); const s = await saveTabs(db, b, all); await saveExcerpt(db, b, 1, u('a'), { excludedSites: [], noTextSites: [], keepDays: 7 }); await W.setNote(db, s.snapshot.entries[0]!.id, 'n');
  for (const k of (await neededTexts(db)).keys()) await db.vectors.put({ key: k, dim: 1, data: new Float32Array(1), spans: [0, 1] }); expect(await db.vectors.count()).toBe(3);
  const d = await W.deleteWorkspace(db, s.workspace.id); for (const t of [db.workspaces, db.snapshots, db.arrangements, db.notes, db.excerpts]) expect(await t.count()).toBe(0);
  expect(await pruneVectors(db)).toBe(3); await W.undoDelete(db, d); expect((await W.loadWorkspace(db, s.workspace.id))!.snapshot).toEqual(s.snapshot); expect(await db.excerpts.count()).toBe(1);
  await W.clearEverything(db); for (const t of db.tables) expect(await t.count()).toBe(0);
});
test('damaged records are set aside and the previous version is used', async () => {
  const s = await saveTabs(db, new SimulatedBrowser([win('a', 'b')]), all); const v = await W.removeLinks(db, (await W.loadWorkspace(db, s.workspace.id))!, [s.snapshot.entries[0]!.id]);
  await db.table('snapshots').put({ id: v, workspaceId: s.workspace.id, entries: 'broken' }); await db.table('workspaces').put({ id: 'bad', name: 4 });
  expect((await W.loadWorkspace(db, s.workspace.id))!.snapshot.id).toBe(s.snapshot.id); expect(await W.listWorkspaces(db)).toHaveLength(1); expect(await db.damaged.count()).toBe(2);
});
test('version 1 data upgrades without loss', async () => {
  const name = `old-${Math.random()}`; const old = new Dexie(name); old.version(1).stores({ workspaces: 'id, updatedAt', snapshots: 'id, workspaceId', notes: 'entryId' });
  await old.table('snapshots').add({ id: 's', schemaVersion: 1, workspaceId: 'w', capturedAt: 5, entries: [{ id: 'e', url: u('a'), title: 'A' }, { id: 'f', url: u('b'), title: 'B', pinned: true }] });
  await old.table('workspaces').add({ id: 'w', name: 'Old', createdAt: 1, updatedAt: 2, currentSnapshotId: 's' }); await old.table('notes').add({ entryId: 'e', text: 'kept', updatedAt: 1 }); old.close();
  const next = new TabMindDB(name); const f = (await W.loadWorkspace(next, 'w'))!; expect(f.workspace).toMatchObject({ name: 'Old', named: true }); expect(f.snapshot).toMatchObject({ schemaVersion: 2, origin: 'capture' }); expect(f.snapshot.entries.map((e) => [e.url, e.order, e.pinned])).toEqual([[u('a'), 0, false], [u('b'), 1, true]]); expect((await next.notes.get('e'))!.text).toBe('kept');
});

test('export is minimal; import validates, previews and dedupes', async () => {
  const s = await saveTabs(db, new SimulatedBrowser([win('a', { url: `${u('b')}?token=SECRET&v=1`, title: 'B' })]), { ...all, name: 'Trip' }); await W.setNote(db, s.snapshot.entries[0]!.id, 'private note');
  const { file, shortened } = await exportWorkspaces(db, { fullAddresses: false, notes: false }); const text = JSON.stringify(file); expect(shortened).toBe(1); expect(text).not.toMatch(/SECRET|private note/); expect(text).not.toContain(s.workspace.id);
  expect(JSON.stringify((await exportWorkspaces(db, { fullAddresses: true, notes: true })).file)).toMatch(/SECRET.*|private note/);
  expect((await previewImport(db, text)).workspaces[0]!.duplicate).toBe('Trip');
  const other = new TabMindDB(`o-${Math.random()}`); const p = await previewImport(other, text); expect(p.workspaces[0]).toMatchObject({ count: 2, duplicate: null }); const [w] = await runImport(other, p.workspaces); expect((await W.loadWorkspace(other, w!.id))!.snapshot.entries.map((e) => e.url)).toEqual([u('a'), `${u('b')}?v=1`]); expect((await previewImport(other, text)).workspaces[0]!.duplicate).toBe('Trip');
  for (const bad of ['{', '{}', '{"format":"tabmind-export","version":9,"workspaces":[]}', JSON.stringify({ ...file, workspaces: [] })]) await expect(previewImport(db, bad)).rejects.toThrow();
  const evil = { ...file, workspaces: [{ ...file.workspaces[0]!, links: [{ url: 'javascript:alert(1)', title: 'x' }, { url: 'file:///etc/passwd', title: 'y' }, { url: u('ok'), title: 'z' }] }] }; expect((await previewImport(db, JSON.stringify(evil))).workspaces[0]).toMatchObject({ count: 1, skipped: 2 });
});
test('page text respects exclusions, expiry and navigation', async () => {
  const b = new SimulatedBrowser([win('a', 'b')]); const rules = { excludedSites: ['b.example'], noTextSites: [] as string[], keepDays: 7 };
  const x = await saveExcerpt(db, b, 1, u('a'), rules, 1000); expect(x.expiresAt).toBe(1000 + 7 * 864e5); await expect(saveExcerpt(db, b, 2, u('b'), rules)).rejects.toThrow(/excluded/); await expect(saveExcerpt(db, b, 1, u('other'), rules)).rejects.toThrow(/moved/);
  expect(excerptBlock(u('a'), { ...rules, noTextSites: ['a.example'] })).toMatch(/turned off/); expect(await purgeExpired(db, x.expiresAt!)).toBe(1);
});
test('counts hold totals only', async () => {
  await recordResume(db, 3, +new Date(2026, 0, 1, 9)); await recordResume(db, 1, +new Date(2026, 0, 1, 20)); await recordResume(db, 1, +new Date(2026, 0, 2, 9)); expect(await readCounters(db)).toMatchObject({ restores: 3, linksOpened: 5, resumeDays: 2 });
  const out = JSON.parse(await exportCounters(db)); expect(out).toMatchObject({ repeatUse: true, activated: false }); expect(JSON.stringify(out)).not.toMatch(/2026|example/); expect(vectorKey('x')).toContain('p1');
});
