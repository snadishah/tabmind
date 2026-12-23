import { readFileSync } from 'node:fs';
import { expect, test, wordsOnly, type Ext } from './fixtures';

/* The controls the journeys pass by: every way out of a dialog, and the group and row actions inside a saved workspace. */
const demo = async (ext: Ext, hash = '') => { const p = await ext.open(`organizer.html?demo${hash}`); await expect(p.getByRole('heading', { level: 1 })).toBeVisible(); return p; };
type P = Awaited<ReturnType<typeof demo>>;
const ready = async (p: P) => { await p.getByRole('radio', { name: 'All windows' }).check({ force: true }); await expect(p.getByRole('button', { name: /^Options for/ }).first()).toBeVisible(); };
const save = async (p: P, name: string) => { await p.getByRole('button', { name: /^Save \d+ tabs?$/ }).click(); await p.getByLabel('Name').fill(name); await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click(); await expect(p.getByRole('heading', { level: 1 })).toContainText(name); };
const menu = async (p: P, item: string) => { await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: item }).click(); };
const still = (p: P) => p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));

test('C01 every way out of a dialog changes nothing', async ({ ext }) => {
  await wordsOnly(ext); const p = await demo(ext); await ready(p); const d = p.getByRole('dialog'); const spaces = p.locator('.ws-list a');
  for (const out of ['Cancel', 'Close']) for (const open of [/^Save \d+ tabs$/, 'Pause this task…']) { await p.getByRole('button', { name: open }).click(); await d.getByRole('button', { name: out, exact: true }).click(); await expect(d).toHaveCount(0); }
  await expect(spaces).toHaveCount(0); await save(p, 'Alpha'); await expect(spaces).toHaveCount(1);
  for (const out of ['Cancel', 'Close']) for (const item of ['Export…', 'Delete…']) { await menu(p, item); await d.getByRole('button', { name: out, exact: true }).click(); await expect(d).toHaveCount(0); }
  await p.locator('main li').getByRole('checkbox').first().check(); await p.getByRole('button', { name: 'Open selected…' }).click(); await d.getByLabel('Open in').selectOption({ index: 1 }); await d.getByLabel('Saved more than once').selectOption({ index: 1 }); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(d).toHaveCount(0);
  await p.getByRole('link', { name: 'Settings' }).click(); for (const open of ['Export all…', 'Import…', /^Delete all demo data/]) { await p.getByRole('button', { name: open }).click(); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(d).toHaveCount(0); }
  await expect(spaces).toHaveCount(1); await p.getByRole('navigation').getByRole('link', { name: /Demo tabs/ }).click(); await expect(p.getByRole('button', { name: 'Save 38 tabs' })).toBeVisible();
});

