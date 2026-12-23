import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXT, expect, launch, test, wordsOnly, type Ext, type Tab } from './fixtures';

const urls = (t: Tab[]) => t.map((x) => x.url).sort();
const shape = (t: Tab[]) => t.map((x) => [x.id, x.windowId, x.url, x.pinned]).sort();
test.beforeEach(async ({ ext }) => { await wordsOnly(ext); });
const close = (ext: Ext, ids: number[]) => ext.sw.evaluate((x) => (globalThis as any).chrome.tabs.remove(x), ids); // eslint-disable-line @typescript-eslint/no-explicit-any

async function saveAll(ext: Ext, name: string) {
  const p = await ext.open('organizer.html');
  await p.getByRole('radio', { name: 'All windows' }).check({ force: true });
  await p.getByRole('button', { name: /^Save \d+ tabs?$/ }).click();
  await p.getByLabel('Name').fill(name);
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(p.getByRole('heading', { level: 1 })).toContainText(name);
  return p;
}

test('T01 save, close by hand, restore only what is missing, twice', async ({ ext }) => {
  const a = ext.site('alpha', 'Routing-notes'), b = ext.site('beta', 'Lab'), c = ext.site('gamma', 'Page#one'), d = ext.site('gamma', 'Page#two');
  const [ia, ib, , idd] = await ext.make([a, b, c, d]);
  const w2 = await ext.make([a, b], { window: true });
  await ext.make([ext.site('pin', 'Pinned')], { pinned: true });
  const before = shape(await ext.tabs());
  const p = await saveAll(ext, 'Networks');
  expect(shape(await ext.tabs()), 'saving changed no tab').toEqual(before);
  await expect(p.getByText('7 links, saved')).toBeVisible();
  await close(ext, [ib!, idd!, w2[1]!]);
  await expect(p.getByText('3 not open')).toBeVisible();
  await p.getByRole('button', { name: 'Restore missing…' }).click();
  const dlg = p.getByRole('dialog');
  await expect(dlg.getByText('4 already open')).toBeVisible();
  await expect(dlg.getByText('Second copy')).toHaveCount(1);
  await dlg.getByLabel('Open in').selectOption({ label: 'This window' });
  await dlg.getByRole('button', { name: 'Open 3 links' }).click();
  await expect(dlg.getByText('Opened 3 links.')).toBeVisible();
  expect(urls(await ext.tabs())).toEqual(before.map((x) => x[2]).sort());
  expect((await ext.tabs()).find((t) => t.id === ia)).toBeTruthy();
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(p.getByText('all open now')).toBeVisible();
  await p.getByRole('button', { name: 'Restore…' }).click();
  await expect(dlg.getByText('There is nothing to restore.')).toBeVisible();
  await expect(dlg.getByRole('button', { name: /^Open 0 links/ })).toHaveAttribute('aria-disabled', 'true');
  await dlg.getByRole('button', { name: /^Open 0 links/ }).click({ force: true });
  expect((await ext.tabs()).length).toBe(before.length);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
});

test('T02 a redirected page is reported as moved on and not opened again', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'Stay')]);
  const r = await ext.make([ext.site('beta', 'Leave')]);
  const p = await saveAll(ext, 'Redirects');
  await close(ext, r);
  await p.getByRole('button', { name: 'Restore missing…' }).click();
  const dlg = p.getByRole('dialog'); await dlg.getByRole('button', { name: 'Open 1 link' }).click(); await expect(dlg.getByText('Opened 1 link.')).toBeVisible(); await dlg.getByRole('button', { name: 'Done' }).click();
  await ext.sw.evaluate(async () => { const c = (globalThis as any).chrome; const [t] = await c.tabs.query({ url: 'http://beta.example/*' }); await c.tabs.update(t.id, { url: 'http://beta.example/redirect' }); }); // eslint-disable-line @typescript-eslint/no-explicit-any
  await expect(p.getByText('Moved on')).toBeVisible();
  await p.getByRole('button', { name: 'Restore…' }).click();
  await expect(dlg.getByText('That tab now shows beta.example/landed')).toBeVisible();
  await expect(dlg.getByRole('checkbox', { name: /Leave/ })).not.toBeChecked();
  await dlg.getByRole('button', { name: 'Close', exact: true }).click();
});

