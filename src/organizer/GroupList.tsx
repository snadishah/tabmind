import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import * as A from '../domain/arrangement';
import type { Arrangement, Group } from '../domain/model';
import { displayUrl, hostOf } from '../domain/url';
import { announce, Button, EditableText, IconButton, Menu, Monogram, plural, tint, toast, type MenuItem } from '../ui/bits';
import { Icon } from '../ui/icons';
import { lightUp } from '../ui/TabMap';
import { placeInColumns } from './columns';

export interface RowItem { id: string; title: string; url: string; badges: { text: string; tone?: 'good' | 'warn' | 'accent' }[] }
export interface GroupListProps {
  arrangement: Arrangement;
  items: ReadonlyMap<string, RowItem>;
  selected: ReadonlySet<string>;
  setSelected: (s: Set<string>) => void;
  inspected: string | null;
  inspect: (id: string) => void;
  /** Persists the next arrangement. */
  commit: (next: Arrangement) => void | Promise<void>;
  onCorrected: (moved: number) => void;
  onKept?: () => void;
  onDismissed?: () => void;
  emptyText?: ReactNode;
  selectionExtra?: ReactNode;
  /** Filled in here. Call it right before applying new groups, so every link travels from where it was to its folder. */
  sorting?: RefObject<(() => void) | null>;
}

const TYPE = 'application/x-tabmind-row';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(.77, 0, .175, 1)';

