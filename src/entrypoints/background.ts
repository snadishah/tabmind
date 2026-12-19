import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { MessageSchema } from '../platform/messages';

/** Coordinates events and opens pages. Long jobs belong to the organizer page, never to this worker. */
async function openOrganizer(route = '#/tabs', demo = false): Promise<void> {
  const base = browser.runtime.getURL('/organizer.html');
  const url = `${base}${demo ? '?demo' : ''}${route}`;
  const pages = await browser.tabs.query({}).catch(() => []);
  const same = pages.find((t) => t.url?.startsWith(base) && t.url.includes('?demo') === demo);
  if (same?.id !== undefined) {
    await browser.tabs.update(same.id, { active: true, url });
    if (same.windowId !== undefined) await browser.windows.update(same.windowId, { focused: true });
  } else await browser.tabs.create({ url });
}

export default defineBackground(() => {
  browser.commands.onCommand.addListener((name) => { if (name === 'open-organizer') void openOrganizer(); });
  browser.runtime.onMessage.addListener((raw: unknown, sender, reply: (r: unknown) => void) => {
    // Only our own extension pages may ask. No content script exists, so a page address is always ours.
    if (sender.id !== browser.runtime.id || !sender.url?.startsWith(browser.runtime.getURL('/' as '/popup.html'))) return;
    const m = MessageSchema.safeParse(raw);
    if (!m.success) { reply({ ok: false }); return; }
    openOrganizer(m.data.route, m.data.demo).then(() => reply({ ok: true }), () => reply({ ok: false }));
    return true;
  });
});
