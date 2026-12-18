import * as Dlg from '@radix-ui/react-dialog';
import * as Drop from '@radix-ui/react-dropdown-menu';
import { useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { hostOf } from '../domain/url';
import { Icon, type IconName } from './icons';

export const tint = (c: number): CSSProperties => ({ '--tint': `var(--g${c % 8})`, '--edge': `var(--g${c % 8}e)` }) as CSSProperties;

export function Button({ kind = '', compact, icon, why, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: '' | 'primary' | 'danger' | 'plain'; compact?: boolean; icon?: IconName; /** Reason shown while disabled. */ why?: string | null | undefined }) {
  const off = !!why;
  return (
    <button type="button" {...rest} className={`btn ${kind} ${compact ? 'compact' : ''} ${className}`} aria-disabled={off || undefined} title={why ?? rest.title}
      onClick={(e) => { if (off) { e.preventDefault(); announce(why); return; } rest.onClick?.(e); }}>
      {icon && <Icon name={icon} size={16} />}{children}{off && <span className="sr">. Unavailable: {why}</span>}
    </button>
  );
}

export function IconButton({ icon, label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) {
  return <button type="button" title={label} aria-label={label} {...rest} className={`icon-btn ${rest.className ?? ''}`}><Icon name={icon} /></button>;
}

/** The first letter of the site's own name. Falls back to the title, then a dot. */
export function letterOf(url: string, title: string): string {
  const host = hostOf(url);
  return (/[\p{L}\p{N}]/u.exec(host.split('.').at(-3) ?? host) ?? /[\p{L}\p{N}]/u.exec(host || title) ?? ['•'])[0];
}
/** Neutral on purpose. Colour in TabMind always means the task a link belongs to. */
export function Monogram({ url, title }: { url: string; title: string }) { return <span className="mono" aria-hidden="true">{letterOf(url, title)}</span>; }

export type MenuItem = { label: string; icon?: IconName; color?: number; danger?: boolean; disabled?: boolean; onSelect: () => void } | 'line' | { heading: string };
export function Menu({ trigger, items, label, align = 'end' }: { trigger: ReactNode; items: MenuItem[]; label: string; align?: 'start' | 'end' }) {
  return (
    <Drop.Root modal={false}>
      <Drop.Trigger asChild>{trigger}</Drop.Trigger>
      <Drop.Portal>
        <Drop.Content className="menu" align={align} sideOffset={4} collisionPadding={8} aria-label={label}
          // An item such as Rename opens a field. Taking focus back to the trigger would close it again.
          onCloseAutoFocus={(e) => { if (document.activeElement?.matches('input, textarea')) e.preventDefault(); }}>
          {items.map((it, i) => it === 'line' ? <Drop.Separator key={i} asChild><hr /></Drop.Separator>
            : 'heading' in it ? <Drop.Label key={i} className="menu-label">{it.heading}</Drop.Label>
            : (
              <Drop.Item key={i} disabled={!!it.disabled} className={it.danger ? 'danger-item' : ''} onSelect={it.onSelect}>
                {it.icon && <Icon name={it.icon} size={16} />}{it.color !== undefined && <span className="swatch" style={tint(it.color)} />}<span className="clip">{it.label}</span>
              </Drop.Item>
            ))}
        </Drop.Content>
      </Drop.Portal>
    </Drop.Root>
  );
}

export function Dialog({ title, about, children, footer, onClose, width = 480, closeLabel = 'Close', locked, sticky }: { title: string; about?: ReactNode; children?: ReactNode; footer?: ReactNode; onClose: () => void; width?: number; closeLabel?: string; locked?: boolean; /** Ignore clicks on the backdrop, such as the second half of a double click. */ sticky?: boolean }) {
  // Dialogs here open from state, so remember the control that had focus and give it back.
  const back = useRef<HTMLElement | null>(null);
  if (back.current === null && typeof document !== 'undefined') back.current = document.activeElement as HTMLElement | null;
  return (
    <Dlg.Root open onOpenChange={(o) => { if (!o && !locked) onClose(); }}>
      <Dlg.Portal>
        <Dlg.Overlay className="scrim" />
        <Dlg.Content className="dialog" style={{ '--w': `${width}px` } as CSSProperties} {...(about ? {} : { 'aria-describedby': undefined })}
          onInteractOutside={(e) => { if (sticky) e.preventDefault(); }}
          onCloseAutoFocus={(e) => { e.preventDefault(); const el = back.current; if (el?.isConnected && el !== document.body) el.focus(); else document.querySelector<HTMLElement>('main')?.focus(); }}>
          <header><Dlg.Title asChild><h2 className="grow">{title}</h2></Dlg.Title><Dlg.Close asChild><IconButton icon="close" label={closeLabel} disabled={!!locked} /></Dlg.Close></header>
          <div className="body">{about && <Dlg.Description asChild><div className="quiet">{about}</div></Dlg.Description>}{children}</div>
          {footer && <footer>{footer}</footer>}
        </Dlg.Content>
      </Dlg.Portal>
    </Dlg.Root>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  const name = useRef(`seg-${Math.random().toString(36).slice(2)}`).current;
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => <label key={o.value}><input type="radio" name={name} checked={value === o.value} disabled={!!disabled} onChange={() => onChange(o.value)} />{o.label}</label>)}
    </div>
  );
}