test('C02 a saved workspace has the same group actions as open tabs', async ({ ext }) => {
  await wordsOnly(ext); const p = await demo(ext); await ready(p); await save(p, 'Alpha'); const names = async () => (await p.getByRole('button', { name: /^Options for/ }).evaluateAll((x) => x.map((e) => e.getAttribute('aria-label')!.slice(12)))); const [a, b] = await names() as [string, string]; const A = () => p.getByRole('region', { name: a, exact: true }); const links = (r: ReturnType<typeof A>) => r.getByRole('checkbox').count();
  await p.getByRole('button', { name: `Keep ${a}`, exact: true }).click(); await expect(p.getByRole('button', { name: `Keep ${a}`, exact: true })).toHaveCount(0);
  await p.getByRole('button', { name: `Dismiss ${b}`, exact: true }).click(); await expect(p.getByRole('button', { name: `Options for ${b}`, exact: true })).toHaveCount(0); await p.getByRole('button', { name: 'Undo' }).click(); await expect(p.getByRole('button', { name: `Options for ${b}`, exact: true })).toBeVisible(); await still(p);
  const n = await links(A()); await A().getByRole('button', { name: /^Move / }).first().click(); await p.getByRole('menuitem', { name: b, exact: true }).click(); await expect.poll(() => links(A())).toBe(n - 1); await still(p);
  await A().getByRole('checkbox').first().check(); await p.getByRole('button', { name: 'Clear', exact: true }).click(); await expect(p.locator('.selection')).toHaveCount(0);
  await A().getByRole('checkbox').first().check(); await p.getByRole('button', { name: /Move to…/ }).click(); await p.getByRole('menuitem', { name: 'Unsorted' }).click(); await expect.poll(() => links(A())).toBe(n - 2); await still(p);
  await A().getByRole('checkbox').first().check(); await p.getByRole('button', { name: /Move to…/ }).click(); await p.getByRole('menuitem', { name: 'New group' }).click(); await p.getByLabel('Group name').fill('Picked'); await p.keyboard.press('Enter'); await expect(p.getByRole('region', { name: 'Picked', exact: true }).getByRole('checkbox')).toHaveCount(1);
  await p.getByRole('button', { name: 'Picked (rename)' }).click(); await p.getByLabel('Group name').fill('Chosen'); await p.keyboard.press('Enter'); await expect(p.getByRole('region', { name: 'Chosen', exact: true })).toBeVisible(); await p.getByRole('button', { name: 'Options for Chosen' }).click(); await p.getByRole('menuitem', { name: 'Ungroup' }).click(); await expect(p.getByRole('region', { name: 'Chosen', exact: true })).toHaveCount(0);
  await p.getByRole('button', { name: 'Suggest groups' }).click(); await expect(p.getByRole('button', { name: `Options for ${a}`, exact: true })).toBeVisible(); await p.getByRole('button', { name: 'Dismiss message' }).last().click();
  await p.getByRole('heading', { level: 1 }).getByRole('button').click(); await p.getByLabel('Workspace name').fill('Renamed in place'); await p.keyboard.press('Enter'); await expect(p.getByRole('navigation').getByRole('link', { name: /Renamed in place/ })).toBeVisible();
});

test('C03 scope, dates and skip link work from every page', async ({ ext }) => {
  await wordsOnly(ext); const p = await demo(ext); await ready(p); await p.getByRole('radio', { name: 'This window' }).check({ force: true }); await expect(p.getByRole('button', { name: 'Save 13 tabs' })).toBeVisible(); await p.getByRole('radio', { name: 'All windows' }).check({ force: true }); await save(p, 'Alpha'); await menu(p, 'Archive'); await expect(p.locator('.ws-list a')).toHaveCount(0);
  for (const page of ['#/settings', '#/archived', '#/']) { await p.goto('about:blank'); const q = p; await q.goto(`chrome-extension://${ext.id}/organizer.html?demo${page}`); await expect(q.getByRole('heading', { level: 1 })).toBeVisible(); await q.getByRole('link', { name: 'Skip to links' }).press('Enter'); expect(await q.evaluate(() => document.activeElement?.id)).toBe('main'); await q.getByRole('searchbox').fill('routing'); await q.getByLabel('Saved when').selectOption('Today'); await expect(q.getByRole('heading', { name: 'Search' })).toBeVisible(); await q.getByRole('button', { name: 'Clear search' }).click(); await expect(q.getByRole('searchbox')).toHaveValue(''); }
  await p.goto(`chrome-extension://${ext.id}/organizer.html?demo#/archived`); await p.getByRole('main').getByRole('link', { name: 'Alpha' }).click(); await expect(p.getByRole('heading', { level: 1 })).toContainText('Alpha');
});

