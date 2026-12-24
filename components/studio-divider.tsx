'use client';

import { useLayoutEffect, useRef } from 'react';
import './studio-divider.css';

const panes = {
  dock: ['资产与修改器', 'Inspector'],
  history: ['快照区', 'Snapshot timeline'],
  library: ['资产管理器', 'Asset library'],
  chat: ['对话区', 'Chat'],
  inspector: ['节点属性', 'Node inspector'],
};
type Pane = keyof typeof panes;

// A saved preference is never overwritten just because the window got smaller.
// On desktop the two outer panes share the space left over from the editor.
function bounds(pane: Pane, grid: HTMLElement): [number, number] {
  const width = grid.clientWidth;
  const spare = Math.max(0, width - 676 - 300 - 316);
  switch (pane) {
    case 'dock':
      return [228, Math.min(480, Math.max(238, width - 438))];
    case 'history':
      return [
        94,
        Math.min(340, Math.max(94, Math.floor(grid.clientHeight * 0.45))),
      ];
    case 'inspector':
      return [230, Math.min(480, Math.max(305, width - 410))];
    case 'library':
      return [228, Math.min(440, 300 + Math.floor(spare * 0.42))];
    case 'chat':
      return [
        252,
        Math.min(
          520,
          grid.dataset.library === 'open'
            ? 316 + Math.floor(spare * 0.58)
            : Math.max(
                268,
                width - 676 - (grid.dataset.library === 'closed' ? 28 : 0),
              ),
        ),
      ];
  }
}

// The separator is absolutely positioned on a grid line. Updating that grid's
// CSS variable leaves the model, draft edits and WebGL contexts mounted.
export function StudioDivider({
  pane,
  language = 'zh',
}: {
  pane: Pane;
  language?: 'zh' | 'en';
}) {
  const ref = useRef<HTMLHRElement>(null);
  const horizontal = pane === 'history';
  const zh = language === 'zh';
  const id = 'studio-' + pane;
  useLayoutEffect(() => {
    const bar = ref.current!;
    const grid = bar.parentElement!;
    const panel = grid.querySelector<HTMLElement>('#' + id)!;
    const property = '--pane-' + pane;
    const key =
      'adify.layout.v1.' +
      (grid.closest('.adify-web') ? 'web.' : 'desktop.') +
      pane;
    const sign = pane === 'library' || pane === 'dock' ? 1 : -1;
    const measure = () => (horizontal ? panel.offsetHeight : panel.offsetWidth);
    const axis = (e: PointerEvent) => (horizontal ? e.clientY : e.clientX);
    let preference: number | null = null;
    let drag: { pointer: number; at: number; size: number } | undefined;
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isFinite(saved) && saved > 0) preference = saved;
    } catch {
      /* Storage is optional in offline workbenches. */
    }

    function render(value: number | null) {
      const [min, max] = bounds(pane, grid);
      if (value === null) grid.style.removeProperty(property);
      else
        grid.style.setProperty(
          property,
          Math.round(Math.min(max, Math.max(min, value))) + 'px',
        );
      panel.toggleAttribute('data-sized', value !== null);
      const size = measure();
      bar.setAttribute('aria-valuemin', String(Math.min(min, size)));
      bar.setAttribute('aria-valuemax', String(Math.max(max, size)));
      bar.setAttribute('aria-valuenow', String(size));
      bar.setAttribute('aria-valuetext', size + ' px');
    }
    function commit(value: number | null) {
      render(value);
      preference = value === null ? null : measure();
      try {
        if (preference === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(preference));
      } catch {
        /* The layout can still be changed for this session. */
      }
    }
    function down(e: PointerEvent) {
      if (e.button !== 0 || !e.isPrimary || drag) return;
      e.preventDefault();
      e.stopPropagation();
      bar.focus({ preventScroll: true });
      bar.setPointerCapture(e.pointerId);
      drag = { pointer: e.pointerId, at: axis(e), size: measure() };
      bar.dataset.dragging = 'true';
    }
    function move(e: PointerEvent) {
      if (drag?.pointer !== e.pointerId) return;
      render(drag.size + sign * (axis(e) - drag.at));
    }
    function finish(e?: PointerEvent) {
      if (!drag || (e && e.pointerId !== drag.pointer)) return;
      const { pointer, at, size } = drag;
      drag = undefined;
      delete bar.dataset.dragging;
      if (bar.hasPointerCapture(pointer)) bar.releasePointerCapture(pointer);
      if (e?.type === 'pointerup' && axis(e) !== at)
        commit(size + sign * (axis(e) - at));
      else render(preference);
    }
    function reset() {
      commit(null);
    }
    function keydown(e: KeyboardEvent) {
      const [min, max] = bounds(pane, grid);
      const step = (e.shiftKey ? 40 : 10) * sign;
      if (e.key === 'Escape' && drag) finish();
      else if (drag) return;
      else if (e.key === 'Enter') reset();
      else if (e.key === 'Home') commit(min);
      else if (e.key === 'End') commit(max);
      else if (e.key === (horizontal ? 'ArrowUp' : 'ArrowLeft'))
        commit(measure() - step);
      else if (e.key === (horizontal ? 'ArrowDown' : 'ArrowRight'))
        commit(measure() + step);
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    render(preference);
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!drag) render(preference);
      });
    });
    observer.observe(grid);
    observer.observe(panel);
    bar.addEventListener('pointerdown', down);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', finish);
    bar.addEventListener('lostpointercapture', finish);
    bar.addEventListener('dblclick', reset);
    bar.addEventListener('keydown', keydown);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      bar.removeEventListener('pointerdown', down);
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', finish);
      bar.removeEventListener('lostpointercapture', finish);
      bar.removeEventListener('dblclick', reset);
      bar.removeEventListener('keydown', keydown);
      grid.style.removeProperty(property);
      panel.removeAttribute('data-sized');
    };
  }, [horizontal, id, pane]);
  // The native separator is a keyboard-operated splitter, not a decorative line.
  return (
    <hr
      ref={ref}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className="studio-divider"
      data-pane={pane}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-controls={id}
      aria-label={
        zh
          ? '调整' + panes[pane][0] + (horizontal ? '高度' : '宽度')
          : 'Resize ' + panes[pane][1]
      }
      title={
        zh
          ? '拖动调整 · 双击恢复默认 · 方向键微调'
          : 'Drag to resize · Double-click to reset · Arrow keys to adjust'
      }
    />
  );
}
