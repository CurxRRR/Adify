'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, X } from 'lucide-react';
import { canvasMenuPlacement, canvasMenuSector } from '@/lib/canvas-menu';

export type CanvasMenuCategory = { id: string; label: string; icon: ReactNode; items: { id: string; label: string; hint?: string; disabled?: boolean }[] };
type Props = { point: { x: number; y: number }; categories: CanvasMenuCategory[]; zh: boolean; onSelect: (id: string) => void; onClose: () => void };

export function CanvasRadialMenu({ point, categories, zh, onSelect, onClose }: Props) {
  const root = useRef<HTMLDialogElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 800, height: 600 });
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const category = categories.find(item => item.id === categoryId);
  const placement = canvasMenuPlacement(point, bounds);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setBounds({ width: element.clientWidth, height: element.clientHeight }));
    setBounds({ width: element.clientWidth, height: element.clientHeight });
    observer.observe(element);
    const previous = document.activeElement as HTMLElement | null;
    ring.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    return () => { observer.disconnect(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  useLayoutEffect(() => {
    if (categoryId) (list.current?.querySelector<HTMLButtonElement>('[data-menu-action]:not(:disabled)') || list.current?.querySelector<HTMLButtonElement>('button'))?.focus({ preventScroll: true });
  }, [categoryId]);
  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => { if (!root.current?.contains(event.target as Node)) onClose(); };
    window.addEventListener('blur', onClose);
    document.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('blur', onClose); document.removeEventListener('pointerdown', outside); };
  }, [onClose]);
  const back = () => {
    setCategoryId(null);
    requestAnimationFrame(() => ring.current?.querySelector<HTMLButtonElement>(`[data-menu-category="${categoryId}"]`)?.focus({ preventScroll: true }));
  };
  const keys = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return; }
    if (category && (event.key === 'ArrowLeft' || event.key === 'Backspace')) { event.preventDefault(); event.stopPropagation(); back(); return; }
    const arrow = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key);
    if (!arrow && !['Tab', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const container = event.key === 'Tab' ? root.current : category ? list.current : ring.current;
    const buttons = [...container?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []].filter(button => !button.closest('[inert]'));
    if (!buttons.length) return;
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' || (event.key === 'Tab' && event.shiftKey) ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
    buttons[next].focus({ preventScroll: true });
  };
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The dialog handles keyboard navigation and backdrop dismissal; its actions are native buttons.
  return <dialog open ref={root} className="canvas-radial-menu" aria-label={zh ? '创作圆环菜单' : 'Creative radial menu'} onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={keys} onPointerDown={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }} onClick={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
    <div ref={ring} className="canvas-radial-ring" style={{ left: placement.ring.x, top: placement.ring.y, transform: `scale(${placement.ring.size / 280})` }} inert={Boolean(category && placement.overlay)} aria-hidden={Boolean(category && placement.overlay)}>
      {categories.map((item, index) => {
        const sector = canvasMenuSector(index, categories.length);
        return <button type="button" key={item.id} className="canvas-radial-category" data-menu-category={item.id} style={{ clipPath: `path('${sector.path}')` }} aria-pressed={item.id === categoryId} aria-expanded={item.id === categoryId} onClick={() => setCategoryId(item.id)}><span style={{ left: sector.label.x, top: sector.label.y }}>{item.icon}<span>{item.label}</span></span></button>;
      })}
      <button type="button" className="canvas-radial-center" aria-label={zh ? '关闭创作菜单' : 'Close creative menu'} onClick={onClose}><X size={17} /><span>{zh ? '创作菜单' : 'CREATE'}</span><small>Esc</small></button>
    </div>
    {category && <div ref={list} className="canvas-radial-list" data-canvas-scroll style={{ left: placement.list.x, top: placement.list.y, width: placement.list.width, maxHeight: placement.list.height }}>
      <div className="canvas-radial-list-heading"><button type="button" onClick={back} aria-label={zh ? '返回圆环分类' : 'Back to categories'}><ArrowLeft size={15} /></button><span>{category.icon}{category.label}</span><small>{category.items.length}</small><button type="button" onClick={onClose} aria-label={zh ? '关闭创作菜单' : 'Close creative menu'}><X size={14} /></button></div>
      <fieldset className="canvas-radial-options" aria-label={category.label}>{category.items.map(item => <button key={item.id} type="button" data-menu-action={item.id} disabled={item.disabled} onClick={() => onSelect(item.id)}><span>{item.label}{item.hint && <small>{item.hint}</small>}</span><ChevronRight size={13} /></button>)}</fieldset>
    </div>}
  </dialog>;
}
