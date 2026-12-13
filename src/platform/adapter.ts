import type { Inventory } from '../domain/model';

/** Everything TabMind may ask of a browser. The demo, tests and benchmark use a simulated one. */
export interface BrowserAdapter {
  readonly kind: 'browser' | 'demo';
  inventory(): Promise<Inventory>;
  currentWindowId(): Promise<number | null>;
  createTab(input: { url: string; windowId: number; pinned: boolean }): Promise<number>;
  createWindow(input: { url: string; pinned: boolean }): Promise<{ windowId: number; tabId: number }>;
  closeTab(tabId: number): Promise<void>;
  focusTab(tabId: number): Promise<void>;
  /** A hint that something changed. Always follow with a fresh inventory. */
  onChange(listener: () => void): () => void;
  /** Changes on every browser start, because tab ids are reused after a restart. */
  sessionId(): Promise<string>;
  canReadTabs(): Promise<boolean>;
  readPage(tabId: number): Promise<{ url: string; title: string; text: string }>;
  hasSiteAccess(url: string): Promise<boolean>;
  /** Must be called directly from a click. Resolves false when the person declines. */
  requestSiteAccess(url: string): Promise<boolean>;
  dropSiteAccess(origin: string): Promise<void>;
  siteAccess(): Promise<string[]>;
}

export class TabsUnavailable extends Error {
  constructor() { super('TabMind can’t read your tabs right now. Check its permissions in the browser’s extension settings.'); }
}
