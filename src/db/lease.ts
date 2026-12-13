import type { TabMindDB } from './database';

export const LEASE_MS = 15_000;

/** One holder per job name across every TabMind page. Expired leases can be taken over. */
export async function acquireLease(db: TabMindDB, name: string, owner: string, now = Date.now()): Promise<boolean> {
  return db.transaction('rw', db.leases, async () => {
    const held = await db.leases.get(name);
    if (held && held.owner !== owner && held.expiresAt > now) return false;
    await db.leases.put({ name, owner, expiresAt: now + LEASE_MS });
    return true;
  });
}

/** Renewing fails once another page has taken over, which tells the old holder to stop. */
export async function renewLease(db: TabMindDB, name: string, owner: string, now = Date.now()): Promise<boolean> {
  return db.transaction('rw', db.leases, async () => {
    const held = await db.leases.get(name);
    if (held?.owner !== owner) return false;
    await db.leases.put({ name, owner, expiresAt: now + LEASE_MS });
    return true;
  });
}

export async function releaseLease(db: TabMindDB, name: string, owner: string): Promise<void> {
  await db.transaction('rw', db.leases, async () => {
    if ((await db.leases.get(name))?.owner === owner) await db.leases.delete(name);
  });
}

export async function leaseActive(db: TabMindDB, name: string, now = Date.now()): Promise<boolean> {
  const l = await db.leases.get(name);
  return !!l && l.expiresAt > now;
}
