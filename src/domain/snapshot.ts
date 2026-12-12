import { newId, SNAPSHOT_SCHEMA_VERSION, type LiveTab, type SavedEntry, type SkipReason, type Snapshot } from './model';
import { canonicalUrl, hostOf, skipReason } from './url';

export interface CaptureItem { tab: LiveTab; entry: SavedEntry }
export interface Capture {
  items: CaptureItem[];
  skipped: { tab: LiveTab; reason: SkipReason }[];
}

export const byPosition = (a: LiveTab, b: LiveTab): number => a.windowId - b.windowId || a.index - b.index;

/** Turns one consistent tab inventory into saved entries. Duplicates are kept on purpose. */
export function captureTabs(tabs: readonly LiveTab[], excludedSites: readonly string[], now: number): Capture {
  const slots = new Map<number, number>();
  const items: CaptureItem[] = [];
  const skipped: Capture['skipped'] = [];
  for (const tab of [...tabs].sort(byPosition)) {
    const reason = skipReason(tab, excludedSites);
    if (reason) { skipped.push({ tab, reason }); continue; }
    if (!slots.has(tab.windowId)) slots.set(tab.windowId, slots.size);
    items.push({
      tab,
      entry: {
        id: newId(), url: tab.url, title: tab.title.trim().slice(0, 1000), order: items.length,
        windowSlot: slots.get(tab.windowId)!, pinned: tab.pinned, capturedAt: now,
      },
    });
  }
  return { items, skipped };
}

export function countReasons(list: readonly { reason: SkipReason }[]): Snapshot['skipped'] {
  const out: Snapshot['skipped'] = {};
  for (const { reason } of list) out[reason] = (out[reason] ?? 0) + 1;
  return out;
}

export function makeSnapshot(input: Omit<Snapshot, 'id' | 'schemaVersion'>): Snapshot {
  return { id: newId(), schemaVersion: SNAPSHOT_SCHEMA_VERSION, ...input, entries: input.entries.map((e, order) => ({ ...e, order })) };
}

/** Same pages in the same multiplicity produce the same fingerprint, whatever the ids are. */
export function fingerprint(entries: readonly Pick<SavedEntry, 'url'>[]): string {
  return hash(entries.map((e) => canonicalUrl(e.url)).sort().join('\n'));
}

/** 53-bit string hash (cyrb53). Identity for caches and dedupe, not security. */
export function hash(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + text.length.toString(36);
}

export const titleOf = (e: Pick<SavedEntry, 'title' | 'url'>): string => e.title || hostOf(e.url) || 'Untitled page';