/** Text that turns into a field. Enter or leaving saves, Escape cancels. */
export function EditableText({ value, label, onSave, className = '', editing, setEditing }: { value: string; label: string; onSave: (v: string) => void; className?: string; editing: boolean; setEditing: (b: boolean) => void }) {
  const [draft, setDraft] = useState(value);
  const button = useRef<HTMLButtonElement>(null);
  const done = useRef(false);
  useEffect(() => { if (editing) { setDraft(value); done.current = false; } }, [editing, value]);
  if (!editing) return <button ref={button} type="button" className={`editable ${className}`} title={`Rename ${value}`} onClick={() => setEditing(true)}><span className="clip">{value}</span><span className="sr"> (rename)</span></button>;
  const finish = (save: boolean, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = draft.trim();
    setEditing(false);
    if (save && next && next !== value) onSave(next);
    if (refocus) requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <input className={`field editable-input ${className}`} aria-label={label} autoFocus value={draft} maxLength={120} onFocus={(e) => e.target.select()} autoComplete="off"
      onChange={(e) => setDraft(e.target.value)} onBlur={() => finish(true, false)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true, true); } if (e.key === 'Escape') { e.stopPropagation(); finish(false, true); } }} />
  );
}

/* ---------- Toasts, undo and announcements ---------- */
export interface Toast { id: number; text: string; undo?: (() => unknown) | undefined; action?: { label: string; run: () => unknown } | undefined }
let toasts: Toast[] = [];
let undoStack: { toast: number; run: () => unknown }[] = [];
let spoken = '';
let nextToast = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());
const subscribe = (s: () => void) => { subs.add(s); return () => { subs.delete(s); }; };

/** Speaks once to screen readers. A trailing space makes repeats audible. */
export function announce(text: string) { spoken = text === spoken ? `${text}\u00a0` : text; emit(); }
export function toast(text: string, extra: Pick<Toast, 'undo' | 'action'> = {}) {
  const id = nextToast++;
  // Only the newest change shows Undo. Older ones stay reachable in order with the keyboard shortcut.
  toasts = [...toasts.slice(-2).map((t) => (extra.undo ? { ...t, undo: undefined } : t)), { id, text, ...extra }];
  if (extra.undo) undoStack = [...undoStack.slice(-19), { toast: id, run: extra.undo }];
  announce(extra.undo ? `${text} Undo is available.` : text);
}
export const dismissToast = (id: number) => { toasts = toasts.filter((t) => t.id !== id); emit(); };
/** Takes back the most recent change. Each change can be undone once. */
export async function undoLast(id?: number): Promise<boolean> {
  const item = id === undefined ? undoStack.at(-1) : undoStack.find((u) => u.toast === id);
  if (!item) return false;
  undoStack = undoStack.filter((u) => u !== item);
  dismissToast(item.toast);
  await item.run();
  announce('Undone.');
  return true;
}

const TOAST_MS = 10_000;
export function Toasts() {
  const list = useSyncExternalStore(subscribe, () => toasts);
  const say = useSyncExternalStore(subscribe, () => spoken);
  return (
    <>
      <div className="sr" role="status" aria-live="polite" aria-atomic="true">{say}</div>
      <section className="toasts" aria-label="Recent changes">{list.map((t) => <ToastRow key={t.id} t={t} />)}</section>
    </>
  );
}
function ToastRow({ t }: { t: Toast }) {
  const [hold, setHold] = useState(false);
  useEffect(() => { if (hold) return; const x = setTimeout(() => dismissToast(t.id), TOAST_MS); return () => clearTimeout(x); }, [hold, t.id]);
  return (
    <div className="toast" onPointerEnter={() => setHold(true)} onPointerLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}>
      <span className="grow">{t.text}</span>
      {t.action && <Button compact onClick={() => { dismissToast(t.id); void t.action!.run(); }}>{t.action.label}</Button>}
      {t.undo && <Button compact onClick={() => void undoLast(t.id)}>Undo</Button>}
      <IconButton icon="close" label="Dismiss message" onClick={() => dismissToast(t.id)} />
    </div>
  );
}

export function Marked({ parts }: { parts: { text: string; hit: boolean }[] }) { return <>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}</>; }
export const plural = (n: number, one: string, many = `${one}s`): string => `${new Intl.NumberFormat().format(n)} ${n === 1 ? one : many}`;