test('C04 exports hold what was ticked', async ({ ext }) => {
  await wordsOnly(ext); const p = await demo(ext); await ready(p); await save(p, 'Alpha'); await p.getByRole('button', { name: /Add a note/ }).click(); await p.getByLabel('Workspace note').fill('private thought'); await p.waitForTimeout(700); const d = p.getByRole('dialog');
  const file = async (notes: boolean) => { await d.getByRole('checkbox', { name: 'Include my notes' }).setChecked(notes, { force: true }); await d.getByRole('checkbox', { name: /Keep full addresses/ }).setChecked(notes, { force: true }); const [f] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: /^Export \d+ links/ }).click()]); return readFileSync(await f.path(), 'utf8'); };
  await menu(p, 'Export…'); const without = await file(false); await menu(p, 'Export…'); const withNotes = await file(true); expect(without).not.toContain('private thought'); expect(withNotes).toContain('private thought');
  await p.getByRole('link', { name: 'Settings' }).click(); for (const notes of [false, true]) { await p.getByRole('button', { name: 'Export all…' }).click(); expect(JSON.parse(await file(notes))).toBeTruthy(); }
});

test('C07 closing a running or finished restore, pausing into a workspace, first-run link', async ({ ext }) => {
  await wordsOnly(ext); const first = await ext.open('organizer.html'); await first.getByRole('link', { name: /made-up tabs/ }).click(); await expect(first.locator('.demo-bar')).toBeVisible(); await first.close();
  const p = await demo(ext); await ready(p); const d = p.getByRole('dialog'); await save(p, 'Alpha'); await p.getByRole('navigation').getByRole('link', { name: /Demo tabs/ }).click(); await ready(p); await p.getByRole('button', { name: 'Pause this task…' }).click(); await d.getByLabel('Save to').selectOption(await d.getByLabel('Save to').locator('option').filter({ hasText: 'Alpha' }).first().getAttribute('value') as string); await d.getByRole('button', { name: 'Save and review' }).click(); await d.getByRole('button', { name: 'Keep all tabs open' }).click(); await expect(d).toHaveCount(0); await expect(p.locator('.ws-list a')).toHaveCount(1); await expect(p.getByText(/38 links, saved .*all open now/)).toBeVisible();
  await p.locator('.demo-bar').getByRole('button', { name: 'Skip to next morning' }).click(); await p.locator('.ws-list a').click(); await p.getByRole('button', { name: 'Restore missing…' }).click(); await d.getByRole('button', { name: 'Open 34 links' }).click(); await expect(d).toContainText(/[2-9] of 34 opened/); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(d).toHaveCount(0);
  // Closing the window doesn't stop the work. The strip carries on and has its own Stop.
  const strip = p.locator('.strip'); await expect(strip).toContainText(/Opening links: \d+ of 34/); await strip.getByRole('button', { name: 'Stop' }).click(); await expect(strip.getByText(/Opening links/)).toHaveCount(0);
  // Stop inside the dialog, then leave it both ways.
  for (const out of ['Done', 'Close']) { await p.getByRole('button', { name: 'Restore missing…' }).click(); await d.getByRole('button', { name: /^Open \d+ links/ }).click(); await expect(d).toContainText(/[1-9]\d* of \d+ opened/); await d.getByRole('button', { name: 'Stop' }).click(); await expect(d.getByRole('heading', { name: 'Partly restored' })).toBeVisible(); await d.getByRole('button', { name: out, exact: true }).click(); await expect(d).toHaveCount(0); }
  const missing = p.locator('.map .missing'); await expect.poll(() => missing.count()).toBeLessThan(34); const left = await missing.count(); expect(left).toBeGreaterThan(0);
  await p.getByRole('button', { name: 'Restore missing…' }).click(); await d.getByRole('button', { name: `Open ${left} link`, exact: false }).click(); await expect(d.getByRole('heading', { name: 'Restored' })).toBeVisible({ timeout: 30_000 }); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(p.locator('.map .missing')).toHaveCount(0);
});

