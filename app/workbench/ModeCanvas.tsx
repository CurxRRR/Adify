'use client';
/* oxlint-disable jsx-a11y/prefer-tag-over-role */

import { useMemo, useRef, useState } from 'react';
import { Box, Focus, Grid3X3, Move3D, Orbit, ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { projectObjects } from './data';
import type { GeometryDepth, LayoutMode } from './types';
import { ThreeScene } from './ThreeScene';

type ModeCanvasProps = {
  layout: LayoutMode;
  selectedObjectId: string;
  onSelect: (id: string) => void;
  showGrid: boolean;
  showAxes: boolean;
  onToggleGrid: () => void;
  onToggleAxes: () => void;
  complexity: number;
  depth: GeometryDepth;
  displayQuality: 'standard' | 'high';
  previewActive: boolean;
};

const graphEdges = [
  ['assembly', 'core'],
  ['core', 'branch-east'],
  ['core', 'branch-north'],
  ['core', 'branch-west'],
  ['core', 'supports'],
] as const;

const initialNodes = {
  assembly: { x: 126, y: 88, label: '结构系统' },
  core: { x: 345, y: 210, label: '中央节点' },
  'branch-east': { x: 602, y: 136, label: '东向分支' },
  'branch-north': { x: 506, y: 350, label: '北向分支' },
  'branch-west': { x: 160, y: 352, label: '西向分支' },
  supports: { x: 670, y: 320, label: '末端支点' },
};

export function ModeCanvas(props: ModeCanvasProps) {
  const selected = projectObjects.find((object) => object.id === props.selectedObjectId) ?? projectObjects[0];
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[#edf2f2]">
      {props.layout === 'point' ? (
        <PointLayout selectedObjectId={props.selectedObjectId} onSelect={props.onSelect} previewActive={props.previewActive} />
      ) : null}
      {props.layout === 'surface' ? (
        <SurfaceLayout selectedObjectId={props.selectedObjectId} onSelect={props.onSelect} previewActive={props.previewActive} />
      ) : null}
      {props.layout === 'volume' ? (
        <ThreeScene
          selectedObjectId={props.selectedObjectId}
          onSelect={props.onSelect}
          showGrid={props.showGrid}
          showAxes={props.showAxes}
          complexity={props.complexity}
          depth={props.depth}
          displayQuality={props.displayQuality}
          previewActive={props.previewActive}
        />
      ) : null}

      {props.showGrid ? <div className="technical-screen-grid pointer-events-none absolute inset-0" aria-hidden="true" /> : null}

      <div className="pointer-events-none absolute right-4 top-4 w-[184px] border-l-2 border-[#c95b3d] bg-white/88 px-3 py-2 shadow-sm backdrop-blur-sm">
        <p className="font-mono text-[12px] font-semibold tracking-[0.14em] text-[#315f68]">STRUCTURE CHECK</p>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[12px] text-slate-600">
          <span>OBJECTS</span><strong className="text-right font-medium text-slate-900">18</strong>
          <span>BRANCH</span><strong className="text-right font-medium text-slate-900">12</strong>
          <span>SPAN</span><strong className="text-right font-medium text-slate-900">18.4 m</strong>
          <span>CHECK</span><strong className="text-right font-medium text-emerald-700">PASSED</strong>
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-16 left-4 flex items-end gap-3 font-mono text-[12px] text-slate-500">
        <div className="flex size-10 items-center justify-center rounded-full border border-[#315f68] bg-white/75">
          <span className="size-4 rounded-full border-2 border-[#c95b3d]" />
        </div>
        <div>
          <p className="tracking-[0.12em] text-slate-700">ACTIVE OBJECT</p>
          <p className="mt-1 text-[#8d3f2b]">{selected.name}</p>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <div className="pointer-events-auto flex items-center gap-1 rounded-[10px] border border-slate-200 bg-white/95 p-1 shadow-lg shadow-slate-900/10 backdrop-blur">
          <ToolButton icon={Grid3X3} label="网格" active={props.showGrid} onClick={props.onToggleGrid} />
          <ToolButton icon={Move3D} label="坐标轴" active={props.showAxes} onClick={props.onToggleAxes} />
          <span className="mx-1 h-6 w-px bg-slate-200" />
          <ToolButton icon={Focus} label="聚焦" onClick={() => props.onSelect(props.selectedObjectId)} />
          <ToolButton icon={Orbit} label={props.layout === 'volume' ? '拖动旋转 · 滚轮缩放' : '拖动平移 · 滚轮缩放'} disabled />
          <ToolButton icon={ScanLine} label="隔离" disabled />
        </div>
      </div>

      <div className="absolute left-4 top-4 border border-slate-300 border-l-[3px] border-l-[#315f68] bg-white/92 px-3 py-2 shadow-sm backdrop-blur">
        <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <Box className="size-4 text-[#c95b3d]" /> 仿生分支结构
        </p>
        <p className="mt-0.5 text-xs text-slate-500">
          {props.layout === 'point' ? '关系网络' : props.layout === 'surface' ? '水平投影 · +4.65 m' : '结构模型 · 透视'}
        </p>
      </div>
    </div>
  );
}

function ToolButton({ icon: Icon, label, active, disabled, onClick }: { icon: typeof Grid3X3; label: string; active?: boolean; disabled?: boolean; onClick?: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      title={disabled ? `${label}：当前原型暂不提供单独操作` : label}
      onClick={onClick}
      className={`h-8 rounded-lg px-2.5 text-xs ${active ? 'bg-blue-50 text-blue-700 hover:bg-blue-100' : 'text-slate-600'}`}
    >
      <Icon className="size-4" />
      <span className="hidden 2xl:inline">{label}</span>
    </Button>
  );
}

function PointLayout({ selectedObjectId, onSelect, previewActive }: { selectedObjectId: string; onSelect: (id: string) => void; previewActive: boolean }) {
  const [nodes, setNodes] = useState(initialNodes);
  const [dragging, setDragging] = useState<keyof typeof initialNodes | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const moveNode = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !svgRef.current) return;
    const bounds = svgRef.current.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 760;
    const y = ((event.clientY - bounds.top) / bounds.height) * 460;
    setNodes((current) => ({ ...current, [dragging]: { ...current[dragging], x, y } }));
  };

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 760 460"
      className="size-full touch-none"
      onPointerMove={moveNode}
      onPointerUp={() => setDragging(null)}
      onPointerLeave={() => setDragging(null)}
      aria-label="节点关系布局"
    >
      <defs>
        <pattern id="point-grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#d9dee4" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="760" height="460" fill="url(#point-grid)" />
      {graphEdges.map(([from, to]) => {
        const a = nodes[from];
        const b = nodes[to];
        return <line key={`${from}-${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#9aa6b2" strokeWidth="2" />;
      })}
      {previewActive ? <path d="M345 210 C430 210 460 238 548 248" fill="none" stroke="#c95b3d" strokeWidth="8" opacity="0.28" strokeDasharray="12 8" /> : null}
      {Object.entries(nodes).map(([id, node]) => {
        const selected = selectedObjectId === id;
        return (
          <g
            key={id}
            role="button"
            tabIndex={0}
            aria-label={`选择${node.label}`}
            transform={`translate(${node.x} ${node.y})`}
            className="cursor-move outline-none"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              setDragging(id as keyof typeof initialNodes);
              onSelect(id);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') onSelect(id);
            }}
          >
            <circle r={selected ? 27 : 23} fill={selected ? '#dbeafe' : '#ffffff'} stroke={selected ? '#2563eb' : '#94a3b8'} strokeWidth={selected ? 3 : 2} />
            <circle r="6" fill={selected ? '#2563eb' : '#64748b'} />
            <rect x="-49" y="34" width="98" height="27" rx="7" fill="#ffffff" stroke={selected ? '#93c5fd' : '#d7dce2'} />
            <text y="52" textAnchor="middle" fontSize="13" fill="#334155">{node.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

const regions = [
  { id: 'branch-west', points: '132,154 330,105 365,213 172,268', label: '西侧承力区', x: 238, y: 184 },
  { id: 'branch-north', points: '330,105 530,144 500,265 365,213', label: '北侧覆盖区', x: 430, y: 178 },
  { id: 'branch-east', points: '530,144 675,230 555,350 500,265', label: '东侧承力区', x: 580, y: 244 },
  { id: 'supports', points: '172,268 365,213 555,350 330,386', label: '边界支撑区', x: 356, y: 312 },
] as const;

function SurfaceLayout({ selectedObjectId, onSelect, previewActive }: { selectedObjectId: string; onSelect: (id: string) => void; previewActive: boolean }) {
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const selectedLabel = useMemo(() => regions.find((region) => region.id === selectedObjectId)?.label, [selectedObjectId]);

  return (
    <svg
      viewBox="0 0 760 460"
      className="size-full touch-none"
      aria-label="二维区域与边界布局"
      onWheel={(event) => {
        event.preventDefault();
        setView((current) => ({ ...current, scale: Math.min(1.8, Math.max(0.72, current.scale + (event.deltaY > 0 ? -0.08 : 0.08))) }));
      }}
      onPointerDown={(event) => {
        if (event.target instanceof SVGRectElement && event.target.dataset.panSurface === 'true') {
          setDragStart({ x: event.clientX, y: event.clientY, originX: view.x, originY: view.y });
        }
      }}
      onPointerMove={(event) => {
        if (!dragStart) return;
        setView((current) => ({ ...current, x: dragStart.originX + event.clientX - dragStart.x, y: dragStart.originY + event.clientY - dragStart.y }));
      }}
      onPointerUp={() => setDragStart(null)}
      onPointerLeave={() => setDragStart(null)}
    >
      <rect width="760" height="460" fill="#f4f6f8" data-pan-surface="true" />
      <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
        <path d="M116 138 L334 84 L548 126 L700 222 L572 372 L326 410 L148 282 Z" fill="#ffffff" stroke="#64748b" strokeWidth="3" />
        {regions.map((region, index) => {
          const selected = selectedObjectId === region.id;
          return (
            <g key={region.id} role="button" tabIndex={0} className="cursor-pointer outline-none" onClick={() => onSelect(region.id)} onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onSelect(region.id)}>
              <polygon points={region.points} fill={selected ? '#dbeafe' : index % 2 ? '#e8edf2' : '#f0f3f6'} stroke={selected ? '#2563eb' : '#94a3b8'} strokeWidth={selected ? 3 : 1.5} />
              <text x={region.x} y={region.y} textAnchor="middle" fontSize="13" fontWeight={selected ? 600 : 500} fill={selected ? '#1d4ed8' : '#475569'}>{region.label}</text>
            </g>
          );
        })}
        <circle cx="365" cy="213" r="24" fill={selectedObjectId === 'core' ? '#2563eb' : '#64748b'} stroke="#ffffff" strokeWidth="6" className="cursor-pointer" onClick={() => onSelect('core')} />
        <text x="365" y="218" textAnchor="middle" fontSize="12" fill="#ffffff">核心</text>
        {previewActive ? <path d="M365 213 L620 130 L708 188 L555 350 Z" fill="#f4c7b8" stroke="#c95b3d" strokeWidth="2" strokeDasharray="10 7" opacity="0.68" /> : null}

        <g fill="#475569" fontSize="12">
          <line x1="116" y1="116" x2="548" y2="104" stroke="#64748b" strokeWidth="1" />
          <line x1="116" y1="110" x2="116" y2="124" stroke="#64748b" />
          <line x1="548" y1="98" x2="548" y2="112" stroke="#64748b" />
          <text x="332" y="96" textAnchor="middle">18.4 m</text>
          <line x1="714" y1="222" x2="588" y2="372" stroke="#64748b" strokeWidth="1" />
          <text x="663" y="305" transform="rotate(-50 663 305)" textAnchor="middle">9.6 m</text>
        </g>
      </g>
      <text x="20" y="438" fontSize="12" fill="#64748b">{selectedLabel ? `已选：${selectedLabel}` : '拖动空白区域平移 · 滚轮缩放'}</text>
    </svg>
  );
}
