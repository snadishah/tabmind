// Real Firefox, separate from the Chromium suite. Needs FIREFOX_BIN (Firefox 142 or later); GECKODRIVER_BIN is optional.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { Builder, By, Key, until } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';

const UUID = 'b3b1c9f2-6b0e-4a53-9a35-6f2f1f0b7a11', ID = '{7c0c2d0a-5b1e-4f0e-9a52-3d6f7b1e8c44}';
const only = process.argv[2]; const results = [];
mkdirSync('.artifacts/firefox', { recursive: true });
const xpi = resolve('.artifacts/firefox/tabmind.xpi');
execFileSync('sh', ['-c', `rm -f "${xpi}" && cd .output/firefox-mv3 && zip -qr0 "${xpi}" .`]);
const site = createServer((q, r) => { const t = decodeURIComponent(q.url.slice(1)).replaceAll('-', ' '); r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<title>${t.replace(/[<>&]/g, '')}</title><main><p>Visible words here.</p></main>`); });
await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
const port = site.address().port; const url = (h, p) => `http://${h}.example:${port}/${p}`;

async function session(name, run) {
  if (only && !name.startsWith(only)) return;
  const o = new firefox.Options().addArguments('-headless', '--width=1280', '--height=900');
  if (process.env.FIREFOX_BIN) o.setBinary(process.env.FIREFOX_BIN);
  o.setPreference('extensions.webextensions.uuids', JSON.stringify({ [ID]: UUID })); o.setPreference('extensions.webextOptionalPermissionPrompts', false); // accept the site-access prompt, which automation can't click
  o.setPreference('network.dns.localDomains', ['alpha', 'beta', 'gamma', 'pin'].map((h) => `${h}.example`).join(','));
  const b = new Builder().forBrowser('firefox').setFirefoxOptions(o); if (process.env.GECKODRIVER_BIN) b.setFirefoxService(new firefox.ServiceBuilder(process.env.GECKODRIVER_BIN).addArguments('--allow-system-access')); else b.setFirefoxService(new firefox.ServiceBuilder().addArguments('--allow-system-access'));
  const d = await b.build(); const t = Date.now(); let error = null, detail;
  // WebDriver may not navigate to extension pages, so the browser window opens them itself, as a click on the extension would.
  const go = async (page) => {
    const before = await d.getAllWindowHandles(); await d.setContext(firefox.Context.CHROME);
    await d.executeScript('gBrowser.selectedTab = gBrowser.addTrustedTab(arguments[0]);', `moz-extension://${UUID}/${page}`); await d.setContext(firefox.Context.CONTENT);
    const fresh = await d.wait(async () => (await d.getAllWindowHandles()).find((x) => !before.includes(x)) ?? null, 10000); await d.switchTo().window(fresh);
  };
  const h = {
    d, go,
    api: (code, ...a) => d.executeAsyncScript(`const done = arguments[arguments.length - 1]; const a = [...arguments].slice(0, -1); (async () => { ${code} })().then((v) => done({ v }), (e) => done({ e: String(e) }));`, ...a).then((r) => { if (r.e) throw new Error(r.e); return r.v; }),
    urls: () => h.api(`return (await browser.tabs.query({})).map((t) => t.url).filter((u) => u.startsWith('http')).sort()`),
    button: (re) => d.wait(async () => { for (const e of await d.findElements(By.css('button, a[href]'))) { try { const n = (await e.getAttribute('aria-label')) || (await e.getText()); if (re.test(n.trim()) && await e.isDisplayed() && (await e.getAttribute('aria-disabled')) !== 'true') return e; } catch { /* redrawn */ } } return null; }, 15000, `button ${re}`),
    click: async (re) => { const e = await h.button(re); try { await e.click(); } catch { await d.sleep(250); await (await h.button(re)).click(); } },
    sees: (re, ms = 15000) => d.wait(async () => re.test(await d.findElement(By.css('body')).getText()), ms, `text ${re}`),
    open: async (us, pinned = false) => h.api(`const ids = []; for (const u of a[0]) ids.push((await browser.tabs.create({ url: u, active: false, pinned: a[1] })).id); for (const id of ids) for (let i = 0; i < 100; i++) { const t = await browser.tabs.get(id); if (t.status === 'complete' && t.url.startsWith('http')) break; await new Promise((r) => setTimeout(r, 50)); } return ids;`, us, pinned),
    save: async (n) => { await h.click(/^Save \d+ tabs?$/); const f = await d.wait(until.elementLocated(By.css('[role=dialog] input.field')), 5000); await f.clear(); await f.sendKeys(n, Key.ENTER); await h.sees(/\d+ links?, saved/); },
    shot: async (n) => writeFileSync(`.artifacts/firefox/${n}.png`, await d.takeScreenshot(), 'base64'),
  };
  try { await d.installAddon(xpi, true); await go('organizer.html'); await d.wait(until.elementLocated(By.css('h1')), 15000); detail = await run(h); } catch (e) { error = e; await h.shot(`fail-${name.split(' ')[0]}`).catch(() => {}); }
  const v = (await d.getCapabilities()).getBrowserVersion(); await d.quit().catch(() => {});
  results.push({ name, status: error ? 'FAIL' : 'PASS', ms: Date.now() - t, browser: `Firefox ${v}`, ...(detail ? { detail } : {}), ...(error ? { error: String(error).slice(0, 400) } : {}) });
  console.log(error ? '✘' : '✓', name, error ? String(error).slice(0, 400) : detail ? JSON.stringify(detail) : '');
}
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };

await Promise.all([
  session('F01 save, close, restore missing only, restore again', async (h) => {
    const us = [url('alpha', 'One'), url('alpha', 'One'), url('beta', 'Two')].sort(); const ids = await h.open(us); await h.sees(/3 tabs/); await h.save('Fox'); eq(await h.urls(), us, 'saving changes no tab');
    await h.api('await browser.tabs.remove(a[0])', ids.slice(1)); await h.sees(/2 not open/); await h.click(/^Restore missing/); await h.click(/^Open 2 links/); await h.sees(/Opened 2 links\./); eq(await h.urls(), us, 'same tabs back'); await h.click(/^Done$/); await h.sees(/all open now/); await h.click(/^Restore…/); await h.sees(/nothing to restore/); await h.shot('restore');
  }),
  session('F02 pause closes only ticked tabs and reopens them', async (h) => {
    const us = [url('alpha', 'One'), url('beta', 'Two')]; await h.open(us); await h.open([url('pin', 'Pinned')], true); await h.sees(/3 tabs/); await h.click(/^Pause this task/); await h.click(/^Save and review/); await h.sees(/and checked/); await h.sees(/Pinned, stays open/); eq((await h.urls()).length, 3, 'nothing closed yet');
    for (const l of await h.d.findElements(By.css('[role=dialog] label.check'))) if (/^Tick all|I’ve checked/.test(await l.getText())) await l.click(); await h.click(/^Close 2 tabs/); await h.sees(/Closed 2 tabs/); eq(await h.urls(), [url('pin', 'Pinned')], 'pinned tab stays'); await h.click(/^Reopen 2 tabs/); await h.d.wait(async () => (await h.urls()).length === 3, 10000, 'reopened'); eq(await h.urls(), [...us, url('pin', 'Pinned')].sort(), 'reopened');
  }),
]);
await Promise.all([
  session('F03 packaged model groups and searches by meaning', async (h) => {
    await h.go('organizer.html?demo'); const all = await h.d.wait(until.elementLocated(By.xpath("//label[contains(., 'All windows')]")), 10000); const t = Date.now(); await all.click(); await h.button(/^Options for/); await h.d.wait(async () => !/Suggesting|Loading/.test(await h.d.findElement(By.css('main')).getText()), 40000); const ms = Date.now() - t; await h.save('All');
    const s = await h.d.findElement(By.css('input[type=search]')); await s.sendKeys('how packets find their way through a network'); await h.sees(/similar meaning/, 40000); await h.shot('meaning'); return { groupsMs: ms };
  }),
  session('F04 popup saves, searches and opens the organizer', async (h) => {
    await h.open([url('alpha', 'Routing-notes'), url('beta', 'Two')]); await h.go('popup.html'); await h.click(/^Save current window/); await h.sees(/Saved 2 links/); const s = await h.d.findElement(By.css('input[type=search]')); await s.sendKeys('routing'); await h.d.wait(until.elementLocated(By.css('.hit mark')), 8000); await h.shot('popup'); eq((await h.urls()).length, 2, 'tabs untouched');
    const errors = await h.api(`return (await browser.runtime.getManifest()).browser_specific_settings.gecko.data_collection_permissions.required`); eq(errors, ['none'], 'declares no data collection');
  }),
]);
await Promise.all([
  session('F05 page text: ask, read, find, revoke access, delete all data', async (h) => {
    await h.open([url('alpha', 'Recipe-page')]); await h.sees(/Recipe page/); await h.click(/^Recipe page/); await h.click(/^Save page text…/); await h.click(/^Save text$/); await h.sees(/Visible words here/);
    const access = () => h.api('return (await browser.permissions.getAll()).origins'); eq(await access(), [], 'access is given back straight after reading');
    // Lasting access can still be granted from the browser's own add-on page. Stand in for that, then take it away in Settings.
    await h.d.executeScript(`document.querySelector('h1').addEventListener('click', () => browser.permissions.request({ origins: ['http://alpha.example/*'] }), { once: true })`); await (await h.d.findElement(By.css('h1'))).click(); await h.d.wait(async () => (await access()).length === 1, 5000, 'granted'); const had = await access();
    await h.click(/^Settings$/); await h.sees(/alpha\.example/); await h.click(/^Remove access to/); await h.sees(/No site has given TabMind lasting access/); eq(await access(), [], 'access removed'); await h.click(/^Delete all data…$/); await (await h.d.findElement(By.css('[role=dialog] label.check'))).click(); await h.click(/^Delete all data$/); await h.sees(/0 workspaces|Nothing saved|No workspaces|Saved tabs show up here/); eq((await h.urls()).length, 1, 'tabs untouched'); return { granted: had };
  }),
  session('F06 real toolbar button and both shortcuts', async (h) => {
    await h.open([url('alpha', 'One')]); const d = h.d; const chrome = async (code) => { await d.setContext(firefox.Context.CHROME); try { return await d.executeAsyncScript(`const done = arguments[arguments.length - 1]; (async () => { ${code} })().then((v) => done(v), (e) => done('ERR ' + e));`); } finally { await d.setContext(firefox.Context.CONTENT); } };
    const panel = `const wait = async (f) => { for (let i = 0; i < 80; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timed out'); }; const shown = () => [...document.querySelectorAll('panel')].find((x) => x.state === 'open' && x.querySelector('browser[webextension-view-type=popup]'));`;
    const keys = await chrome(`return [...document.querySelectorAll('keyset[id^="ext-keyset"] key')].map((k) => [k.getAttribute('key'), k.getAttribute('modifiers')]);`); eq(keys.map((k) => k[0]).sort(), ['O', 'S'], 'shortcuts registered');
    const byKey = await chrome(`${panel} [...document.querySelectorAll('keyset[id^="ext-keyset"] key')].find((k) => k.getAttribute('key') === 'S').doCommand(); const p = await wait(shown); const w = p.querySelector('browser').currentURI.spec; p.hidePopup(); await wait(() => !shown()); return w;`); if (!/popup\.html/.test(byKey)) throw new Error(`popup by shortcut: ${byKey}`);
    const byButton = await chrome(`${panel} const all = document.getElementById('unified-extensions-button'); all.click(); const item = await wait(() => document.querySelector('.unified-extensions-item[data-extensionid="${ID}"] .unified-extensions-item-action-button') ?? document.querySelector('[data-extensionid="${ID}"] .unified-extensions-item-action-button')); await new Promise((r) => setTimeout(r, 400)); item.click(); const p = await wait(shown); const b = p.querySelector('browser'); await new Promise((r) => setTimeout(r, 600)); const out = b.currentURI.spec + ' ' + b.clientWidth; p.hidePopup(); return out;`); if (!/popup\.html/.test(byButton)) throw new Error(`popup by button: ${byButton}`);
    const n = (await d.getAllWindowHandles()).length; await chrome(`gBrowser.selectedTab = gBrowser.tabs[0]; [...document.querySelectorAll('keyset[id^="ext-keyset"] key')].find((k) => k.getAttribute('key') === 'O').doCommand(); await new Promise((r) => setTimeout(r, 800)); return true;`); const front = await chrome('return gBrowser.selectedBrowser.currentURI.spec'); if (!/organizer\.html/.test(front)) throw new Error(`organizer by shortcut: ${front}`); eq((await d.getAllWindowHandles()).length, n, 'reuses the open organizer'); return { byKey: byKey.split('/').at(-1), byButton: byButton.split('/').at(-1) };
  }),
]);
site.close(); writeFileSync('.artifacts/firefox/results.json', JSON.stringify(results, null, 1)); process.exit(results.some((r) => r.status === 'FAIL') || !results.length ? 1 : 0);
