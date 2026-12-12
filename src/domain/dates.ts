export type DateFilter =
  | { kind: 'any' } | { kind: 'today' } | { kind: 'yesterday' } | { kind: 'week' } | { kind: 'month' }
  | { kind: 'custom'; from: string; to: string };

const startOfDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Uses calendar arithmetic, not 24-hour steps, so daylight-saving days keep their real length. */
const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const parseDay = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(+m[1]!, +m[2]! - 1, +m[3]!);
  return d.getMonth() === +m[2]! - 1 ? d : null;
};

/** Half-open [from, to) range in the reader's own time zone. `null` means no limit. */
export function rangeOf(f: DateFilter, now = new Date()): { from: number; to: number } | null | 'invalid' {
  const today = startOfDay(now);
  switch (f.kind) {
    case 'any': return null;
    case 'today': return { from: +today, to: +addDays(today, 1) };
    case 'yesterday': return { from: +addDays(today, -1), to: +today };
    case 'week': return { from: +addDays(today, -6), to: +addDays(today, 1) };
    case 'month': return { from: +addDays(today, -29), to: +addDays(today, 1) };
    case 'custom': {
      if (!f.from && !f.to) return null;
      const a = f.from ? parseDay(f.from) : new Date(0), b = f.to ? parseDay(f.to) : new Date(8640000000000000 - 864e5 * 2);
      if (!a || !b || a > b) return 'invalid';
      return { from: +a, to: +addDays(b, 1) };
    }
  }
}

export const dayKey = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** The same moment inside a sentence: "today, 9:14 AM". */
export const whenInline = (t: number, now = Date.now()): string => when(t, now).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase());

export function when(t: number, now = Date.now()): string {
  const day = dayKey(t);
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(t);
  if (day === dayKey(now)) return `Today, ${time}`;
  if (day === dayKey(+addDays(new Date(now), -1))) return `Yesterday, ${time}`;
  const sameYear = new Date(t).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit' }).format(t);
}
