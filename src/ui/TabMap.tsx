import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { letterOf, plural, tint } from './bits';

export interface MapTab { id: string; title: string; url: string; color: number | null; group: string | null; /** The tab showing in its window. */ front?: boolean; /** Saved, but not open now. */ missing?: boolean }
export interface MapWindow { key: string; name: string; tabs: MapTab[] }

const FIRST = 6;
/** From here on tabs stop squeezing into one row and wrap instead. */
const MANY = 70;

/**
 * Every tab as a small file tab, in browser order, coloured by its task.
 * It is a picture with pointer shortcuts. The rows on the page give the same facts and actions to keyboards and screen readers.
 */
export function TabMap({ windows, summary, onPick }: { windows: MapWindow[]; summary: string; onPick?: ((id: string) => void) | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const shown = all ? windows : windows.slice(0, FIRST);
  const over = (e: PointerEvent) => {
    const tile = (e.target as HTMLElement).closest<HTMLElement>('[data-tile]');
    if (!tile || !box.current) { if (tip) setTip(null); return; }
    const a = tile.getBoundingClientRect(), b = box.current.getBoundingClientRect();
    setTip({ text: tile.dataset.title ?? '', x: Math.min(Math.max(a.left + a.width / 2 - b.left, 130), Math.max(130, b.width - 130)), y: a.top - b.top });
  };
  if (!windows.some((w) => w.tabs.length)) return null;
  return (
    <div className="map-wrap">
      <div ref={box} className="map" role="img" aria-label={summary} data-pick={!!onPick} onPointerOver={over} onPointerLeave={() => setTip(null)}
        onClick={(e) => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tile]')?.dataset.tile; if (id) onPick?.(id); }}>
        {shown.map((w) => (
          <div key={w.key} className={`map-window ${w.tabs.length > MANY ? 'wide' : ''}`} style={{ '--n': Math.min(w.tabs.length, MANY) } as CSSProperties}>
            <div className={`map-strip ${w.tabs.length > MANY ? 'many' : ''}`}>
              {w.tabs.map((t, i) => <i key={t.id} data-tile={t.id} data-g={t.group ?? ''} data-title={t.title} className={`tile ${t.color === null ? 'plain' : ''} ${t.front ? 'front' : ''} ${t.missing ? 'missing' : ''}`} style={{ ...(t.color === null ? {} : tint(t.color)), '--i': Math.min(i, 40) } as CSSProperties}>{w.tabs.length <= 40 && letterOf(t.url, t.title)}</i>)}
            </div>
            <div className="map-foot"><span>{w.name}</span><span className="num">{plural(w.tabs.length, 'tab')}</span></div>
          </div>
        ))}
        {tip && <span className="map-tip clip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span>}
      </div>
      {windows.length > FIRST && <button type="button" className="map-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer windows' : `Show all ${windows.length} windows`}</button>}
    </div>
  );
}

/** Dims every tab in the map that is not in this group. Writes to the page directly, so hovering never redraws the list. */
export function lightUp(group: string | null) {
  document.querySelectorAll<HTMLElement>('[data-tile]').forEach((t) => t.toggleAttribute('data-dim', group !== null && t.dataset.g !== group));
}
