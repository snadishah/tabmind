import type { TabMindDB } from '../db/database';
import { ExcerptSchema, newId, type Excerpt } from '../domain/model';
import { hostOf, matchesSite, skipReason } from '../domain/url';
import type { BrowserAdapter } from '../platform/adapter';

export interface ExcerptRules { excludedSites: readonly string[]; noTextSites: readonly string[]; keepDays: number | null }

/** Why text from this address can't be kept, or null when it can. */
export function excerptBlock(url: string, rules: ExcerptRules): string | null {
  const reason = skipReason({ url, private: false }, rules.excludedSites);
  if (reason === 'excluded-site') return 'You excluded this site in Settings.';
  if (reason === 'sign-in-link') return 'This looks like a sign-in link, so its text is never kept.';
  if (reason) return 'Only ordinary web pages can be read.';
  return matchesSite(hostOf(url), rules.noTextSites) ? 'You turned off saved text for this site in Settings.' : null;
}

export async function saveExcerpt(db: TabMindDB, browser: BrowserAdapter, tabId: number, expectedUrl: string, rules: ExcerptRules, now = Date.now()): Promise<Excerpt> {
  const blocked = excerptBlock(expectedUrl, rules);
  if (blocked) throw new Error(blocked);
  const page = await browser.readPage(tabId);
  // The page itself reports its address, so a navigation in between is caught here.
  if (page.url !== expectedUrl) throw new Error('The tab moved to another page before its text was read. Nothing was kept.');
  if (!page.text.trim()) throw new Error('This page has no readable text outside of forms and menus.');
  const x = ExcerptSchema.parse({
    id: newId(), url: page.url, host: hostOf(page.url), title: page.title, text: page.text, savedAt: now,
    expiresAt: rules.keepDays === null ? null : now + rules.keepDays * 864e5,
  });
  await db.transaction('rw', db.excerpts, async () => { await db.excerpts.where('url').equals(x.url).delete(); await db.excerpts.add(x); });
  return x;
}

export const purgeExpired = (db: TabMindDB, now = Date.now()): Promise<number> => db.excerpts.where('expiresAt').belowOrEqual(now).delete();
export const purgeSite = (db: TabMindDB, host: string): Promise<number> => db.excerpts.filter((x) => matchesSite(x.host, [host])).delete();
