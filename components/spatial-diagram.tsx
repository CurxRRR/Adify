'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, LayoutTemplate, LoaderCircle } from 'lucide-react';
import type { SpatialState } from '@/lib/spatial-plan';

const palette = {
  living: ['#71b6b0', '起居', 'Living'], sleeping: ['#aaa1d5', '卧室', 'Sleeping'],
  service: ['#dfb579', '服务', 'Service'], circulation: ['#93aec8', '交通', 'Circulation'], outdoor: ['#a7c77e', '室外', 'Outdoor'],
} as const;

export function SpatialDiagram({ state, enabled, onEnabledChange, busy, language, previewOnly, embedded = false }: {
  state?: SpatialState; enabled: boolean; onEnabledChange: (value: boolean) => void;
  busy: boolean; language: 'zh' | 'en'; previewOnly: boolean; embedded?: boolean;
}) {
  const zh = language === 'zh';
  const [collapsed, setCollapsed] = useState(false);
  const [floorId, setFloorId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const plan = previewOnly ? undefined : state?.plan;
  const floor = plan?.floors.find(f => f.id === floorId) ?? plan?.floors[0];
  const blocks = plan?.blocks.filter(b => b.floorId === floor?.id) ?? [];
  const selected = blocks.find(b => b.id === selectedId);
  const footprint = floor?.footprint ?? [];
  const minX = Math.min(...footprint.map(r => r.x)), minY = Math.min(...footprint.map(r => r.y));
  const width = Math.max(...footprint.map(r => r.x + r.width)) - minX;
  const depth = Math.max(...footprint.map(r => r.y + r.depth)) - minY;
  const scale = floor ? Math.min(400 / width, 205 / depth) : 1;
  const px = (x: number) => 30 + (400 - width * scale) / 2 + (x - minX) * scale;
  const py = (y: number) => 25 + (205 - depth * scale) / 2 + (minY + depth - y) * scale;
  const message = previewOnly ? (zh ? '只读模型预览：几何关系图保留在原会话中' : 'Return to the conversation to see its spatial plan')
    : state?.status === 'pending' ? (zh ? '等待模型完成后生成几何关系与功能块…' : 'Waiting for the model before generating geometry and functional blocks…')
    : state?.status === 'planning' ? (zh ? '正在规划几何形态与功能块…' : 'Planning geometry and functional blocks…')
    : state?.status === 'error' ? state.message
    : state?.status === 'not-applicable' ? (zh ? '本次任务不涉及建筑空间' : 'This task does not involve architectural spaces')
    : zh ? '生成房屋时同步展示轮廓、功能分区与空间关系' : 'Generate a house to see its footprint, functions and relationships';

  return <section aria-label={zh ? '几何关系窗口' : 'Spatial relationships'} data-spatial-presentation={embedded ? 'card' : 'panel'} className={embedded ? 'spatial-card-content' : 'shrink-0 border-t border-[var(--line)] bg-[var(--panel)]'}>
    <div className="flex h-10 items-center justify-between gap-2 px-3 text-[11px]">
      {embedded ? <span className="flex min-w-0 items-center gap-2 text-[var(--muted-text)]">{state?.status === 'planning' && !previewOnly ? <LoaderCircle className="size-3 animate-spin" /> : <LayoutTemplate className="size-3.5 text-[var(--signal)]" />}{zh ? '空间约束' : 'Spatial constraints'}</span> : <button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} className="flex items-center gap-2">
        <LayoutTemplate className="size-3.5 text-[var(--signal)]" />
        <span>{zh ? '几何关系 · 功能块' : 'Geometry · Functions'}</span>
        {state?.status === 'planning' && !previewOnly ? <LoaderCircle className="size-3 animate-spin" /> : null}
        {collapsed ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
      </button>}
      <label className="flex items-center gap-1.5 text-[var(--muted-text)]">
        <input type="checkbox" checked={enabled} disabled={busy || previewOnly} onChange={e => onEnabledChange(e.target.checked)} className="accent-[#b8cd71]" />
        {zh ? '模型后生成' : 'Generate after model'}
      </label>
    </div>
    {embedded || !collapsed ? <div data-canvas-scroll className={`${embedded ? 'min-h-0 flex-1' : plan ? 'h-[min(340px,42vh)]' : 'h-28'} overflow-auto border-t border-[var(--line)]`}>
      {!plan || !floor ? <output className="flex h-full min-h-24 items-center justify-center px-6 text-center text-xs text-[var(--muted-text)]">{message}</output> : <>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3 text-[11px]">
          <span>{plan.title}</span>
          <select aria-label={zh ? '选择楼层' : 'Select floor'} value={floor.id} onChange={e => { setFloorId(e.target.value); setSelectedId(''); }} className="rounded border border-[var(--line)] bg-[var(--workspace)] px-2 py-1">
            {plan.floors.map(f => <option key={f.id} value={f.id}>{f.name} · {f.elevation} m</option>)}
          </select>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_160px] gap-3 px-3 pb-3">
          <div className="min-w-0">
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG has no native grouping landmark for interactive graphics. */}
            <svg viewBox="0 0 460 265" className="max-h-[230px] w-full" role="group" aria-label={zh ? `${floor.name}功能分区图，点击色块查看关系` : `${floor.name} functional layout; select a block for relationships`}>
              <title>{plan.title} · {floor.name}</title>
              {footprint.map((r, i) => <rect key={i} x={px(r.x)} y={py(r.y + r.depth)} width={r.width * scale} height={r.depth * scale} fill="var(--workspace)" stroke="var(--muted-text)" strokeWidth="1.5" strokeDasharray="4 3" />)}
              {blocks.map(block => {
                const x = px(block.x), y = py(block.y + block.depth), w = block.width * scale, h = block.depth * scale;
                const color = palette[block.function][0];
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG groups use keyboard-accessible button semantics.
                return <g key={block.id} role="button" tabIndex={0} aria-label={`${block.name}, ${block.width} × ${block.depth} m`} aria-pressed={selectedId === block.id} onClick={() => setSelectedId(block.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(block.id); } }} className="cursor-pointer outline-offset-2">
                  <title>{block.name} · {block.width} × {block.depth} m · {(block.width * block.depth).toFixed(1)} m²</title>
                  <rect x={x + 0.8} y={y + 0.8} width={Math.max(0.1, w - 1.6)} height={Math.max(0.1, h - 1.6)} rx="2" fill={color} fillOpacity={selectedId === block.id ? 0.85 : 0.35} stroke={color} strokeWidth={selectedId === block.id ? 2.5 : 1} />
                  {w > 24 && h > 18 ? <text x={x + w / 2} y={y + h / 2} textAnchor="middle" dominantBaseline="middle" fill="var(--text)" fontSize="10" pointerEvents="none">{block.name.length * 10 > w - 6 ? `${block.name.slice(0, Math.max(1, Math.floor((w - 16) / 10)))}…` : block.name}</text> : null}
                  {w > 50 && h > 42 ? <text x={x + w / 2} y={y + h / 2 + 15} textAnchor="middle" fill="var(--text)" fontSize="9" pointerEvents="none">{(block.width * block.depth).toFixed(1)} m²</text> : null}
                </g>;
              })}
              {plan.relations.filter(r => r.kind !== 'vertical' && (!selected || r.from === selected.id || r.to === selected.id)).map((r, i) => {
                const a = blocks.find(b => b.id === r.from), b = blocks.find(b => b.id === r.to);
                return a && b ? <line key={i} x1={px(a.x + a.width / 2)} y1={py(a.y + a.depth / 2)} x2={px(b.x + b.width / 2)} y2={py(b.y + b.depth / 2)} stroke="var(--text)" strokeOpacity="0.5" strokeWidth="1" strokeDasharray={r.kind === 'connected' ? '4 4' : '2 3'} pointerEvents="none"><title>{r.label}</title></line> : null;
              })}
              <text x="230" y="254" textAnchor="middle" fill="var(--muted-text)" fontSize="10">{width.toFixed(1)} × {depth.toFixed(1)} m · {zh ? '层高' : 'Height'} {floor.height} m · Y ↑</text>
            </svg>
            <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[10px] text-[var(--muted-text)]">{Object.entries(palette).map(([key, [color, name, en]]) => <span key={key} className="flex items-center gap-1"><span className="size-2 rounded-sm" style={{ background: color }} />{zh ? name : en}</span>)}</div>
          </div>
          <div className="max-h-64 overflow-auto pt-3 text-[10px] leading-relaxed text-[var(--muted-text)]">
            <p className="mb-2 text-[var(--text)]">{zh ? '设计约束 · 单位米' : 'Design constraints · metres'}</p>
            <p>{plan.summary}</p>
            <ul className="mt-2 space-y-1">{plan.constraints.map((c, i) => <li key={i}>· {c}</li>)}</ul>
            {selected ? <p className="mt-3 text-[var(--text)]">{selected.name} · {selected.width} × {selected.depth} m</p> : null}
            <p className="mt-3 text-[var(--text)]">{zh ? '空间关系（含跨层）' : 'Relationships (including floors)'}</p>
            <ul className="mt-1 space-y-1">{plan.relations.filter(r => selected ? r.from === selected.id || r.to === selected.id : blocks.some(b => b.id === r.from || b.id === r.to)).map((r, i) => <li key={i}>{plan.blocks.find(b => b.id === r.from)?.name} ↔ {plan.blocks.find(b => b.id === r.to)?.name} · {r.label}</li>)}</ul>
          </div>
        </div>
        <p className="border-t border-[var(--line)] px-3 py-2 text-[10px] text-[var(--muted-text)]">{zh ? '模型完成后生成的概念空间约束图 · 尚未从最终几何反向测量。点击功能块查看尺寸与关系。' : 'Conceptual constraints generated after modeling · Not reverse-measured from final geometry. Select a block for details.'}</p>
      </>}
    </div> : null}
  </section>;
}
