import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';

export const EXT = resolve(import.meta.dirname, '../../.output/chrome-mv3');
declare const chrome: any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Tab { id: number; windowId: number; url: string; title: string; pinned: boolean; active: boolean }
export interface Ext {
  context: BrowserContext; id: string; sw: Worker; port: number; problems: string[]; requests: string[]; profile: string; controls: { seen: Set<string>; used: Set<string> };
  open(path: string): Promise<Page>;
  site(host: string, path?: string): string;
  /** Every web tab, straight from the browser. Skips extension pages and the blank tab the browser starts with. */
  tabs(): Promise<Tab[]>;
  make(urls: string[], o?: { window?: boolean; pinned?: boolean }): Promise<number[]>;
}

/** Local pages on reserved .example names. The browser resolves every host to this server, so nothing leaves the machine. */
export async function startSite(): Promise<Server> {
  const s = createServer((q, r) => {
    const u = new URL(q.url!, `http://${q.headers.host}`);
    if (u.pathname === '/redirect') { r.writeHead(302, { location: '/landed' }); r.end(); return; }
    const title = decodeURIComponent(u.pathname.slice(1)).replaceAll('-', ' ') || u.hostname;
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    r.end(`<!doctype html><title>${title.replace(/[<>&]/g, '')}</title><main><h1>${title.replace(/[<>&]/g, '')}</h1><p>Body text about marmalade timing for this page.</p><form><input value="form-secret"><textarea>area-secret</textarea></form><div contenteditable>editable-secret</div></main>`);
  });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return s;
}