test('T03 pause: nothing closes by default, only ticked tabs close, reopen works', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two'), ext.site('gamma', 'Three')]); await ext.make([ext.site('pin', 'Pinned')], { pinned: true });
  const before = await ext.tabs();
  const p = await ext.open('organizer.html');
  await p.getByRole('button', { name: 'Pause this task…' }).click(); await p.getByLabel('Name').fill('Paused'); await p.getByRole('button', { name: 'Save and review' }).click();
  const dlg = p.getByRole('dialog', { name: /Close any of these/ }); await expect(dlg).toBeVisible();
  expect(await dlg.getByRole('checkbox', { checked: true }).count()).toBe(0); await expect(dlg.getByText('Pinned, stays open')).toBeVisible(); expect(shape(await ext.tabs())).toEqual(shape(before));
  await dlg.getByRole('checkbox', { name: 'One' }).check(); await dlg.getByRole('checkbox', { name: 'Two' }).check();
  await dlg.getByRole('button', { name: /^Close 2 tabs/ }).click({ force: true }); expect((await ext.tabs()).length, 'needs the unsaved-work confirmation').toBe(before.length);
  // A page that navigates after the preview cancels the whole step.
  await ext.sw.evaluate(async () => { const c = (globalThis as any).chrome; const [t] = await c.tabs.query({ url: 'http://beta.example/*' }); await c.tabs.update(t.id, { url: 'http://beta.example/Edited' }); await new Promise((r) => setTimeout(r, 400)); }); // eslint-disable-line @typescript-eslint/no-explicit-any
  await dlg.getByLabel('I’ve checked the ticked tabs').check(); await dlg.getByRole('button', { name: /^Close 2 tabs/ }).click();
  await expect(dlg.getByText(/Nothing was closed\./)).toBeVisible(); expect((await ext.tabs()).length).toBe(before.length); await expect(dlg.getByText('Changed since saving, stays open', { exact: true })).toBeVisible();
  await dlg.getByRole('checkbox', { name: /Tick all/ }).check(); await dlg.getByLabel('I’ve checked the ticked tabs').check(); await dlg.getByRole('button', { name: /^Close 2 tabs/ }).click();
  await expect(p.getByRole('dialog', { name: 'Closed 2 tabs' })).toBeVisible();
  expect(urls(await ext.tabs())).toEqual([ext.site('beta', 'Edited'), ext.site('pin', 'Pinned')].sort());
  await p.getByRole('button', { name: 'Reopen 2 tabs' }).click();
  await expect.poll(async () => urls(await ext.tabs())).toEqual([ext.site('alpha', 'One'), ext.site('beta', 'Edited'), ext.site('gamma', 'Three'), ext.site('pin', 'Pinned')].sort());
});

test('T04 unsupported, sign-in and excluded pages stay out of the save', async ({ ext }) => {
  await ext.sw.evaluate(() => (globalThis as any).chrome.storage.local.set({ prefs: { meaning: false, excludedSites: ['bank.example'] } })); // eslint-disable-line @typescript-eslint/no-explicit-any
  await ext.make([ext.site('alpha', 'Fine'), ext.site('my.bank', 'Balance'), ext.site('login', 'oauth/callback?code=SECRETCODE&state=1')]);
  const p = await saveAll(ext, 'Clean');
  await expect(p.getByText('1 link, saved')).toBeVisible();
  const stored = await p.evaluate(async () => { const r = indexedDB.open('tabmind'); const db = await new Promise<IDBDatabase>((ok) => { r.onsuccess = () => ok(r.result); }); const g = db.transaction('snapshots').objectStore('snapshots').getAll(); return JSON.stringify(await new Promise((ok) => { g.onsuccess = () => ok(g.result); })); });
  expect(stored).not.toMatch(/SECRETCODE|bank\.example/); expect(stored).toContain('"sign-in-link":1'); expect(stored).toContain('"excluded-site":1');
});

