'use client';

import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ChevronsLeft, ChevronsRight, Grid2X2, Rotate3D } from 'lucide-react';

export type CameraView = 'perspective' | 'top' | 'right' | 'left' | 'front' | 'bottom';
type Side = 'free' | 'multi';
type Layout = { ratio: number; collapsed: Side | null; directions: CameraView[] };
const DEFAULT_LAYOUT: Layout = { ratio: 50, collapsed: null, directions: ['top', 'front', 'left', 'right'] };
const DIRECTIONS: CameraView[] = ['perspective', 'top', 'front', 'left', 'right', 'bottom'];
const clamp = (value: number) => Math.max(25, Math.min(75, value));

function readLayout(key: string, startWithFreeView: boolean): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (!saved && startWithFreeView) return {...DEFAULT_LAYOUT, collapsed:'multi'};
    return {
      ratio: Number.isFinite(saved?.ratio) ? clamp(saved.ratio) : 50,
      collapsed: saved?.collapsed === 'free' || saved?.collapsed === 'multi' ? saved.collapsed : null,
      directions: DEFAULT_LAYOUT.directions.map((fallback, i) => DIRECTIONS.includes(saved?.directions?.[i]) ? saved.directions[i] : fallback),
    };
  } catch { return DEFAULT_LAYOUT; }
}

