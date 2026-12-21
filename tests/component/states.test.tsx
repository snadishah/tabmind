// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TabMindDB } from '../../src/db/database';
import { planRestore } from '../../src/domain/restore';
import { SimulatedBrowser } from '../../src/platform/simulated';
import { DEFAULT_PREFS } from '../../src/services/prefs';
import { saveTabs } from '../../src/services/save';
import { Button, EditableText, toast, Toasts, undoLast } from '../../src/ui/bits';
import { EnvProvider, type Env } from '../../src/ui/env';
import { useRestore } from '../../src/ui/restoring';

afterEach(cleanup);
test('a button with a reason stays focusable, says why, and does nothing', async () => {
  const go = vi.fn(); render(<Button why="Nothing is ticked" onClick={go}>Open 0 links</Button>); const b = screen.getByRole('button', { name: /Open 0 links ?\. Unavailable: Nothing is ticked/ });
  await userEvent.click(b); expect(go).not.toHaveBeenCalled(); expect(document.activeElement).toBe(b); expect(b.getAttribute('aria-disabled')).toBe('true');
});
test('editable text: Enter saves once, Escape and unchanged text save nothing', async () => {
  const save = vi.fn(); const T = () => { const [e, set] = useState(false); return <EditableText value="Lab" label="Name" editing={e} setEditing={set} onSave={save} />; }; render(<T />);
  const edit = async (keys: string) => { await userEvent.click(screen.getByRole('button')); await userEvent.keyboard(keys); };
  await edit('Lab 2{Enter}'); expect(save.mock.calls).toEqual([['Lab 2']]); await edit('Nope{Escape}'); await edit('{Enter}'); await edit('   {Enter}'); expect(save).toHaveBeenCalledTimes(1); expect(screen.getByRole('button').textContent).toContain('Lab');
});
test('undo runs newest first and each change only once', async () => {
  const log: string[] = []; render(<Toasts />); act(() => { toast('First', { undo: () => log.push('first') }); toast('Second', { undo: () => log.push('second') }); });
  expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1); await act(async () => { await undoLast(); await undoLast(); expect(await undoLast()).toBe(false); }); expect(log).toEqual(['second', 'first']);
});

let db: TabMindDB; let b: SimulatedBrowser;
beforeEach(() => { db = new TabMindDB(`c-${Math.random()}`); b = new SimulatedBrowser([Array.from({ length: 6 }, (_, i) => ({ url: `https://s${i}.example/`, title: `P${i}` })), [{ url: 'https://keep.example/', title: 'Keep' }]], { latency: 15 }); });
const wrap = ({ children }: { children: ReactNode }) => <EnvProvider value={{ demo: false, db, tabs: b, encoder: null, pageId: 'me', prefs: DEFAULT_PREFS, setPrefs: async () => undefined } satisfies Env}>{children}</EnvProvider>;
const prepare = async () => {
  const s = await saveTabs(db, b, { scope: { kind: 'all-windows' }, excludedSites: [] }); b.closeWhere((t) => t.url.startsWith('https://s')); const entries = planRestore(s.snapshot.entries, (await b.inventory()).tabs, new Map()).filter((r) => r.selected).map((r) => r.entry);
  return { workspaceId: s.workspace.id, snapshotId: s.snapshot.id, entries, keepWindows: false, destination: { kind: 'new' as const } };
};
test('restore states: idle, running, stopped, resumed, finished', async () => {
  const x = await prepare(); expect(x.entries).toHaveLength(6); const { result } = renderHook(() => useRestore(), { wrapper: wrap }); expect(result.current.run).toEqual({ journal: null, running: false, error: null });
  act(() => { void result.current.start(x); void result.current.start(x); }); expect(result.current.run.running).toBe(true);
  await waitFor(() => expect(result.current.run.journal?.ops.filter((o) => o.state === 'created').length).toBeGreaterThanOrEqual(2)); act(() => result.current.stop()); await waitFor(() => expect(result.current.run.running).toBe(false)); expect(result.current.run.journal!.status).toBe('stopped'); expect(await db.journals.count(), 'the second start was ignored').toBe(1);
  await act(async () => { await result.current.resume(result.current.run.journal!.id); }); expect(result.current.run.journal!.status).toBe('finished'); expect(b.created).toHaveLength(6); act(() => result.current.clear()); expect(result.current.run.journal).toBeNull();
}, 15_000);
test('a restore held by another page is refused with a reason', async () => {
  const x = await prepare(); await db.leases.put({ name: 'restore', owner: 'other', expiresAt: Date.now() + 9000 }); const { result } = renderHook(() => useRestore(), { wrapper: wrap }); await act(async () => { await result.current.start(x); }); expect(result.current.run.error).toMatch(/Another restore is still running/); expect(b.created).toHaveLength(0);
});