/** One, two or three columns, from the width of the page area. Opening details doesn't change that width, so folders stay put. */
function useColumns(list: RefObject<HTMLElement | null>): number {
  const [n, set] = useState(1);
  useLayoutEffect(() => {
    const el = list.current?.closest('main');
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => set(el.clientWidth >= 1640 ? 3 : el.clientWidth >= 1000 ? 2 : 1);
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [list]);
  return n;
}

const short = (t: string) => (t.length > 44 ? `${t.slice(0, 42).trimEnd()}…` : t);

export function GroupList(p: GroupListProps) {
  const { arrangement: a, items, selected } = p;
  const list = useRef<HTMLDivElement>(null);
  const flight = useRef<{ from: Map<string, DOMRect>; focus: string | null; all?: boolean } | null>(null);
  const room = useColumns(list);
  /** A single pile uses the whole width. Columns start with the first folder. */
  const columns = Math.min(room, a.groups.length + 1);
  const [dragging, setDragging] = useState(false);
  const [drop, setDrop] = useState<{ group: string; index: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);

  const rowEl = (id: string) => list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`) ?? null;

  /** Applies a change with one Undo, and remembers where moved rows were so they can travel to their new place. */
  const change = useCallback((next: Arrangement, text: string, moved: readonly string[] = [], focus: string | null = null) => {
    if (next === a) return;
    const from = new Map<string, DOMRect>();
    for (const id of moved) { const el = rowEl(id); if (el) from.set(id, el.getBoundingClientRect()); }
    flight.current = { from, focus };
    void p.commit(next);
    toast(text, { undo: () => { flight.current = null; return p.commit(a); } });
  }, [a, p]);

  const { sorting } = p;
  useEffect(() => {
    if (!sorting) return;
    sorting.current = () => {
      const from = new Map<string, DOMRect>();
      // Only links on or near the screen travel. The rest would move unseen.
      for (const el of list.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []) { const r = el.getBoundingClientRect(); if (r.top < innerHeight * 1.5 && r.bottom > -innerHeight / 2) from.set(el.dataset.row!, r); }
      flight.current = { from, focus: null, all: true };
    };
    return () => { sorting.current = null; };
  }, [sorting]);

  useLayoutEffect(() => {
    lightUp(null);
    const f = flight.current;
    if (!f) return;
    flight.current = null;
    const first = f.from.keys().next().value;
    if (!f.all && first) rowEl(first)?.scrollIntoView({ block: 'nearest' });
    let n = 0;
    for (const [id, old] of f.from) {
      const el = rowEl(id);
      if (!el) continue;
      const now = el.getBoundingClientRect();
      if (f.all && now.top > innerHeight) continue;
      const x = old.left - now.left, y = old.top - now.top;
      if (!calm() && (x || y)) el.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 6 }, { transform: 'none', zIndex: 6 }], { duration: 220, delay: f.all ? Math.min(n++ * 7, 180) : 0, fill: 'backwards', easing: EASE });
      if (!f.all) { el.classList.remove('landed'); void el.offsetWidth; el.classList.add('landed'); }
    }
    if (f.focus) rowEl(f.focus)?.querySelector<HTMLElement>('.row-title')?.focus();
  }, [a]);

  const loose = a.unsorted.length > 0 || !a.groups.length;
  const [memory] = useState(() => ({ at: new Map<string, number>() }));
  const lanes = useMemo(() => {
    const folders = [...a.groups.map((g) => ({ id: g.id, size: g.entryIds.length })), ...(loose ? [{ id: A.UNSORTED, size: a.unsorted.length }] : [])];
    memory.at = placeInColumns(folders, columns, memory.at);
    return Array.from({ length: columns }, (_, c) => folders.filter((f) => memory.at.get(f.id) === c).map((f) => f.id));
  }, [a, loose, columns, memory]);
  const linksIn = (id: string) => (id === A.UNSORTED ? a.unsorted : a.groups.find((g) => g.id === id)?.entryIds ?? []);
  /** Top to bottom, then the next column: the order a range selection follows on screen. */
  const onScreen = () => lanes.flat().flatMap(linksIn);

  const nameOf = (id: string) => (id === A.UNSORTED ? 'Unsorted' : a.groups.find((g) => g.id === id)?.name ?? 'group');
  const what = (ids: readonly string[]) => (ids.length === 1 ? `“${short(items.get(ids[0]!)?.title || 'link')}”` : plural(ids.length, 'link'));

  const move = (ids: string[], target: string, index?: number) => {
    const next = A.moveEntries(a, ids, target, index);
    if (next === a) return;
    p.onCorrected(ids.filter((i) => A.groupOf(a, i) !== target).length);
    change(next, `Moved ${what(ids)} to ${nameOf(target)}.`, ids, ids[0] ?? null);
  };
  const split = (ids: string[]) => {
    const { next, groupId } = A.newGroupFrom(a, ids, 'New group');
    p.onCorrected(ids.length);
    change(next, `Moved ${what(ids)} to a new group.`, ids);
    setRenaming(groupId);
  };
  const nudge = (id: string, by: -1 | 1) => change(A.nudge(a, id, by), `Moved ${what([id])} ${by < 0 ? 'up' : 'down'}.`, [id], id);

  const toggle = (id: string, range: boolean) => {
    const next = new Set(selected);
    const order = onScreen();
    if (range && anchor.current && order.includes(anchor.current)) {
      const [x, y] = [order.indexOf(anchor.current), order.indexOf(id)].sort((m, n) => m - n) as [number, number];
      order.slice(x, y + 1).forEach((i) => next.add(i));
    } else if (!next.delete(id)) next.add(id);
    anchor.current = id;
    p.setSelected(next);
    announce(`${plural(next.size, 'link')} selected`);
  };

  const onDrop = (e: DragEvent, group: string, length: number) => {
    const raw = e.dataTransfer.getData(TYPE);
    if (!raw) return;
    e.preventDefault();
    const at = drop?.group === group ? drop.index : length;
    setDrop(null); setDragging(false);
    const ids = raw.split('\n').filter((i) => items.has(i));
    const current = linksIn(group);
    const before = current.slice(0, at).filter((i) => ids.includes(i)).length;
    if (ids.length) move(ids, group, at - before);
  };
  const over = (e: DragEvent, group: string, ids: readonly string[]) => {
    if (!e.dataTransfer.types.includes(TYPE)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    let index = ids.length;
    if (row) { const r = row.getBoundingClientRect(); index = ids.indexOf(row.dataset.row!) + (e.clientY > r.top + r.height / 2 ? 1 : 0); }
    if (drop?.group !== group || drop.index !== index) setDrop({ group, index });
  };

  const moveMenu = (ids: string[], single: string | null): MenuItem[] => {
    const here = single ? A.groupOf(a, single) : null;
    const mates = here ? linksIn(here) : [];
    return [
      { heading: 'Move to' },
      ...a.groups.map((g): MenuItem => ({ label: g.name, color: g.color, disabled: g.id === here, onSelect: () => move(ids, g.id) })),
      { label: 'Unsorted', color: 0, disabled: here === A.UNSORTED, onSelect: () => move(ids, A.UNSORTED) },
      'line', { label: 'New group', icon: 'tabs', onSelect: () => split(ids) },
      ...(single ? ['line' as const, { label: 'Move up', disabled: mates[0] === single, onSelect: () => nudge(single, -1) }, { label: 'Move down', disabled: mates.at(-1) === single, onSelect: () => nudge(single, 1) }] : []),
    ];
  };

  const row = (id: string, index: number, group: string, color: number) => {
    const it = items.get(id);
    if (!it) return null;
    const isSel = selected.has(id);
    return (
      <li key={id} data-row={id} className={`row ${isSel ? 'selected' : ''} ${p.inspected === id ? 'inspected' : ''} ${drop?.group === group && drop.index === index ? 'drop-before' : ''}`} style={tint(color)} draggable
        onDragStart={(e) => { const ids = isSel ? A.displayOrder(a).filter((i) => selected.has(i)) : [id]; e.dataTransfer.setData(TYPE, ids.join('\n')); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => setDragging(true)); }}
        onDragEnd={() => { setDrop(null); setDragging(false); }}>
        <span className="grip" aria-hidden="true"><Icon name="grip" size={14} /></span>
        <label className="pick"><input type="checkbox" checked={isSel} onChange={(e) => toggle(id, (e.nativeEvent as MouseEvent).shiftKey)} aria-label={`Select ${it.title || displayUrl(it.url)}`} /></label>
        <Monogram url={it.url} title={it.title} />
        <button type="button" className="row-title" title={it.title || it.url} aria-pressed={p.inspected === id} onClick={() => p.inspect(id)}>
          <span className="clip t" dir="auto">{it.title || displayUrl(it.url)}</span><span className="clip d">{hostOf(it.url)}</span>
        </button>
        {it.badges.map((b) => <span key={b.text} className={`badge ${b.tone ?? ''}`}>{b.text}</span>)}
        <Menu label={`Move ${it.title || displayUrl(it.url)}`} trigger={<IconButton icon="move" label={`Move ${it.title || displayUrl(it.url)}`} />} items={moveMenu([id], id)} />
      </li>
    );
  };

  const header = (g: Group) => {
    const allSel = g.entryIds.length > 0 && g.entryIds.every((i) => selected.has(i));
    const others = a.groups.filter((x) => x.id !== g.id);
    const menu: MenuItem[] = [
      { label: 'Rename', onSelect: () => requestAnimationFrame(() => setRenaming(g.id)) },
      { label: allSel ? 'Clear selection' : 'Select all links', disabled: !g.entryIds.length, onSelect: () => { const s = new Set(selected); g.entryIds.forEach((i) => (allSel ? s.delete(i) : s.add(i))); p.setSelected(s); } },
      'line', { label: 'Ungroup', onSelect: () => change(A.dismissGroup(a, g.id), `Ungrouped ${g.name}. Its links are in Unsorted.`, g.entryIds) },
      ...(others.length ? ['line' as const, { heading: 'Merge into' }, ...others.map((o): MenuItem => ({ label: o.name, color: o.color, onSelect: () => { p.onCorrected(g.entryIds.length); change(A.mergeGroups(a, g.id, o.id), `Merged ${g.name} into ${o.name}.`, g.entryIds); } }))] : []),
    ];
    return (
      <>
        <header>
          <div className="folder-tab"><h2><EditableText value={g.name} label="Group name" editing={renaming === g.id} setEditing={(b) => setRenaming(b ? g.id : null)} onSave={(n) => change(A.renameGroup(a, g.id, n), `Renamed to ${n}.`)} /></h2><span className="num count" aria-label={plural(g.entryIds.length, 'link')}>{g.entryIds.length}</span></div>
          <Menu label={`${g.name} options`} trigger={<IconButton icon="more" label={`Options for ${g.name}`} />} items={menu} />
        </header>
        {g.status === 'suggested' && <div className="folder-ask">
          <span className="folder-why clip" title={g.terms.join(', ')}>{g.terms.length ? <>Suggested: titles share {g.terms.slice(0, 4).join(', ')}</> : 'Suggested: similar titles'}</span>
          <Button kind="plain" compact icon="check" aria-label={`Keep ${g.name}`} onClick={() => { p.onKept?.(); change(A.keepGroup(a, g.id), `Kept ${g.name}. New suggestions won’t change it.`); }}>Keep</Button>
          <Button kind="plain" compact aria-label={`Dismiss ${g.name}`} onClick={() => { p.onDismissed?.(); change(A.dismissGroup(a, g.id), `Dismissed ${g.name}. It won’t be suggested here again.`, g.entryIds); }}>Dismiss</Button>
        </div>}
      </>
    );
  };

  const section = (id: string, ids: readonly string[], color: number | null, head: ReactNode, name: string, empty: ReactNode, status = '') => (
    <section key={id} data-folder={id} className={`folder ${color === null ? 'loose' : ''} ${status} ${drop?.group === id ? 'dropping' : ''}`} style={color === null ? undefined : tint(color)} aria-label={name}
      onPointerEnter={() => lightUp(color === null ? '' : id)} onPointerLeave={() => lightUp(null)}
      onDragOver={(e) => over(e, id, ids)} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null); }} onDrop={(e) => onDrop(e, id, ids.length)}>
      {head}
      <ul className="sheet">{ids.map((i, n) => row(i, n, id, color ?? 0))}{!ids.length && <li className="empty-row quiet small">{empty}</li>}{drop?.group === id && drop.index === ids.length && <li className="drop-end" aria-hidden="true" />}</ul>
    </section>
  );
  const folder = (id: string) => {
    if (id !== A.UNSORTED) { const g = a.groups.find((x) => x.id === id)!; return section(id, g.entryIds, g.color, header(g), g.name, 'No links yet. Drag one here, or use Move on any link.', g.status); }
    return section(id, a.unsorted, null, a.groups.length > 0 && <header><div className="folder-tab"><h2>Unsorted</h2><span className="num count" aria-label={plural(a.unsorted.length, 'link')}>{a.unsorted.length}</span></div><span className="folder-why clip">Not similar enough to place</span></header>, 'Unsorted', p.emptyText);
  };
  const chosen = A.displayOrder(a).filter((i) => selected.has(i));

  return (
    <div ref={list} className="folders">
      {a.groups.length > 1 && <FolderTabs list={list} dragging={dragging} target={drop?.group ?? null}
        folders={[...a.groups.map((g) => ({ id: g.id, name: g.name, color: g.color as number | null, n: g.entryIds.length })), ...(loose ? [{ id: A.UNSORTED, name: 'Unsorted', color: null, n: a.unsorted.length }] : [])]}
        over={(e, id) => { if (!e.dataTransfer.types.includes(TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const end = linksIn(id).length; if (drop?.group !== id || drop.index !== end) setDrop({ group: id, index: end }); }} drop={(e, id) => onDrop(e, id, linksIn(id).length)} />}
      <div className="lanes" data-columns={columns}>{lanes.map((ids, c) => <div key={c} className="lane">{ids.map(folder)}</div>)}</div>
      <SelectionBar n={selected.size} clear={() => { p.setSelected(new Set()); announce('Selection cleared'); }} menu={selected.size ? moveMenu(chosen, null).map((m) => (typeof m === 'object' && 'onSelect' in m ? { ...m, onSelect: () => { m.onSelect(); p.setSelected(new Set()); } } : m)) : []} extra={p.selectionExtra} />
    </div>
  );
}

interface FolderTab { id: string; name: string; color: number | null; n: number }
/**
 * The folders as a row of tabs. It appears once their own headers scroll away, and while a link is being dragged,
 * so every folder is always one click or one drop away.
 */
function FolderTabs({ list, folders, dragging, target, over, drop }: { list: RefObject<HTMLElement | null>; folders: FolderTab[]; dragging: boolean; target: string | null; over: (e: DragEvent, id: string) => void; drop: (e: DragEvent, id: string) => void }) {
  const mark = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const ids = folders.map((f) => f.id).join();
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !mark.current || !list.current) return;
    const root = list.current.closest('main');
    const top = new IntersectionObserver(([e]) => setAway(!e!.isIntersecting && e!.boundingClientRect.top < (e!.rootBounds?.top ?? 0)), { root });
    top.observe(mark.current);
    const inView = new IntersectionObserver((es) => setSeen((s) => { const next = new Set(s); for (const e of es) { const id = (e.target as HTMLElement).dataset.folder!; if (e.isIntersecting) next.add(id); else next.delete(id); } return next; }), { root, rootMargin: '-60px 0px -30% 0px' });
    list.current.querySelectorAll('[data-folder]').forEach((el) => inView.observe(el));
    return () => { top.disconnect(); inView.disconnect(); };
  }, [list, ids]);
  const on = away || dragging;
  return (
    <>
      <div ref={mark} className="folder-mark" />
      <nav className="folder-index" data-on={on} aria-label="Folders" inert={!on} onDragOver={(e) => { if (e.dataTransfer.types.includes(TYPE)) e.preventDefault(); }}>
        <div>{folders.map((f) => (
          <button key={f.id} type="button" className={`index-tab ${f.color === null ? 'plain' : ''} ${target === f.id ? 'dropping' : ''}`} style={f.color === null ? undefined : tint(f.color)} data-seen={seen.has(f.id)} aria-label={`Jump to ${f.name}, ${plural(f.n, 'link')}`}
            onDragOver={(e) => over(e, f.id)} onDrop={(e) => drop(e, f.id)}
            onClick={() => { const el = list.current?.querySelector<HTMLElement>(`[data-folder="${CSS.escape(f.id)}"]`); el?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); el?.querySelector<HTMLElement>('.row-title')?.focus({ preventScroll: true }); }}>
            <span className="clip" dir="auto">{f.name}</span><span className="num">{f.n}</span>
          </button>
        ))}</div>
      </nav>
    </>
  );
}

function SelectionBar({ n, clear, menu, extra }: { n: number; clear: () => void; menu: MenuItem[]; extra?: ReactNode }) {
  if (!n) return null;
  return (
    <div className="selection" role="toolbar" aria-label="Selected links">
      <strong className="num">{plural(n, 'link')} selected</strong>
      <Menu label="Move selected links" align="start" trigger={<Button compact icon="move">Move to…</Button>} items={menu} />
      {extra}
      <span className="grow" /><Button kind="plain" compact onClick={clear}>Clear</Button>
    </div>
  );
}
