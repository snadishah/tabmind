import type { Inventory, LiveTab, WindowRef } from '../domain/model';
import type { BrowserAdapter } from './adapter';

export interface SimTab { url: string; title: string; pinned?: boolean; audible?: boolean; active?: boolean; private?: boolean }

/** In-memory browser. It has no access to real tabs, so the demo cannot touch a real session. */
export class SimulatedBrowser implements BrowserAdapter {
  readonly kind = 'demo' as const;
  private windows: WindowRef[] = [];
  private tabs: LiveTab[] = [];
  private nextTab = 1;
  private nextWindow = 1;
  private listeners = new Set<() => void>();
  session: string;
  created: string[] = [];
  closed: string[] = [];
  /** Hooks for failure tests. */
  beforeCreate: ((url: string) => Promise<void> | void) | null = null;
  afterCreate: ((url: string) => Promise<void> | void) | null = null;
  latency: number;

  constructor(windows: SimTab[][], opts: { session?: string; latency?: number } = {}) {
    this.session = opts.session ?? 'sim-1';
    this.latency = opts.latency ?? 0;
    for (const list of windows) {
      const windowId = this.addWindow(list.some((t) => t.private));
      list.forEach((t, index) => this.tabs.push(this.make(t, windowId, index, t.active ?? (!list.some((x) => x.active) && index === 0))));
    }
  }

  private addWindow(isPrivate = false): number {
    const windowId = this.nextWindow++;
    this.windows.push({ windowId, focused: this.windows.length === 0, private: isPrivate, normal: true });
    return windowId;
  }
  private make(t: SimTab, windowId: number, index: number, active: boolean): LiveTab {
    return { tabId: this.nextTab++, windowId, index, url: t.url, title: t.title, pinned: !!t.pinned, active, audible: !!t.audible, suspended: false, private: !!t.private };
  }
  private changed() { this.tabs = this.reindex(); this.listeners.forEach((l) => l()); }
  private reindex(): LiveTab[] {
    const at = new Map<number, number>();
    return this.tabs.map((t) => { const index = at.get(t.windowId) ?? 0; at.set(t.windowId, index + 1); return { ...t, index }; });
  }
  private wait() { return this.latency ? new Promise<void>((r) => setTimeout(r, this.latency)) : Promise.resolve(); }

  async inventory(): Promise<Inventory> { return { windows: this.windows.map((w) => ({ ...w })), tabs: this.tabs.map((t) => ({ ...t })) }; }
  async currentWindowId() { return this.windows[0]?.windowId ?? null; }
  async createTab({ url, windowId, pinned }: { url: string; windowId: number; pinned: boolean }) {
    await this.wait();
    await this.beforeCreate?.(url);
    if (!this.windows.some((w) => w.windowId === windowId)) throw new Error(`No window with id: ${windowId}.`);
    const tab = this.make({ url, title: '', pinned }, windowId, 0, false);
    this.tabs.push(tab); this.created.push(url); this.changed();
    await this.afterCreate?.(url);
    return tab.tabId;
  }
  async createWindow({ url, pinned }: { url: string; pinned: boolean }) {
    await this.wait();
    await this.beforeCreate?.(url);
    const windowId = this.addWindow();
    const tab = this.make({ url, title: '', pinned }, windowId, 0, true);
    this.tabs.push(tab); this.created.push(url); this.changed();
    await this.afterCreate?.(url);
    return { windowId, tabId: tab.tabId };
  }
  async closeTab(tabId: number) {
    const t = this.tabs.find((x) => x.tabId === tabId);
    if (!t) throw new Error(`No tab with id: ${tabId}.`);
    this.closed.push(t.url);
    this.tabs = this.tabs.filter((x) => x !== t);
    if (!this.tabs.some((x) => x.windowId === t.windowId)) this.windows = this.windows.filter((w) => w.windowId !== t.windowId);
    this.changed();
  }
  async focusTab(tabId: number) {
    const t = this.tabs.find((x) => x.tabId === tabId);
    if (!t) throw new Error(`No tab with id: ${tabId}.`);
    this.tabs = this.tabs.map((x) => (x.windowId === t.windowId ? { ...x, active: x.tabId === tabId } : x));
    this.changed();
  }
  onChange(l: () => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  async sessionId() { return this.session; }
  async canReadTabs() { return true; }
  async readPage(tabId: number) {
    const t = this.tabs.find((x) => x.tabId === tabId);
    if (!t) throw new Error('That tab was closed.');
    return { url: t.url, title: t.title, text: `Sample text for “${t.title}”. This demo page has no real content, so TabMind stores this sentence instead.` };
  }
  async hasSiteAccess() { return true; }
  async requestSiteAccess() { return true; }
  async dropSiteAccess() { /* nothing to drop */ }
  async siteAccess() { return []; }

  /* Test and demo helpers */
  navigate(tabId: number, url: string, title = '') { this.tabs = this.tabs.map((t) => (t.tabId === tabId ? { ...t, url, title } : t)); this.changed(); }
  closeWindow(windowId: number) { this.tabs = this.tabs.filter((t) => t.windowId !== windowId); this.windows = this.windows.filter((w) => w.windowId !== windowId); this.changed(); }
  closeWhere(test: (t: LiveTab) => boolean): number {
    const gone = this.tabs.filter(test);
    this.tabs = this.tabs.filter((t) => !gone.includes(t));
    this.windows = this.windows.filter((w) => this.tabs.some((t) => t.windowId === w.windowId));
    this.changed();
    return gone.length;
  }
}
