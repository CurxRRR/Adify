'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, ChevronDown, ChevronRight, Circle, Cone, Cylinder, Focus, Layers3, Minus, Plus, Torus } from 'lucide-react';
import { primitiveNames, relationNames, type Part } from '@/lib/primitive-model';
import './primitive-structure.css';

type Props = { parts: Part[]; selectedIds: string[]; onSelect: (ids: string[]) => void };
type StructureNode = { key: string; name: string; part?: Part; groupIds?: string[]; children: StructureNode[] };
const icons = { box: Box, cylinder: Cylinder, sphere: Circle, cone: Cone, torus: Torus };

function forestOf(parts: Part[]) {
  const byParent = new Map<string | null, Part[]>();
  for (const part of parts) {
    const parent = part.relation?.parentId ?? null;
    const list = byParent.get(parent);
    if (list) list.push(part);
    else byParent.set(parent, [part]);
  }
  function childrenOf(parent: string | null): StructureNode[] {
    const siblings = byParent.get(parent) ?? [];
    const repeated = new Map<string, StructureNode[]>();
    const nodes = siblings.map(part => {
      const node = { key: 'part:' + part.id, name: part.name, part, children: childrenOf(part.id) };
      const prefix = part.name.replace(/\s*\d+\s*$/, '').trim();
      if (prefix && prefix !== part.name) {
        const key = JSON.stringify([prefix, part.kind, part.relation?.type]);
        const matches = repeated.get(key);
        if (matches) matches.push(node); else repeated.set(key, [node]);
      }
      return node;
    });
    const grouped = new Map<string, StructureNode | null>();
    for (const [key, members] of repeated) {
      if (members.length < 4) continue;
      for (const member of members) grouped.set(member.key, null);
      grouped.set(members[0].key, {
        key: 'group:' + JSON.stringify([parent, key]), name: members[0].name.replace(/\s*\d+\s*$/, '').trim(),
        children: members, groupIds: members.map(member => member.part!.id),
      });
    }
    return nodes.flatMap(node => grouped.has(node.key) ? grouped.get(node.key) ?? [] : node);
  }
  return childrenOf(null);
}

function useStructure({ parts, selectedIds, onSelect }: Props) {
  const roots = useMemo(() => forestOf(parts), [parts]);
  // By default normal branches are open, patterned siblings are one closed group.
  const [toggled, setToggled] = useState(() => new Set<string>());
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  function expand(node: StructureNode) {
    setToggled(current => {
      const next = new Set(current);
      if (next.has(node.key)) next.delete(node.key); else next.add(node.key);
      return next;
    });
  }
  function select(node: StructureNode, additive: boolean) {
    const ids = node.part ? [node.part.id] : node.groupIds ?? [];
    if (!additive) { onSelect(ids); return; }
    const next = new Set(selectedIds);
    const remove = ids.every(id => next.has(id));
    for (const id of ids) { if (remove) next.delete(id); else next.add(id); }
    onSelect([...next]);
  }
  return {
    roots, expand, select, isOpen: (n: StructureNode) => n.groupIds ? toggled.has(n.key) : !toggled.has(n.key),
    selected: (n: StructureNode) => n.part ? selected.has(n.part.id) : !!n.groupIds?.some(id => selected.has(id)),
  };
}

function relationship(node: StructureNode) {
  const sample = node.part ?? node.children[0].part!;
  return sample.relation ? relationNames[sample.relation.type] : '自由';
}

export function PrimitiveTree(props: Props) {
  const tree = useStructure(props);
  function row(node: StructureNode, depth: number) {
    const open = tree.isOpen(node);
    const Icon = node.part ? icons[node.part.kind] : Layers3;
    return <li key={node.key}>
      <div className="ps-tree-row" data-selected={tree.selected(node)} style={{ paddingLeft: 3 + Math.min(5, depth) * 8 }}>
        {node.children.length
          ? <button type="button" className="ps-tree-caret" onClick={() => tree.expand(node)} aria-expanded={open} aria-label={(open ? '收起' : '展开') + node.name}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button> : <span className="ps-tree-spacer" />}
        <button type="button" className="ps-tree-part" data-part-id={node.part?.id}
          aria-pressed={tree.selected(node)} title={node.name + ' · ' + relationship(node)}
          onClick={e => tree.select(node, e.shiftKey)}>
          <Icon size={13} strokeWidth={1.5} />
          <span>{node.name}</span>
          <small>{node.groupIds ? '×' + node.groupIds.length : relationship(node)}</small>
        </button>
      </div>
      {open && !!node.children.length && <ul>{node.children.map(child => row(child, depth + 1))}</ul>}
    </li>;
  }
  return <nav className="ps-tree" aria-label="素体构成树">
    {tree.roots.length ? <ul>{tree.roots.map(root => row(root, 0))}</ul> : <p>添加素体后，这里会显示构成关系。</p>}
  </nav>;
}