export async function launch(profile: string, port: number, ext = EXT, extra: string[] = []): Promise<Ext> {
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: !process.env.HEADED, viewport: null, acceptDownloads: true,
    args: ['--enable-unsafe-extension-debugging', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, `--host-resolver-rules=MAP * 127.0.0.1:${port}`, '--window-size=1280,860', ...extra],
  });
  // Records every control that shows up and every one operated, for docs/control-matrix.md.
  const controls = { seen: new Set<string>(), used: new Set<string>() };
  await context.exposeBinding('__control', (_s, kind: 'seen' | 'used', keys: string[]) => { for (const k of keys) controls[kind].add(k); });
  await context.addInitScript(recordControls);
  const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2]!;
  const problems: string[] = [], requests: string[] = [];
  const watch = (p: Page) => {
    p.on('pageerror', (e) => problems.push(`${p.url()}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && p.url().startsWith('chrome-extension')) problems.push(`${p.url()}: ${m.text()}`); });
  };
  context.pages().forEach(watch); context.on('page', watch);
  context.on('request', (r) => { if (!/^(chrome-extension|blob|data):/.test(r.url())) requests.push(r.url()); });
  return {
    context, id, sw, port, problems, requests, profile, controls,
    async open(path) { const p = await context.newPage(); await p.goto(`chrome-extension://${id}/${path}`); return p; },
    site: (host, path = '') => `http://${host}.example/${path}`,
    tabs: () => sw.evaluate(async () => (await chrome.tabs.query({})).filter((t: Tab & { pendingUrl?: string }) => !/^(chrome|about:blank)/.test(t.pendingUrl || t.url)).map((t: Tab & { pendingUrl?: string }) => ({ id: t.id, windowId: t.windowId, url: t.pendingUrl || t.url, title: t.title, pinned: t.pinned, active: t.active }))),
    make: (urls, o = {}) => sw.evaluate(async ({ urls, o }) => {
      const wait = async (id: number) => { for (let i = 0; i < 100; i++) { const t = await chrome.tabs.get(id); if (t.status === 'complete') return; await new Promise((r) => setTimeout(r, 50)); } };
      let windowId: number | undefined; const out: number[] = [];
      if (o.window) { const w = await chrome.windows.create({ url: urls[0], focused: false }); windowId = w.id; out.push(w.tabs[0].id); }
      for (const url of o.window ? urls.slice(1) : urls) { const t = await chrome.tabs.create({ url, active: false, pinned: !!o.pinned, ...(windowId ? { windowId } : {}) }); out.push(t.id); }
      await Promise.all(out.map(wait));
      return out;
    }, { urls, o }),
  };
}

export const test = base.extend<{ ext: Ext; cleanConsole: void }, { siteServer: Server }>({
  siteServer: [async ({}, use) => { const s = await startSite(); await use(s); s.close(); }, { scope: 'worker' }], // eslint-disable-line no-empty-pattern
  ext: async ({ siteServer }, use, info) => {
    const profile = mkdtempSync(join(tmpdir(), 'tabmind-e2e-'));
    const ext = await launch(profile, (siteServer.address() as AddressInfo).port);
    await use(ext);
    mkdirSync('.artifacts/controls', { recursive: true });
    writeFileSync(`.artifacts/controls/${info.title.split(' ')[0]}.json`, JSON.stringify({ test: info.title, status: info.status, seen: [...ext.controls.seen].sort(), used: [...ext.controls.used].sort() }));
    await ext.context.close();
    rmSync(profile, { recursive: true, force: true });
    if (info.status === 'passed') {
      expect(ext.problems, 'no console errors or uncaught exceptions').toEqual([]);
      expect(ext.requests.filter((u) => !/^http:\/\/[^/]+\.example\//.test(u)), 'no request leaves the test pages').toEqual([]);
    }
  },
});
export { expect };
/** Turns the language model off so a journey doesn't wait for it. */
export const wordsOnly = (ext: Ext) => ext.sw.evaluate(() => chrome.storage.local.set({ prefs: { meaning: false } }));

/** Clicks the real toolbar button for the front tab and drives the popup the browser opens. Playwright doesn't list popups as pages, so this talks to it directly. */
export async function toolbarPopup(ext: Ext, urlPart: string) {
  const b = await ext.context.browser()!.newBrowserCDPSession();
  const find = async (type: string, part: string) => (await b.send('Target.getTargets', { filter: [{ type }] } as never)).targetInfos.find((t) => t.url.includes(part));
  const tab = await find('tab', urlPart);
  if (!tab) throw new Error(`No tab target for ${urlPart}`);
  await b.send('Extensions.triggerAction' as never, { id: ext.id, targetId: tab.targetId } as never);
  let target: Awaited<ReturnType<typeof find>>;
  await expect.poll(async () => !!(target = await find('page', 'popup.html')), { timeout: 8000 }).toBe(true);
  const { sessionId } = await b.send('Target.attachToTarget', { targetId: target!.targetId, flatten: false });
  let n = 0; const waiting = new Map<number, (v: any) => void>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  b.on('Target.receivedMessageFromTarget', (m) => { const r = JSON.parse(m.message); waiting.get(r.id)?.(r); });
  const send = (method: string, params: object = {}) => new Promise<any>((ok) => { const id = ++n; waiting.set(id, (r) => ok(r.result ?? r)); void b.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) }); }); // eslint-disable-line @typescript-eslint/no-explicit-any
  const evaluate = async <T>(expression: string): Promise<T> => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })).result?.value as T;
  return {
    evaluate,
    text: () => evaluate<string>('document.body.innerText'),
    /** A trusted mouse click at the middle of the control. */
    async click(name: string) {
      const at = await evaluate<[number, number] | null>(`(() => { const e = [...document.querySelectorAll('button')].filter((x) => x.innerText.trim().startsWith(${JSON.stringify(name)}) || x.getAttribute('aria-label') === ${JSON.stringify(name)}).at(-1); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      if (!at) throw new Error(`No button "${name}" in the popup`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
    },
    shot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
  };
}

function recordControls() {
  if (location.protocol !== 'chrome-extension:') return;
  const SEL = 'button, a[href], input, select, textarea, [role=menuitem], summary';
  const send = (kind: string, keys: string[]) => { if (keys.length) void (window as any).__control(kind, keys); }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const key = (e: Element) => {
    const i = e as HTMLInputElement;
    const role = e.getAttribute('role') ?? (e.tagName === 'A' ? 'link' : e.tagName === 'SELECT' ? 'combobox' : e.tagName === 'TEXTAREA' ? 'textbox' : e.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', search: 'searchbox', file: 'file' } as Record<string, string>)[i.type] ?? 'textbox' : 'button');
    const own = (n: Element) => { const c = n.cloneNode(true) as Element; c.querySelectorAll('select, option, .badge, svg, [aria-hidden=true]').forEach((x) => x.remove()); return c.textContent ?? ''; };
    const name = e.getAttribute('aria-label') ?? (i.labels?.length ? own(i.labels[0]!) : own(e));
    const inside = e.closest('[role=dialog]'); const title = inside?.querySelector('h2')?.textContent;
    const surface = location.pathname.includes('popup') ? 'Popup' : 'Organizer';
    const area = title ? `dialog: ${title}` : e.closest('[role=menu]') ? `menu: ${e.closest('[role=menu]')!.getAttribute('aria-label')}` : e.closest('aside') ? 'link details' : e.closest('nav') ? 'sidebar' : e.closest('.toasts') ? 'message' : surface === 'Popup' ? 'main' : (location.hash.split('/')[1] || 'tabs');
    return [surface, area, role, name.replace(/\s+/g, ' ').trim(), e.getAttribute('aria-disabled') === 'true' || i.disabled ? 'off' : 'on'].join(' | ');
  };
  const known = new Set<string>(); let due = 0;
  const scan = () => { due = 0; const fresh: string[] = []; document.querySelectorAll(SEL).forEach((e) => { const r = e.getBoundingClientRect(); if (!r.width) return; const k = key(e); if (!known.has(k)) { known.add(k); fresh.push(k); } }); send('seen', fresh); };
  new MutationObserver(() => { due ||= window.setTimeout(scan, 60); }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-disabled', 'aria-label', 'disabled'] });
  const used = (e: Event) => { const t = (e.target as Element | null)?.closest?.(SEL); if (t) send('used', [key(t)]); };
  for (const ev of ['click', 'input', 'change']) addEventListener(ev, used, true);
}
