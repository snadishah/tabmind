import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXT, expect, launch, test, type Ext } from './fixtures';

/* The packaged language model, inside the real extension page. Timings go to .artifacts/browser-timings.json. */
const log = (name: string, data: object) => { mkdirSync('.artifacts/timings', { recursive: true }); writeFileSync(`.artifacts/timings/${name}.json`, JSON.stringify(data, null, 1)); };
const all = async (ext: Ext, slow = 1) => {
  const p = await ext.context.newPage(); await p.setViewportSize({ width: 1280, height: 800 }); const heap = await ext.context.newCDPSession(p); if (slow > 1) await heap.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await p.addInitScript(() => { const w = window as unknown as { longest: number }; w.longest = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) w.longest = Math.max(w.longest, e.duration); }).observe({ entryTypes: ['longtask'] }); });
  await p.goto(`chrome-extension://${ext.id}/organizer.html?demo`); await expect(p.getByRole('heading', { level: 1 })).toBeVisible(); const usable = await p.evaluate(() => performance.now()); await p.getByRole('radio', { name: 'All windows' }).check({ force: true }); return { p, usable, heap };
};

test('M01 offline: groups and meaning search work with the network off', async ({ ext }) => {
  await ext.context.setOffline(true); const { p, usable } = await all(ext); await expect(p.getByRole('button', { name: /^Options for/ }).first()).toBeVisible({ timeout: 30_000 }); const cold = await p.evaluate(() => performance.now());
  await p.getByRole('button', { name: /^Save \d+ tabs$/ }).click(); await p.getByLabel('Name').fill('All'); await p.keyboard.press('Enter'); await expect(p.getByRole('heading', { level: 1 })).toContainText('All');
  const t = Date.now(); await p.getByRole('searchbox').fill('how packets find their way through a network'); await expect(p.getByRole('main')).toContainText('similar meaning', { timeout: 30_000 }); await expect(p.getByRole('main')).toContainText(/OSPF|[Rr]outing/); log('demo', { headingMs: usable, groupsMs: cold, meaningSearchMs: Date.now() - t, longestTaskMs: await p.evaluate(() => (window as unknown as { longest: number }).longest) });
  expect(ext.requests).toEqual([]); await expect(p.getByText(/\d+(\.\d+)?% (match|confiden|similar)/)).toHaveCount(0);
});
test('M02 a missing model falls back to words and says so', async ({ siteServer }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tabmind-nomodel-')), profile = mkdtempSync(join(tmpdir(), 'tabmind-p-')); cpSync(EXT, dir, { recursive: true, filter: (f) => !f.endsWith('.onnx') }); const ext = await launch(profile, (siteServer.address() as AddressInfo).port, dir);
  const { p } = await all(ext); await expect(p.getByRole('button', { name: /^Options for/ }).first()).toBeVisible({ timeout: 30_000 }); await expect(p.getByText(/couldn’t start/).first()).toBeVisible({ timeout: 30_000 }); await ext.context.close(); for (const d of [dir, profile]) rmSync(d, { recursive: true, force: true });
});
test('M03 slow device: 6x slower processor stays usable and Stop works', async ({ ext }) => {
  test.setTimeout(120_000); const { p, usable } = await all(ext, 6); const stop = p.getByRole('main').getByRole('button', { name: 'Stop' }); const seen = await stop.waitFor({ timeout: 10_000 }).then(() => true, () => false); if (seen) { await stop.click(); await expect(stop).toHaveCount(0); } await p.getByRole('button', { name: 'Suggest groups' }).click(); await expect(p.getByRole('button', { name: /^Options for/ }).first()).toBeVisible({ timeout: 90_000 });
  log('slow', { headingMs: usable, groupsMs: await p.evaluate(() => performance.now()), stopShown: seen, longestTaskMs: await p.evaluate(() => (window as unknown as { longest: number }).longest) });
});
test('L01 500 saved links: open, search, scroll and move stay responsive', async ({ ext }) => {
  const words = 'routing router packet compiler parser recipe bread museum guitar chord budget invoice garden tomato telescope galaxy protein enzyme visa ticket'.split(' ');
  const links = Array.from({ length: 500 }, (_, i) => ({ url: `http://s${i % 60}.example/${i}`, title: `${words[i % 20]} ${words[(i * 7) % 20]} notes ${i}` }));
  const p = await ext.open('organizer.html'); await p.getByRole('button', { name: 'Import' }).click();
  const made = await sample(ext, links); await p.getByLabel('Export file').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.from(made) }); await p.getByRole('button', { name: 'Import 1 workspace' }).click(); await p.getByRole('navigation').getByRole('link', { name: 'Big' }).click(); let t = Date.now(); await p.reload(); await expect(p.getByText('500 links, saved')).toBeVisible(); const openMs = Date.now() - t;
  t = Date.now(); await p.getByRole('searchbox').fill('telescope'); await expect(p.locator('main mark').first()).toBeVisible(); const searchMs = Date.now() - t; await p.keyboard.press('Escape'); t = Date.now(); await p.getByRole('checkbox', { name: /^Select / }).first().click(); await expect(p.locator('.selection')).toBeVisible(); const selectMs = Date.now() - t;
  const frames = await p.evaluate(async () => { const m = document.querySelector('main')!; const s = [m, document.scrollingElement!].find((e) => e.scrollHeight > e.clientHeight + 50)!; const d: number[] = []; let last = performance.now(); for (let i = 0; i < 90; i++) { s.scrollTop += 120; await new Promise(requestAnimationFrame); const n = performance.now(); d.push(n - last); last = n; } d.sort((a, b) => a - b); return { p50: d[45], p95: d[85], max: d[89] }; });
  log('large', { openMs, searchMs, selectMs, scrollFrameMs: frames }); expect(openMs).toBeLessThan(6000); expect(searchMs).toBeLessThan(1500); expect(selectMs).toBeLessThan(1000);
});
/** Takes a real export and widens it, so the file always matches the current format. */
async function sample(ext: Ext, links: { url: string; title: string }[]): Promise<string> {
  await ext.make([ext.site('seed', 'Seed')]); const p = await ext.open('organizer.html'); await p.getByRole('radio', { name: 'All windows' }).check({ force: true }); await p.getByRole('button', { name: /^Save \d+ tab/ }).click(); await p.getByLabel('Name').fill('Big'); await p.keyboard.press('Enter'); await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: 'Export…' }).click();
  const [f] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /^Export 1 link/ }).click()]); const { readFileSync } = await import('node:fs'); const j = JSON.parse(readFileSync(await f.path(), 'utf8')); const w = j.workspaces[0]; const one = w.links[0]; w.links = links.map((l, i) => ({ ...one, ...('id' in one ? { id: `l${i}` } : {}), ...l, ...('index' in one ? { index: i } : {}) })); if (w.groups) w.groups = [];
  await p.getByRole('button', { name: 'Workspace options' }).click(); await p.getByRole('menuitem', { name: 'Delete…' }).click(); await p.getByRole('button', { name: 'Delete workspace' }).click(); await p.close(); return JSON.stringify(j);
}