const cardWidth = 132, cardHeight = 50, colGap = 15, rowGap = 40, pad = 24;
type GraphPoint = { node: StructureNode; x: number; y: number; parent: GraphPoint | null };

function layoutGraph(roots: StructureNode[], open: (node: StructureNode) => boolean) {
  const points: GraphPoint[] = [];
  let column = 0, maxDepth = 0;
  function visit(node: StructureNode, depth: number, parent: GraphPoint | null): GraphPoint {
    maxDepth = Math.max(depth, maxDepth);
    const point = { node, x: 0, y: pad + depth * (cardHeight + rowGap), parent };
    points.push(point);
    if (open(node) && node.children.length) {
      const children = node.children.map(child => visit(child, depth + 1, point));
      point.x = (children[0].x + children[children.length - 1].x) / 2;
    } else {
      point.x = pad + column * (cardWidth + colGap);
      column += 1;
    }
    return point;
  }
  for (const root of roots) visit(root, 0, null);
  return { points, width: 2 * pad + column * (cardWidth + colGap) - colGap,
    height: 2 * pad + maxDepth * (cardHeight + rowGap) + cardHeight };
}

export function PrimitiveGraph(props: Props) {
  const tree = useStructure(props);
  const graph = layoutGraph(tree.roots, tree.isOpen);
  const [zoom, setZoom] = useState<number | null>(null);
  const [available, setAvailable] = useState({ w: 640, h: 420 });
  const scroll = useRef<HTMLDivElement>(null);
  const fit = Math.max(0.01, Math.min(1.1, (available.w - 10) / graph.width, (available.h - 8) / graph.height));
  const scale = zoom ?? Math.max(0.69, fit);
  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setAvailable({ w: element.clientWidth, h: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!scroll.current || zoom !== null) return;
    scroll.current.scrollLeft = Math.max(0, (graph.width * scale - scroll.current.clientWidth) / 2);
  }, [graph.width, scale, zoom]);
  return <div className="ps-graph" aria-label="素体关系图">
    <div className="ps-graph-scroll" ref={scroll}>
      {tree.roots.length === 0 ? <p>添加素体来建立第一条关系。</p> :
        <div className="ps-graph-size" style={{ width: graph.width * scale, height: graph.height * scale }}>
          <div className="ps-graph-world" style={{ width: graph.width, height: graph.height, transform: 'scale(' + scale + ')' }}>
            <svg aria-hidden="true" width={graph.width} height={graph.height} className="ps-graph-edges">
              {graph.points.map(({ node, x, y, parent }) => {
                if (!parent) return null;
                const px = parent.x + cardWidth / 2, py = parent.y + cardHeight, sx = x + cardWidth / 2;
                const cy = (py + y) / 2;
                return <path key={node.key} data-selected={tree.selected(node)} d={`M${px},${py} C${px},${cy} ${sx},${cy} ${sx},${y}`} />;
              })}
            </svg>
            {graph.points.map(({ node, x, y }) => {
              const Icon = node.part ? icons[node.part.kind] : Layers3;
              const open = tree.isOpen(node);
              return <div key={node.key} className="ps-graph-card" data-selected={tree.selected(node)}
                style={{ left: x, top: y, width: cardWidth, height: cardHeight }}>
                <button type="button" className="ps-graph-part" data-part-id={node.part?.id} aria-pressed={tree.selected(node)}
                  title={node.name} onClick={event => tree.select(node, event.shiftKey)}>
                  <Icon size={16} strokeWidth={1.5} />
                  <span><b>{node.name}</b><small>{relationship(node)} · {node.part ? primitiveNames[node.part.kind] : node.groupIds!.length + ' 件'}</small></span>
                </button>
                {!!node.children.length && <button type="button" className="ps-graph-expand" aria-expanded={open}
                  aria-label={(open ? '收起' : '展开') + node.name} onClick={() => tree.expand(node)}>
                  {open ? <Minus size={10} /> : <Plus size={10} />}
                </button>}
              </div>;
            })}
          </div>
        </div>}
    </div>
    {!!tree.roots.length && <div className="ps-graph-tools">
      <button type="button" aria-label="缩小关系图" disabled={scale <= 0.35} onClick={() => setZoom(Math.max(0.35, scale / 1.2))}><Minus size={14} /></button>
      <output>{Math.round(scale * 100)}%</output>
      <button type="button" aria-label="放大关系图" disabled={scale >= 2} onClick={() => setZoom(Math.min(2, scale * 1.2))}><Plus size={14} /></button>
      <button type="button" aria-label="适配关系图" onClick={() => setZoom(fit)}><Focus size={14} /></button>
    </div>}
  </div>;
}
