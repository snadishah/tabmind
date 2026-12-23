import { writeFileSync } from 'node:fs';
import { expect, test, toolbarPopup, wordsOnly } from './fixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
test.beforeEach(async ({ ext }) => { await wordsOnly(ext); });
test('P01 first run: search has focus, save works, tabs untouched, workspace opens', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'Routing-notes'), ext.site('beta', 'Lab')]); const before = await ext.tabs(); const p = await ext.open('popup.html');
  await expect(p.getByRole('searchbox')).toBeFocused(); await expect(p.getByText('Try the demo')).toBeVisible(); await expect(p.locator('strong').getByText(/^\d+ tabs$/)).toBeVisible();
  await p.getByRole('button', { name: 'Save current window' }).dblclick(); await expect(p.getByText('Saved 2 links', { exact: true })).toBeVisible(); expect(await ext.tabs()).toEqual(before);
  const count = await p.evaluate(async () => (await indexedDB.databases()).length && new Promise((ok) => { const r = indexedDB.open('tabmind'); r.onsuccess = () => { const q = r.result.transaction('workspaces').objectStore('workspaces').count(); q.onsuccess = () => ok(q.result); }; })); expect(count, 'a double click saves once').toBe(1);
  const [o] = await Promise.all([ext.context.waitForEvent('page'), p.getByRole('button', { name: 'Open this workspace' }).click()]); await expect(o.getByText('2 links, saved')).toBeVisible();
});
test('P02 search by keyboard, open a tab, hand the search to the organizer', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'Routing-notes'), ext.site('beta', 'Lab-sheet')]); let p = await ext.open('popup.html'); await expect(p.getByRole('searchbox')).toBeFocused(); await p.keyboard.type('routers'); await expect(p.locator('.hit')).toHaveCount(1); await expect(p.locator('.hit mark')).toHaveText('Routing');
  await p.keyboard.press('ArrowDown'); await expect(p.locator('.hit')).toBeFocused(); await p.keyboard.press('ArrowUp'); await expect(p.getByRole('searchbox')).toBeFocused(); await p.keyboard.press('Escape'); await expect(p.getByRole('searchbox')).toHaveValue(''); await p.keyboard.type('zzz'); await expect(p.getByText('No page shares a word')).toBeVisible();
  await p.getByRole('searchbox').fill('lab'); await p.locator('.hit').click(); await expect.poll(async () => (await ext.tabs()).find((t) => t.active)?.url).toBe(ext.site('beta', 'Lab-sheet'));
  p = await ext.open('popup.html'); await p.getByRole('searchbox').fill('routing'); const [o] = await Promise.all([ext.context.waitForEvent('page'), p.getByRole('button', { name: 'Search in organizer' }).click()]); await expect(o.getByRole('searchbox')).toHaveValue('routing'); await expect(o.getByRole('button', { name: /Routing notes/ })).toBeVisible(); expect(o.url()).not.toContain('routing');
  p = await ext.open('popup.html'); await p.getByRole('searchbox').fill('lab'); await p.keyboard.press('Enter'); await expect(o.getByRole('searchbox')).toHaveValue('lab');
});
test('P03 footer, last workspace, demo and settings lead to the right places', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One')]); let p = await ext.open('popup.html'); const go = async (name: string | RegExp, want: string) => { const [o] = await Promise.all([ext.context.waitForEvent('page'), p.getByRole('button', { name }).click()]); await expect(o.getByRole('heading', { level: 1 })).toContainText(want); await o.close(); p = await ext.open('popup.html'); };
  await go('Review groups', 'Open tabs'); await go('Settings', 'Settings'); await go('Try the demo', 'Demo tabs'); await p.getByRole('button', { name: 'Save current window' }).click(); await expect(p.getByText('Saved 1 link', { exact: true })).toBeVisible(); await p.close(); p = await ext.open('popup.html'); await go(/Last workspace/, 'One');
});
test('P04 a window without web pages explains why it cannot be saved', async ({ ext }) => {
  const p = await ext.open('popup.html'); const b = p.getByRole('button', { name: /Save current window/ }); await expect(b).toHaveAttribute('aria-disabled', 'true'); await expect(b).toContainText('This window has no web pages to save'); await b.click({ force: true }); await expect(p.getByText(/^Saved/)).toHaveCount(0); await expect(p.getByRole('button', { name: /Save page text/ })).toHaveAttribute('aria-disabled', 'true');
});
test('P05 the real toolbar popup: size, save, and page text through activeTab alone', async ({ ext }) => {
  const page = await ext.context.newPage(); await page.goto(ext.site('alpha', 'Real-popup')); await page.bringToFront();
  const p = await toolbarPopup(ext, 'alpha.example'); await expect.poll(() => p.text()).toContain('Save current window');
  await expect.poll(() => p.evaluate('document.activeElement?.type')).toBe('search');
  const [w, h, sw, sh] = await p.evaluate<number[]>(`[innerWidth, innerHeight, document.documentElement.scrollWidth, document.querySelector('.pop').scrollHeight - document.querySelector('.pop').clientHeight]`); expect(w).toBe(376); expect(sw).toBeLessThanOrEqual(w!); expect(sh, 'nothing to scroll').toBeLessThanOrEqual(1); expect(h).toBeLessThanOrEqual(600);
  writeFileSync('.artifacts/real-popup.png', await p.shot());
  await p.click('Save current window'); await expect.poll(() => p.text()).toContain('Saved 1 link');
  await p.click('Save page text'); await expect.poll(() => p.text()).toContain('Keeps up to 8,000 characters'); await p.click('Save text'); await expect.poll(() => p.text()).toMatch(/Saved \d+ characters on this device/);
  expect(await ext.sw.evaluate(() => (globalThis as any).chrome.permissions.contains({ origins: ['http://alpha.example/*'] })), 'no lasting site access').toBe(false);
  const o = await ext.open('organizer.html'); const kept = await o.evaluate(async () => { const r = indexedDB.open('tabmind'); const db = await new Promise<IDBDatabase>((ok) => { r.onsuccess = () => ok(r.result); }); const g = db.transaction('excerpts').objectStore('excerpts').getAll(); return JSON.stringify(await new Promise((ok) => { g.onsuccess = () => ok(g.result); })); });
  expect(kept).toContain('marmalade'); expect(kept).not.toMatch(/form-secret|area-secret|editable-secret/);
});
test('P06 only our own pages can message the background', async ({ ext }) => {
  const p = await ext.open('popup.html'); const bad = await p.evaluate(() => (window as any).chrome.runtime.sendMessage({ type: 'open-organizer', route: 'https://evil.example' })); expect(bad).toEqual({ ok: false }); expect(await p.evaluate(() => (window as any).chrome.runtime.sendMessage({ type: 'open-organizer', route: '#/settings', demo: false }))).toEqual({ ok: true });
});
test('P07 the tab picture focuses the tab you click', async ({ ext }) => {
  await ext.make([ext.site('alpha', 'One'), ext.site('beta', 'Two')]); let p = await ext.open('popup.html'); await p.getByRole('button', { name: 'Save current window' }).click(); await expect(p.getByText('Saved 2 links', { exact: true })).toBeVisible(); await p.close();
  p = await ext.open('popup.html'); await p.locator('.map [data-title="Two"]').click(); await expect.poll(async () => (await ext.tabs()).find((t) => t.active)?.url).toBe(ext.site('beta', 'Two'));
});
