import { browser } from 'wxt/browser';
import type { Inventory } from '../domain/model';
import { isWebUrl, parseUrl } from '../domain/url';
import { TabsUnavailable, type BrowserAdapter } from './adapter';

const originOf = (url: string): string => { const u = parseUrl(url); if (!u) throw new Error('Not a web page'); return `${u.protocol}//${u.hostname}/*`; };

/** Runs inside the page. Must stay self-contained: the browser serialises this function. */
function extractText(): { url: string; title: string; text: string } {
  const skip = 'script,style,noscript,template,form,input,textarea,select,button,nav,header,footer,aside,iframe,svg,canvas,[contenteditable],[role="textbox"],[aria-hidden="true"],[hidden]';
  const root = document.querySelector('article, main, [role="main"]') ?? document.body;
  const parts: string[] = [];
  let size = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n instanceof Element) return n.matches(skip) || getComputedStyle(n).display === 'none' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      return n.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  while (size < 8000 && walker.nextNode()) { const t = walker.currentNode.textContent!.replace(/\s+/g, ' ').trim(); parts.push(t); size += t.length + 1; }
  return { url: location.href, title: document.title, text: parts.join(' ').slice(0, 8000) };
}

export class WebExtBrowser implements BrowserAdapter {
  readonly kind = 'browser' as const;

  async canReadTabs() {
    try { return await browser.permissions.contains({ permissions: ['tabs'] }); } catch { return false; }
  }

  async inventory(): Promise<Inventory> {
    if (!(await this.canReadTabs())) throw new TabsUnavailable();
    // One call returns windows and their tabs together, so the two lists cannot disagree.
    const windows = await browser.windows.getAll({ populate: true });
    return {
      windows: windows.filter((w) => w.id !== undefined).map((w) => ({ windowId: w.id!, focused: !!w.focused, private: !!w.incognito, normal: w.type === 'normal' })),
      tabs: windows.filter((w) => w.type === 'normal').flatMap((w) => w.tabs ?? []).filter((t) => t.id !== undefined && t.id >= 0).map((t) => {
        const pending = (t as { pendingUrl?: string }).pendingUrl;
        return {
          tabId: t.id!, windowId: t.windowId!, index: t.index,
          url: pending && (!t.url || t.url === 'about:blank') ? pending : (t.url ?? ''),
          title: t.title ?? '', pinned: !!t.pinned, active: !!t.active, audible: !!t.audible,
          suspended: !!t.discarded, private: !!t.incognito,
        };
      }),
    };
  }

  async currentWindowId() {
    const w = await browser.windows.getCurrent();
    if (w.type === 'normal') return w.id ?? null;
    return (await browser.windows.getLastFocused({ windowTypes: ['normal'] })).id ?? null;
  }

  async createTab({ url, windowId, pinned }: { url: string; windowId: number; pinned: boolean }) {
    if (!isWebUrl(url)) throw new Error('Only web pages can be reopened.');
    const t = await browser.tabs.create({ url, windowId, pinned, active: false });
    return t.id!;
  }

  async createWindow({ url, pinned }: { url: string; pinned: boolean }) {
    if (!isWebUrl(url)) throw new Error('Only web pages can be reopened.');
    // Firefox rejects `focused` on create, and always brings the new window forward.
    const w = await browser.windows.create(import.meta.env.FIREFOX ? { url } : { url, focused: false });
    const tabId = w?.tabs?.[0]?.id ?? (await browser.tabs.query({ windowId: w!.id! }))[0]?.id;
    if (w?.id === undefined || tabId === undefined) throw new Error('The browser did not open a window.');
    // Windows can't be created with a pinned tab, so pin it straight after. Failing to pin must not undo the open.
    if (pinned) await browser.tabs.update(tabId, { pinned: true }).catch(() => undefined);
    return { windowId: w.id, tabId };
  }

  async closeTab(tabId: number) { await browser.tabs.remove(tabId); }

  async focusTab(tabId: number) {
    const t = await browser.tabs.update(tabId, { active: true });
    if (t?.windowId !== undefined) await browser.windows.update(t.windowId, { focused: true });
  }

  onChange(listener: () => void) {
    const events = [browser.tabs.onCreated, browser.tabs.onRemoved, browser.tabs.onUpdated, browser.tabs.onMoved, browser.tabs.onAttached,
      browser.tabs.onActivated, browser.windows.onRemoved, browser.permissions.onRemoved, browser.permissions.onAdded];
    const call = () => listener();
    for (const e of events) (e as { addListener(cb: () => void): void }).addListener(call);
    return () => { for (const e of events) (e as { removeListener(cb: () => void): void }).removeListener(call); };
  }

  async sessionId() {
    const key = 'browserSession';
    const got = (await browser.storage.session.get(key))[key];
    if (typeof got === 'string') return got;
    const fresh = crypto.randomUUID();
    await browser.storage.session.set({ [key]: fresh });
    const settled = (await browser.storage.session.get(key))[key];
    return typeof settled === 'string' ? settled : fresh;
  }

  async readPage(tabId: number) {
    const [r] = await browser.scripting.executeScript({ target: { tabId }, func: extractText });
    const v = r?.result as { url?: unknown; title?: unknown; text?: unknown } | undefined;
    if (!v || typeof v.url !== 'string' || typeof v.title !== 'string' || typeof v.text !== 'string') throw new Error('This page did not return any text.');
    return { url: v.url, title: v.title.slice(0, 1000), text: v.text.slice(0, 8000) };
  }

  hasSiteAccess(url: string) { return browser.permissions.contains({ origins: [originOf(url)] }); }
  requestSiteAccess(url: string) { return browser.permissions.request({ origins: [originOf(url)] }); }
  async dropSiteAccess(origin: string) { await browser.permissions.remove({ origins: [origin.includes('*') ? origin : originOf(origin)] }); }
  async siteAccess() { return (await browser.permissions.getAll()).origins ?? []; }
}