test('T05 Stop halts a long restore and the rest can be opened later', async ({ ext }) => {
  await ext.make([ext.site('keep', 'Keep')]); const many = await ext.make(Array.from({ length: 14 }, (_, i) => ext.site(`s${i}`, `Page-${i}`)));
  const p = await saveAll(ext, 'Many'); await close(ext, many);
  await p.getByRole('button', { name: 'Restore missing…' }).click(); const dlg = p.getByRole('dialog'); await dlg.getByLabel('Open in').selectOption({ label: 'This window' }); await dlg.getByRole('button', { name: 'Open 14 links' }).dblclick(); // the second half must not hide or stop it
  await expect(dlg.getByText(/^[2-6] of 14 opened/)).toBeVisible(); await dlg.getByRole('button', { name: 'Stop' }).click(); await expect(dlg.getByRole('heading', { name: 'Partly restored' })).toBeVisible();
  const n = (await ext.tabs()).length; expect(n).toBeLessThan(15); await p.waitForTimeout(500); expect((await ext.tabs()).length, 'nothing opens after Stop').toBe(n);
  await dlg.getByRole('button', { name: /^Try the other/ }).click(); await expect(dlg.getByText('Opened 14 links.')).toBeVisible({ timeout: 25_000 }); expect(urls(await ext.tabs())).toHaveLength(15); expect(new Set(urls(await ext.tabs())).size).toBe(15); await dlg.getByRole('button', { name: 'Done' }).click();
});

test('T06 organizer page killed mid-restore: the journal resumes without duplicates', async ({ ext }) => {
  await ext.make([ext.site('keep', 'Keep')]); const many = await ext.make(Array.from({ length: 12 }, (_, i) => ext.site(`s${i}`, `Page-${i}`)));
  const p = await saveAll(ext, 'Crash'); await close(ext, many); const other = await ext.open('organizer.html');
  await p.getByRole('button', { name: 'Restore missing…' }).click(); await p.getByRole('dialog').getByLabel('Open in').selectOption({ label: 'This window' }); await p.getByRole('button', { name: 'Open 12 links' }).click(); await expect(p.getByText(/^[3-6] of 12 opened/)).toBeVisible(); await p.close();
  await other.bringToFront(); const strip = other.getByText(/stopped partway/); await expect(strip).toBeVisible({ timeout: 25_000 }); const partial = (await ext.tabs()).length; expect(partial).toBeLessThan(13);
  await other.getByRole('button', { name: 'Open the rest' }).click(); await expect.poll(async () => (await ext.tabs()).length, { timeout: 15_000 }).toBe(13); await other.waitForTimeout(400); expect(new Set(urls(await ext.tabs())).size).toBe(13); await expect(strip).toHaveCount(0);
});

test('T07 storage failure during save explains itself and changes nothing', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); const before = shape(await ext.tabs()); const p = await ext.open('organizer.html');
  await p.evaluate(() => { const real = IDBObjectStore.prototype.add; (window as any).fix = () => { IDBObjectStore.prototype.add = real; }; IDBObjectStore.prototype.add = function () { throw new DOMException('full', 'QuotaExceededError'); }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
  await p.getByRole('button', { name: 'Pause this task…' }).click(); await p.getByRole('button', { name: 'Save and review' }).click(); const dlg = p.getByRole('dialog'); await expect(dlg.getByRole('alert')).toContainText('out of storage'); expect(shape(await ext.tabs())).toEqual(before);
  await p.evaluate(() => (window as any).fix()); await dlg.getByRole('button', { name: 'Save and review' }).click(); await expect(dlg.getByText('and checked')).toBeVisible(); await dlg.getByRole('button', { name: 'Keep all open' }).click(); expect(shape(await ext.tabs())).toEqual(before); // eslint-disable-line @typescript-eslint/no-explicit-any
});