test('C05 real tabs: what can’t be saved is listed, and an interrupted restore can be left', async ({ ext }) => {
  await wordsOnly(ext); await ext.make([ext.site('keep', 'Keep')]); const many = await ext.make(Array.from({ length: 12 }, (_, i) => ext.site(`s${i}`, `Page-${i}`))); const p = await ext.open('organizer.html'); await p.getByRole('radio', { name: 'All windows' }).check({ force: true });
  const list = p.getByText(/^\d+ tabs? can’t be saved$/); await list.click(); await expect(p.locator('details.left li').first()).toBeVisible();
  await p.getByRole('button', { name: 'Save 13 tabs' }).click(); await p.getByLabel('Name').fill('Half'); await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click(); await expect(p.getByRole('heading', { level: 1 })).toContainText('Half'); await ext.sw.evaluate((ids) => (globalThis as unknown as { chrome: { tabs: { remove(x: number[]): Promise<void> } } }).chrome.tabs.remove(ids), many);
  const other = await ext.open('organizer.html'); await p.getByRole('button', { name: 'Restore missing…' }).click(); await p.getByRole('dialog').getByLabel('Open in').selectOption({ label: 'This window' }); await p.getByRole('button', { name: 'Open 12 links' }).click(); await expect(p.getByText(/^[3-6] of 12 opened/)).toBeVisible(); await p.close();
  const strip = other.getByText(/stopped partway/); await expect(strip).toBeVisible({ timeout: 25_000 }); const before = (await ext.tabs()).length; await other.getByRole('button', { name: 'Leave it' }).click(); await expect(strip).toHaveCount(0); await other.reload(); await expect(other.getByRole('heading', { level: 1 })).toBeVisible(); await expect(strip).toHaveCount(0); expect(await ext.tabs()).toHaveLength(before);
});

test('C06 the language model loads on request', async ({ ext }) => {
  const p = await demo(ext, '#/settings'); await p.getByRole('button', { name: 'Load now' }).click(); await expect(p.getByRole('button', { name: 'Load now' })).toHaveCount(0, { timeout: 30_000 }); await expect(p.getByRole('main')).toContainText(/Ready|loaded/i, { timeout: 30_000 });
});

test('C08 repeated controls work where they repeat', async ({ ext }) => {
  await wordsOnly(ext); const p = await demo(ext); await ready(p); const d = p.getByRole('dialog'); const skip = () => p.locator('.demo-bar').getByRole('button', { name: 'Skip to next morning' });
  await p.getByRole('region').getByRole('button', { name: / \(rename\)$/ }).first().click(); await p.getByLabel('Group name').fill('In place'); await p.keyboard.press('Enter'); await expect(p.getByRole('button', { name: 'Options for In place' })).toBeVisible();
  await p.locator('main li').first().getByRole('button').first().click(); await p.getByRole('button', { name: 'Save page text…' }).click(); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(d).toHaveCount(0); await p.getByRole('button', { name: 'Close details' }).click();
  await p.getByRole('button', { name: 'Pause this task…' }).click(); await d.getByLabel('Name').fill('Alpha'); await d.getByRole('button', { name: 'Save and review' }).click(); await d.locator('li').getByRole('checkbox', { disabled: false }).first().check(); await d.getByLabel(/I’ve checked/).check(); await d.getByRole('button', { name: 'Close 1 tab' }).click(); await expect(d.getByRole('heading', { name: 'Closed 1 tab' })).toBeVisible(); await d.getByRole('button', { name: 'Close', exact: true }).click(); await expect(p.getByRole('heading', { level: 1 })).toContainText('Alpha');
  await p.reload(); await expect(p.getByRole('heading', { level: 1 })).toContainText('Alpha'); await p.getByRole('link', { name: 'Skip to links' }).press('Enter'); expect(await p.evaluate(() => document.activeElement?.id)).toBe('main');
  await p.getByRole('link', { name: 'Settings' }).click(); await skip().click(); await expect(p.locator('.rail').getByRole('link', { name: /Demo tabs/ })).toContainText('4');
  await p.locator('.ws-list a').click(); await menu(p, 'Archive'); await p.getByRole('link', { name: /Archived/ }).click(); await p.reload(); await skip().click(); await expect(p.locator('.rail').getByRole('link', { name: /Demo tabs/ })).toContainText('4');
});
