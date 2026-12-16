import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useNativeSurfaceBlock } from '../native-surface';
import './navigation-ui.css';

export interface ContextMenuBarItem {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  /** Reason shown as tooltip; the item stays focusable and clickable (aria-disabled), onSelect reports the reason. */
  blocked?: string;
}

export type ContextMenuEntry =
  | { kind: 'item'; label: string; onSelect: () => void; disabled?: boolean; hint?: string }
  | { kind: 'heading'; label: string }
  | { kind: 'separator' }
  | { kind: 'title'; label: string; hint?: string }
  | { kind: 'bar'; items: ContextMenuBarItem[] };

/** Next index inside the bar for ArrowLeft/ArrowRight, wrapping. */
export function barStep(key: 'ArrowLeft' | 'ArrowRight', index: number, count: number): number {
  return (index + (key === 'ArrowRight' ? 1 : -1) + count) % count;
}

/** A contextmenu inside an open menu (right-click, or the menu key's keyup on a focused item) must not reach the host's handler. */
export function swallowContextMenu(event: { preventDefault(): void; stopPropagation(): void }): void {
  event.preventDefault();
  event.stopPropagation();
}

interface ContextMenuProps {
  x: number;
  y: number;
  label: string;
  entries: ContextMenuEntry[];
  onClose: () => void;
}

/** Keeps a menu of this size inside the viewport, 4 px from each edge. */
export function clampMenuPosition(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number): { left: number; top: number } {
  return {
    left: Math.max(4, Math.min(x, viewportWidth - width - 4)),
    top: Math.max(4, Math.min(y, viewportHeight - height - 4)),
  };
}

/** Fixed-position menu with keyboard support; closes on Escape, outside click, blur and resize. */
export function ContextMenu({ x, y, label, entries, onClose }: ContextMenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  useNativeSurfaceBlock(true);

  useLayoutEffect(() => {
    const element = menu.current!;
    const place = () => {
      const rect = element.getBoundingClientRect();
      const { left, top } = clampMenuPosition(x, y, rect.width, rect.height, window.innerWidth, window.innerHeight);
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    };
    place();
    // Access reasons arrive after opening and grow the menu; re-clamp without moving the focus.
    const observer = new ResizeObserver(place);
    observer.observe(element);
    element.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => observer.disconnect();
  }, [x, y]);

  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!menu.current?.contains(event.target as Node)) onClose(); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return <div ref={menu} className="context-menu" role="menu" aria-label={label} style={{ left: x, top: y }}
    onContextMenu={swallowContextMenu}
    onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); return; }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const bar = (document.activeElement as HTMLElement | null)?.closest('.context-menu-bar');
        if (!bar) return;
        event.preventDefault();
        const items = [...bar.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (index >= 0) items[barStep(event.key, index, items.length)]?.focus();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    }}>
    {entries.map((entry, index) => entry.kind === 'bar' ? <div key={index} className="context-menu-bar" role="presentation">
      {entry.items.map(item => <button key={item.label} type="button" role="menuitem" className="context-menu-bar-item"
        aria-disabled={item.blocked ? true : undefined} title={item.blocked ?? item.label}
        onClick={event => { if (event.detail > 1) return; onClose(); item.onSelect(); }}>
        {item.icon}<span>{item.label}</span>
      </button>)}
    </div>
      : entry.kind === 'title' ? <div key={index} className="context-menu-title" role="presentation"><span>{entry.label}</span>{entry.hint && <small>{entry.hint}</small>}</div>
      : entry.kind === 'separator' ? <div key={index} className="context-menu-separator" role="separator" />
      : entry.kind === 'heading' ? <div key={index} className="context-menu-heading" role="presentation">{entry.label}</div>
      : <button key={index} type="button" role="menuitem" disabled={entry.disabled} onClick={() => { onClose(); entry.onSelect(); }}>
        <span>{entry.label}</span>{entry.hint && <small>{entry.hint}</small>}
      </button>)}
  </div>;
}