test('T08 data survives a full browser restart, and restore still finds every link', async ({ siteServer }) => {
  const profile = mkdtempSync(join(tmpdir(), 'tabmind-restart-')); const port = (siteServer.address() as AddressInfo).port;
  let ext = await launch(profile, port); await wordsOnly(ext); await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); const p = await saveAll(ext, 'Overnight'); const hash = new URL(p.url()).hash; await ext.context.close();
  ext = await launch(profile, port); const q = await ext.open(`organizer.html${hash}`); await expect(q.getByRole('heading', { level: 1 })).toContainText('Overnight'); await expect(q.getByText('2 not open')).toBeVisible();
  await q.getByRole('button', { name: 'Restore missing…' }).click(); await q.getByRole('button', { name: 'Open 2 links' }).click(); await expect(q.getByText('Opened 2 links.')).toBeVisible(); expect(urls(await ext.tabs())).toEqual([ext.site('alpha', 'One'), ext.site('beta', 'Two')]);
  expect(ext.problems).toEqual([]); await ext.context.close(); rmSync(profile, { recursive: true, force: true });
});

test('T09 deleted workspace link shows a way back; saved links open and focus tabs', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); const p = await saveAll(ext, 'Focus'); await p.getByRole('button', { name: /^One/ }).click(); const panel = p.getByRole('complementary', { name: 'Link details' });
  await panel.getByRole('button', { name: 'Go to tab' }).click(); await expect.poll(async () => (await ext.tabs()).find((t) => t.active)?.url).toBe(ext.site('alpha', 'One'));
  await close(ext, [(await ext.tabs()).find((t) => t.url.includes('alpha'))!.id]); await panel.getByRole('button', { name: 'Open link' }).click(); await expect.poll(async () => (await ext.tabs()).filter((t) => t.url.includes('alpha')).length).toBe(1);
  await p.goto(`chrome-extension://${ext.id}/organizer.html#/w/nope`); await expect(p.getByRole('heading', { name: 'This workspace isn’t here' })).toBeVisible(); await p.getByRole('button', { name: 'Go to open tabs' }).click(); await expect(p.getByRole('heading', { name: 'Open tabs' })).toBeVisible();
});

test('T10 save as a new version, and save only selected tabs', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); const p = await saveAll(ext, 'Versions'); await ext.make([ext.site('gamma', 'Three')]);
  await p.getByRole('link', { name: /Open tabs/ }).click(); await p.getByRole('button', { name: /^Save 3 tabs/ }).click(); await p.getByLabel('Save to').selectOption({ label: 'New version of Versions' }); await expect(p.getByText('The earlier version stays')).toBeVisible(); await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click(); await expect(p.getByText('3 links, saved')).toBeVisible();
  await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: 'Versions…' }).click(); await p.getByRole('button', { name: /^Go back to version/ }).click(); await expect(p.getByText('2 links, saved')).toBeVisible(); await p.getByRole('button', { name: 'Undo' }).click(); await expect(p.getByText('3 links, saved')).toBeVisible();
  await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: 'Versions…' }).click(); await p.getByRole('button', { name: 'Delete earlier versions…' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click(); await p.getByRole('button', { name: 'Delete earlier versions…' }).click(); await p.getByRole('button', { name: 'Delete earlier versions', exact: true }).click(); await expect(p.getByRole('button', { name: /^Go back to version/ })).toHaveCount(0); await p.getByRole('button', { name: 'Close', exact: true }).click();
  await p.getByRole('link', { name: /Open tabs/ }).click(); await p.getByRole('checkbox', { name: 'Select Two' }).check(); await p.getByRole('button', { name: 'Save selected' }).click(); await p.getByLabel('Name').fill('Just one'); await p.keyboard.press('Enter'); await expect(p.getByText('1 link, saved')).toBeVisible();
});

test('T11 page text: declining access reads nothing', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'Recipe-page')]);
  const p = await ext.open('organizer.html'); await p.getByRole('button', { name: /^Recipe page/ }).click(); await p.getByRole('button', { name: 'Save page text…' }).click(); const dlg = p.getByRole('dialog'); await expect(dlg.getByText('Forms, fields, menus and editable areas are left out.')).toBeVisible();
  // Declining: the real prompt can't be driven headless, so the browser's answer is stubbed to "no" here.
  await p.evaluate(() => { const c = (window as any).chrome.permissions; c.request = async () => false; }); await dlg.getByRole('button', { name: 'Save text' }).click(); await expect(dlg.getByRole('alert')).toContainText('nothing was read'); await dlg.getByRole('button', { name: 'Not now' }).click(); // eslint-disable-line @typescript-eslint/no-explicit-any
});

