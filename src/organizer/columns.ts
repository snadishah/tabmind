/**
 * Decides which column each folder sits in. Folders keep their column while links move between them,
 * so nothing jumps sideways. A new layout is made only when most folders are new or the width changes.
 */
export function placeInColumns(folders: readonly { id: string; size: number }[], columns: number, before: ReadonlyMap<string, number>): Map<string, number> {
  const fit = (keep: ReadonlyMap<string, number>) => {
    const height = Array<number>(columns).fill(0);
    const at = new Map<string, number>();
    for (const f of folders) { const c = keep.get(f.id); if (c !== undefined && c < columns) { at.set(f.id, c); height[c]! += f.size + 2; } }
    for (const f of folders) {
      if (at.has(f.id)) continue;
      const c = height.indexOf(Math.min(...height));
      at.set(f.id, c); height[c]! += f.size + 2;
    }
    return { at, height };
  };
  const known = folders.filter((f) => before.has(f.id)).length;
  if (known * 2 < folders.length) return fit(new Map()).at;
  const kept = fit(before);
  return folders.length >= columns && kept.height.includes(0) ? fit(new Map()).at : kept.at;
}
