'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { X } from 'lucide-react';
import { anchorPoint, connectionPath, nearestAnchor, type CanvasAnchor, type CanvasRect, type CanvasSide, type CanvasViewport, type ConnectionAnchors } from '@/lib/workflow-canvas';

export type ConnectionNode = CanvasRect & { id: string; title: string };
export type CanvasConnection = { id: string; source: string; target: string; from: CanvasSide; to: CanvasSide; content?: boolean };
type Endpoint = 'source' | 'target';
type Selection = { id: string; endpoint: Endpoint };

export function CanvasConnections({ world, nodes, connections, anchors, viewport, style, zh, onChange }: {
  world: RefObject<HTMLDivElement | null>; nodes: ConnectionNode[]; connections: CanvasConnection[];
  anchors: ConnectionAnchors; viewport: CanvasViewport; style: 'straight' | 'elbow' | 'hidden'; zh: boolean;
  onChange: (id: string, endpoint: Endpoint, anchor?: CanvasAnchor) => void;
}) {
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [selected, setSelected] = useState<Selection | null>(null);
  const drag = useRef<(Selection & { pointer: number; element: HTMLElement }) | null>(null);
  const nodeIds = JSON.stringify(nodes.map(node => node.id));
  useEffect(() => {
    const observer = new ResizeObserver(entries => {
      setSizes(current => {
        const next = { ...current };
        let changed = false;
        for (const entry of entries) {
          const element = entry.target as HTMLElement;
          const id = element.dataset.canvasNode!;
          const width = element.offsetWidth, height = element.offsetHeight;
          if (next[id]?.width !== width || next[id]?.height !== height) { next[id] = { width, height }; changed = true; }
        }
        return changed ? next : current;
      });
    });
    world.current?.querySelectorAll('[data-canvas-node]').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [nodeIds, world]);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current || event.pointerId !== current.pointer) return;
      const bounds = current.element.getBoundingClientRect();
      onChange(current.id, current.endpoint, nearestAnchor({ x: event.clientX, y: event.clientY }, { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }));
    };
    const end = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', end);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('blur', end); };
  }, [onChange]);
  const nodeMap = new Map(nodes.map(node => [node.id, { ...node, ...sizes[node.id] }]));
  const edgeGroups = new Map<string, string[]>();
  for (const link of connections) for (const endpoint of ['source', 'target'] as const) {
    const side = endpoint === 'source' ? link.from : link.to;
    const key = JSON.stringify([link[endpoint], side]);
    const group = edgeGroups.get(key) || [];
    group.push(`${link.id}:${endpoint}`); edgeGroups.set(key, group);
  }
  const resolved = connections.flatMap(link => {
    const source = nodeMap.get(link.source), target = nodeMap.get(link.target);
    if (!source || !target) return [];
    const ends = (['source', 'target'] as const).map(endpoint => {
      const node = endpoint === 'source' ? source : target, side = endpoint === 'source' ? link.from : link.to;
      const group = edgeGroups.get(JSON.stringify([node.id, side]))!;
      const fallback = { side, offset: (group.indexOf(`${link.id}:${endpoint}`) + 1) / (group.length + 1) };
      const anchor = anchors[link.id]?.[endpoint] || fallback;
      return { endpoint, node, anchor, point: anchorPoint(node, anchor) };
    });
    return [{ ...link, ends }];
  });
  const activeLink = resolved.find(link => link.id === selected?.id);
  const active = activeLink?.ends.find(end => end.endpoint === selected?.endpoint);
  const sideNames: Record<CanvasSide, string> = zh ? { top: '上边', right: '右边', bottom: '下边', left: '左边' } : { top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' };
  if (style === 'hidden') return null;
  return <>
    <svg className="canvas-connections" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }} aria-hidden="true">{resolved.map(link => {
      const [from, to] = link.ends;
      return <g key={link.id} data-content-link={link.content || undefined} data-connection-id={link.id}><path d={connectionPath(from.point, to.point, from.anchor.side, to.anchor.side, style)} /><circle cx={from.point.x} cy={from.point.y} r="3" /><circle cx={to.point.x} cy={to.point.y} r="3" /></g>;
    })}</svg>
    <div className="canvas-endpoints">{resolved.flatMap(link => link.ends.map(end => <button key={`${link.id}:${end.endpoint}`} type="button" className="canvas-endpoint" data-connection-id={link.id} data-endpoint={end.endpoint} data-anchor-side={end.anchor.side} data-anchor-offset={end.anchor.offset} aria-pressed={selected?.id === link.id && selected.endpoint === end.endpoint} aria-label={`${zh ? '调整连线' : 'Adjust connection'} ${end.node.title} · ${end.endpoint === 'source' ? zh ? '起点' : 'Start' : zh ? '终点' : 'End'}`} title={zh ? '拖动到任一边 · 点击设置边与位置 · 方向键沿边移动' : 'Drag to any edge · Click for edge and position · Arrow keys to move along the edge'} style={{ left: viewport.x + end.point.x * viewport.zoom, top: viewport.y + end.point.y * viewport.zoom }} onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
      const element = [...(world.current?.querySelectorAll<HTMLElement>('[data-canvas-node]') || [])].find(element => element.dataset.canvasNode === end.node.id);
      if (element) drag.current = { id: link.id, endpoint: end.endpoint, pointer: event.pointerId, element };
      setSelected({ id: link.id, endpoint: end.endpoint });
    }} onClick={() => setSelected({ id: link.id, endpoint: end.endpoint })} onKeyDown={event => {
      if (event.key === 'Escape') { setSelected(null); event.stopPropagation(); return; }
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -0.02 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 0.02 : 0;
      if (!delta) return;
      event.preventDefault(); event.stopPropagation(); onChange(link.id, end.endpoint, { ...end.anchor, offset: Math.max(0, Math.min(1, end.anchor.offset + delta)) });
    }}><i /></button>))}</div>
    {active && activeLink && <div className="canvas-anchor-settings" data-canvas-scroll aria-label={zh ? '连线点设置' : 'Connection point settings'}>
      <div className="canvas-anchor-heading"><span title={active.node.title}>{active.node.title} · {active.endpoint === 'source' ? zh ? '起点' : 'Start' : zh ? '终点' : 'End'}</span><button type="button" onClick={() => setSelected(null)} aria-label={zh ? '关闭连线设置' : 'Close connection settings'}><X size={13} /></button></div>
      <div className="canvas-anchor-fields"><label>{zh ? '所在边' : 'Edge'}<select aria-label={zh ? '连线点所在边' : 'Connection edge'} value={active.anchor.side} onChange={event => onChange(activeLink.id, active.endpoint, { ...active.anchor, side: event.target.value as CanvasSide })}>{Object.entries(sideNames).map(([side, name]) => <option key={side} value={side}>{name}</option>)}</select></label><label>{zh ? '位置' : 'Position'}<input type="range" min={0} max={100} step={1} aria-label={zh ? '连线点位置' : 'Connection position'} value={Math.round(active.anchor.offset * 100)} onChange={event => onChange(activeLink.id, active.endpoint, { ...active.anchor, offset: Number(event.target.value) / 100 })} /><output>{Math.round(active.anchor.offset * 100)}%</output></label><button type="button" onClick={() => onChange(activeLink.id, active.endpoint)}>{zh ? '重置' : 'Reset'}</button></div>
    </div>}
  </>;
}