test('T12 export file is minimal and imports back with duplicates marked', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One?token=TOPSECRET&v=2'), ext.site('beta', 'Two')]); const p = await saveAll(ext, 'Carry');
  await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: 'Export…' }).click(); await expect(p.getByText('1 address will lose private parts')).toBeVisible();
  const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export 2 links' }).click()]); const path = await file.path(); const text = readFileSync(path, 'utf8'); expect(file.suggestedFilename()).toMatch(/^tabmind-\d{4}-\d\d-\d\d\.json$/); expect(text).not.toContain('TOPSECRET'); expect(JSON.parse(text).workspaces[0].links).toHaveLength(2);
  await p.getByRole('button', { name: 'Import' }).click(); await p.getByLabel('Export file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') }); await expect(p.getByRole('alert')).toContainText('not valid JSON');
  await p.getByLabel('Export file').setInputFiles(path); await expect(p.getByText('Already here')).toBeVisible(); await expect(p.getByRole('checkbox', { name: /Carry/ })).not.toBeChecked(); await p.getByRole('checkbox', { name: /Carry/ }).check(); await p.getByRole('button', { name: 'Import 1 workspace' }).click(); await expect(p.getByRole('navigation').getByRole('link', { name: 'Carry' })).toHaveCount(2);
});

test('T13 page text once access is granted: read, found by search, deleted, undone', async ({ siteServer }) => {
  // The browser's own permission prompt can't be clicked by automation. This copy of the build has the site pre-granted; everything after the prompt is real.
  const dir = mkdtempSync(join(tmpdir(), 'tabmind-granted-')); cpSync(EXT, dir, { recursive: true }); const mf = join(dir, 'manifest.json'); const m = JSON.parse(readFileSync(mf, 'utf8')); m.host_permissions = ['http://alpha.example/*']; writeFileSync(mf, JSON.stringify(m));
  const profile = mkdtempSync(join(tmpdir(), 'tabmind-p-')); const ext = await launch(profile, (siteServer.address() as AddressInfo).port, dir); await wordsOnly(ext); await ext.make([ext.site('alpha', 'Recipe-page')]);
  const p = await ext.open('organizer.html'); await p.getByRole('button', { name: /^Recipe page/ }).click(); await p.getByRole('button', { name: 'Save page text…' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Save text' }).click(); await expect(p.getByText(/marmalade timing/).first()).toBeVisible();
  await p.getByRole('searchbox').fill('marmalade'); await expect(p.getByRole('main').getByRole('button', { name: /Recipe page/ })).toBeVisible();
  await p.screenshot({ path: '.artifacts/excerpt.png' }); await p.getByRole('main').getByRole('button', { name: /Recipe page/ }).click(); await p.getByRole('button', { name: 'Delete page text' }).click(); await p.getByRole('searchbox').fill('marmalade timing'); await expect(p.getByRole('main').getByRole('button', { name: /Recipe page/ })).toHaveCount(0); await p.getByRole('button', { name: 'Undo' }).click(); await expect(p.getByRole('main').getByRole('button', { name: /Recipe page/ })).toBeVisible();
  await p.getByRole('link', { name: 'Settings' }).click(); await p.getByRole('button', { name: /Delete all page text/ }).click(); await p.getByRole('searchbox').fill('marmalade'); await expect(p.getByRole('main').getByRole('button', { name: /Recipe page/ })).toHaveCount(0); expect(ext.problems).toEqual([]); await ext.context.close(); for (const d of [dir, profile]) rmSync(d, { recursive: true, force: true });
});

test('T14 upgrading to a newer version keeps every workspace', async ({ siteServer }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tabmind-up-')), profile = mkdtempSync(join(tmpdir(), 'tabmind-p-')); cpSync(EXT, dir, { recursive: true }); const port = (siteServer.address() as AddressInfo).port;
  let ext = await launch(profile, port, dir); await wordsOnly(ext); await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); const id = ext.id; await saveAll(ext, 'Before upgrade'); await ext.context.close();
  const mf = join(dir, 'manifest.json'); const m = JSON.parse(readFileSync(mf, 'utf8')); m.version = '9.0.0'; writeFileSync(mf, JSON.stringify(m)); ext = await launch(profile, port, dir); expect(ext.id).toBe(id); const p = await ext.open('organizer.html'); expect(await p.evaluate(() => (globalThis as any).chrome.runtime.getManifest().version)).toBe('9.0.0'); // eslint-disable-line @typescript-eslint/no-explicit-any
  await p.getByRole('navigation').getByRole('link', { name: 'Before upgrade' }).click(); await expect(p.getByText('2 links, saved')).toBeVisible(); expect(ext.problems).toEqual([]); await ext.context.close(); for (const d of [dir, profile]) rmSync(d, { recursive: true, force: true });
});

test('T15 restore choices: copies, windows, pins and unticked links', async ({ ext }) => {
  await ext.make([ext.site('keep', 'Keep')]); const a = [ext.site('alpha', 'One'), ext.site('alpha', 'One')]; const w1 = await ext.make(a, { window: true }), w2 = await ext.make([ext.site('beta', 'Two'), ext.site('gamma', 'Three')], { window: true }); const pin = await ext.make([ext.site('pin', 'Pin')], { pinned: true });
  const p = await saveAll(ext, 'Choices'); await close(ext, [...w1, ...w2, ...pin]); await expect(p.getByText('5 not open')).toBeVisible(); await p.getByRole('button', { name: 'Restore missing…' }).click(); const dlg = p.getByRole('dialog');
  await expect(dlg.getByRole('button', { name: 'Open 5 links' })).toBeVisible(); await dlg.getByLabel('Saved more than once').selectOption('one-of-each'); await expect(dlg.getByRole('button', { name: 'Open 4 links' })).toBeVisible(); await dlg.getByRole('checkbox', { name: /Three/ }).uncheck(); await dlg.getByRole('button', { name: 'Open 3 links' }).click(); await expect(dlg.getByText('Opened 3 links.')).toBeVisible({ timeout: 20_000 });
  const t = await ext.tabs(); expect(urls(t)).toEqual([ext.site('alpha', 'One'), ext.site('beta', 'Two'), ext.site('keep', 'Keep'), ext.site('pin', 'Pin')].sort()); const win = (part: string) => t.find((x) => x.url.includes(part))!; expect(win('alpha').windowId).not.toBe(win('beta').windowId); expect(win('pin').pinned).toBe(true); await dlg.getByRole('button', { name: 'Done' }).click(); await expect(p.getByText('2 not open')).toBeVisible();
});

test('T16 closing the target window mid-restore stops cleanly', async ({ ext }) => {
  await ext.make([ext.site('keep', 'Keep')]); const many = await ext.make(Array.from({ length: 14 }, (_, i) => ext.site(`s${i}`, `Page-${i}`))); const p = await saveAll(ext, 'Gone'); await close(ext, many); await p.getByRole('button', { name: 'Restore missing…' }).click(); const dlg = p.getByRole('dialog'); await dlg.getByRole('button', { name: 'Open 14 links' }).click(); await expect(dlg.getByText(/^[3-6] of 14 opened/)).toBeVisible();
  await ext.sw.evaluate(async () => { const c = (globalThis as any).chrome; const [t] = await c.tabs.query({ url: 'http://s0.example/*' }); await c.windows.remove(t.windowId); }); await expect(dlg.getByRole('heading', { name: 'Partly restored' })).toBeVisible({ timeout: 15_000 }); await expect(dlg.getByText(/The window was closed/)).toBeVisible(); expect(urls(await ext.tabs())).toEqual([ext.site('keep', 'Keep')]); // eslint-disable-line @typescript-eslint/no-explicit-any
});