export function ModelViewLayout({ sessionId, language, compact = false, renderView, overlay, startWithFreeView = false }: {
  startWithFreeView?: boolean;
  sessionId: string;
  language: 'zh' | 'en';
  compact?: boolean;
  renderView: (direction: CameraView, interactive: boolean) => ReactNode;
  overlay?: ReactNode;
}) {
  const zh = language === 'zh';
  const host = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const id = useId();
  const storageKey = `adify.model-views.v1.${sessionId}`;
  const [layout, setLayout] = useState(() => readLayout(storageKey,startWithFreeView));
  const [saveFailed, setSaveFailed] = useState(false);
  const [resizing, setResizing] = useState(false);
  useEffect(() => {
    let disposed = false;
    let failed = false;
    try { localStorage.setItem(storageKey, JSON.stringify(layout)); }
    catch { failed = true; }
    queueMicrotask(() => { if (!disposed) setSaveFailed(failed); });
    return () => { disposed = true; };
  }, [layout, storageKey]);
  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      if (pointer.current !== event.pointerId) return;
      const bounds = host.current?.getBoundingClientRect();
      if (bounds?.width) setLayout(current => ({ ...current, ratio: clamp((event.clientX - bounds.left) / bounds.width * 100) }));
    };
    const end = () => { pointer.current = null; setResizing(false); };
    // Continue beyond the narrow handle, including Electron surfaces without native pointer capture.
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', end);
    };
  }, []);
  const names: Record<CameraView, string> = zh
    ? { perspective: '透视图', top: '顶视图', right: '右视图', left: '左视图', front: '正视图', bottom: '底视图' }
    : { perspective: 'Perspective', top: 'Top', right: 'Right', left: 'Left', front: 'Front', bottom: 'Bottom' };
  const toggle = (side: Side) => {
    setLayout(current => ({ ...current, collapsed: current.collapsed === side ? null : side }));
    requestAnimationFrame(() => host.current?.querySelector<HTMLButtonElement>(`[data-toggle-view="${side}"]`)?.focus());
  };
  const resize = (event: PointerEvent<HTMLElement>) => {
    const bounds = host.current?.getBoundingClientRect();
    if (!bounds?.width) return;
    setLayout(current => ({ ...current, ratio: clamp((event.clientX - bounds.left) / bounds.width * 100) }));
  };
  const freeLabel = zh ? '自由视角' : 'Free view';
  const multiLabel = zh ? '多视角图' : 'Multi-view';
  return <div ref={host} className={`model-view-layout ${compact ? 'is-compact' : ''} ${resizing ? 'is-resizing' : ''}`} data-collapsed-view={layout.collapsed || 'none'} data-view-ratio={layout.ratio.toFixed(1)} style={{ gridTemplateColumns: layout.collapsed ? 'minmax(0, 1fr)' : `minmax(0, ${layout.ratio}fr) 6px minmax(0, ${100 - layout.ratio}fr)` }}>
    {layout.collapsed === 'free' && <button type="button" className="model-view-restore restore-free" data-toggle-view="free" aria-label={zh ? '展开自由视角' : 'Expand free view'} aria-expanded={false} onClick={() => toggle('free')}><ChevronsRight size={13} /><Rotate3D size={13} /><span>{freeLabel}</span></button>}
    {layout.collapsed !== 'free' && <section id={`${id}-free`} className="model-view-pane model-free-pane" aria-label={freeLabel}>
      <header className="model-pane-header"><span><Rotate3D size={13} />{freeLabel}</span><button type="button" data-toggle-view="free" aria-label={zh ? '收起自由视角' : 'Collapse free view'} aria-expanded={true} onClick={() => toggle('free')}><ChevronsLeft size={14} /></button></header>
      <div className="model-pane-body" data-model-orbit title={zh ? '直接拖动旋转 · 右键或 Shift 拖动平移 · 滚轮缩放' : 'Drag to orbit · Right-drag or Shift-drag to pan · Scroll to zoom'}>{renderView('perspective', true)}{!compact && overlay}{compact && <span className="model-orbit-hint">{zh ? '拖动旋转 · Shift 拖动平移' : 'Drag to orbit · Shift-drag to pan'}</span>}</div>
    </section>}
    {/* Focusable separators are interactive window splitters, with arrow-key and value semantics. */}
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
    {!layout.collapsed && <hr tabIndex={0} aria-orientation="vertical" aria-controls={`${id}-free`} aria-label={zh ? '调整左右视图比例' : 'Resize model view split'} aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(layout.ratio)} aria-valuetext={`${Math.round(layout.ratio)}% / ${100 - Math.round(layout.ratio)}%`} title={zh ? '拖动调整比例 · 双击恢复均分 · 方向键微调' : 'Drag to resize · Double-click to balance · Arrow keys to adjust'} className="model-view-divider" onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId); pointer.current = event.pointerId; setResizing(true); resize(event);
    }} onDoubleClick={() => setLayout(current => ({ ...current, ratio: 50 }))} onKeyDown={event => {
      const next = event.key === 'ArrowLeft' ? layout.ratio - 2 : event.key === 'ArrowRight' ? layout.ratio + 2 : event.key === 'Home' ? 25 : event.key === 'End' ? 75 : event.key === 'Enter' ? 50 : null;
      if (next === null) return;
      event.preventDefault(); event.stopPropagation(); setLayout(current => ({ ...current, ratio: clamp(next) }));
    }} />}
    {layout.collapsed !== 'multi' && <section id={`${id}-multi`} className="model-view-pane model-multi-pane" aria-label={multiLabel}>
      <header className="model-pane-header"><span><Grid2X2 size={13} />{multiLabel}</span><button type="button" data-toggle-view="multi" aria-label={zh ? '收起多视角图' : 'Collapse multi-view'} aria-expanded={true} onClick={() => toggle('multi')}><ChevronsRight size={14} /></button></header>
      <div className="model-quad-grid">{layout.directions.map((direction, index) => <div key={index} className="model-quad-cell" data-view-cell={index} data-view-direction={direction}>
        {renderView(direction, false)}
        <label className="model-view-direction"><span>{zh ? ['壹', '贰', '叁', '肆'][index] : String(index + 1).padStart(2, '0')}</span><select aria-label={zh ? `视图 ${index + 1} 方向` : `View ${index + 1} direction`} value={direction} onChange={event => setLayout(current => ({ ...current, directions: current.directions.map((value, i) => i === index ? event.target.value as CameraView : value) }))}>{DIRECTIONS.map(value => <option key={value} value={value}>{names[value]}</option>)}</select></label>
      </div>)}</div>
    </section>}
    {layout.collapsed === 'multi' && <button type="button" className="model-view-restore restore-multi" data-toggle-view="multi" aria-label={zh ? '展开多视角图' : 'Expand multi-view'} aria-expanded={false} onClick={() => toggle('multi')}><Grid2X2 size={13} /><span>{multiLabel}</span><ChevronsLeft size={13} /></button>}
    {saveFailed && <output className="model-view-save-error">{zh ? '视图布局暂未保存' : 'View layout could not be saved'}</output>}
  </div>;
}
