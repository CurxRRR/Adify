'use client';
import { OrthographicCamera } from 'three';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useImperativeHandle,
  memo,
  type Ref,
  type PointerEvent as Pointer,
} from 'react';
import { Check, Focus, Plus, Minus, Move, AlertTriangle } from 'lucide-react';
import {
  edges,
  flowKinds,
  inputs,
  hasInput,
  isModelPort,
  type FlowGraph,
  type FlowNode,
  type Evaluation,
  type Port,
  type XY,
} from '@/lib/model-flow';
import { resolveParts, type Model, type Project } from '@/lib/primitive-model';
import { assemblyBounds } from './primitive-projection';
import { Projections } from './primitive-views';
import { num } from '@/lib/design-study';

const cardWidth = 208,
  stepX = 276,
  stepY = 240;
const clamp = (z: number) => Math.min(1.65, Math.max(0.18, z));
// Adjacent cards use a short Bézier. Long and backward runs use the
// nearest free horizontal lane instead of disappearing behind other cards.
function curve(a: XY, b: XY, positions?: Record<string, XY>, data = false) {
  const gap = b.x - a.x;
  if (positions && (gap < 16 || gap > cardWidth + 54)) {
    const left = Math.min(a.x + 26, b.x - 26),
      right = Math.max(a.x + 26, b.x - 26);
    const blocks = Object.values(positions).filter(
      (p) => p.x < right + 5 && p.x + cardWidth > left - 5,
    );
    const preferred =
      Math.abs(a.y - b.y) < 80 ? Math.min(a.y, b.y) - 86 : (a.y + b.y) / 2;
    const routes = [preferred, ...blocks.flatMap((p) => [p.y - 22, p.y + 224])];
    const free = routes
      .map((y) => y + (data ? 7 : 0))
      .filter((y) => !blocks.some((p) => y >= p.y - 9 && y <= p.y + 216));
    const lane =
      free.sort(
        (x, y) => Math.abs(x - preferred) - Math.abs(y - preferred),
      )[0] ?? Math.min(...routes) - 18;
    const start = a.x + 23,
      end = b.x - 23;
    const sign = Math.sign(end - start) || 1;
    return `M${a.x} ${a.y} C${start + 5} ${a.y} ${start + 5} ${lane} ${start + sign * 13} ${lane} L${end - sign * 13} ${lane} C${end - 5} ${lane} ${end - 5} ${b.y} ${b.x} ${b.y}`;
  }
  const d = Math.max(35, Math.abs(gap) * 0.46);
  return `M${a.x} ${a.y} C${a.x + d} ${a.y} ${b.x - d} ${b.y} ${b.x} ${b.y}`;
}
const top = (n: FlowNode, port: Port) =>
  port === 'a'
    ? 57
    : port === 'b'
      ? 87
      : 122 + inputs(n).findIndex((f) => f.key === port) * 21;
const endpoint = (at: XY, y: number, out = false) => ({
  x: at.x + (out ? cardWidth : 0),
  y: at.y + y,
});
export function vacant(g: FlowGraph, origin?: string, below = false): XY {
  const anchor = g.positions[origin ?? g.output] ?? { x: 0, y: 0 };
  const p = {
    x: anchor.x + (below ? 0 : stepX),
    y: anchor.y + (below ? stepY : 0),
  };
  while (
    Object.values(g.positions).some(
      (at) =>
        Math.abs(at.x - p.x) < cardWidth + 15 && Math.abs(at.y - p.y) < 226,
    )
  )
    p.y += stepY;
  return p;
}
const ModelImage = memo(function ModelImage({
  model,
  renderer,
}: {
  model: Model;
  renderer: Projections;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let raf = 0;
    const draw = () => {
      const parts = resolveParts(model.parts);
      renderer.draw(
        el,
        rendererCamera(),
        { items: parts, bounds: assemblyBounds(parts) },
        model.design?.viewDirection ? 'front' : 'perspective',
      );
    };
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry.isIntersecting) {
        raf = requestAnimationFrame(draw);
        watch.disconnect();
      }
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [model, renderer]);
  return <canvas ref={canvas} className="mf-mini" />;
});

const rendererCamera = () => new OrthographicCamera();
type Link = { id: string; data: boolean };
export type BoardHandle = { fit: () => void; focus: (id: string) => void };
type Props = {
  ref: Ref<BoardHandle>;
  graph: FlowGraph;
  project: Project;
  results: Map<string, Evaluation>;
  selected: string;
  pick: (id: string) => void;
  move: (id: string, at: XY) => void;
  wire: (to: string, port: Port, from: string) => void;
  message: (s: string) => void;
};
export function FlowBoard({
  ref,
  graph,
  project,
  results,
  selected,
  pick,
  move,
  wire,
  message,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const renderer = useMemo(() => new Projections(), []);
  useEffect(() => () => renderer.dispose(), [renderer]);
  const [view, setView] = useState({ x: 20, y: 22, z: 1 });
  const [pending, link] = useState<Link | null>(null);
  const [ghost, setGhost] = useState<{ id: string; at: XY }>();
  const [cursor, setCursor] = useState<XY>();
  const drag = useRef<{
    pointer: number;
    start: XY;
    from: XY;
    id?: string;
    link?: Link;
    didMove?: boolean;
  } | null>(null);
  const positions = ghost
    ? { ...graph.positions, [ghost.id]: ghost.at }
    : graph.positions;
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  function fit() {
    const host = root.current;
    if (!host || !host.clientWidth) return;
    const all = Object.values(graph.positions);
    const left = Math.min(...all.map((p) => p.x)),
      right = Math.max(...all.map((p) => p.x)) + cardWidth;
    const low = Math.min(...all.map((p) => p.y)),
      high = Math.max(...all.map((p) => p.y)) + 212;
    const z = clamp(
      Math.min(
        1.13,
        (host.clientWidth - 56) / (right - left),
        (host.clientHeight - 100) / (high - low),
      ),
    );
    setView({
      x: (host.clientWidth - (right - left) * z) / 2 - left * z,
      y: (host.clientHeight - 42 - (high - low) * z) / 2 - low * z,
      z,
    });
  }
  function focus(id: string) {
    const host = root.current,
      p = graph.positions[id];
    if (!host || !p) return;
    setView((v) => {
      const z = Math.max(0.85, v.z);
      return {
        x: host.clientWidth / 2 - (p.x + cardWidth / 2) * z,
        y: (host.clientHeight - 42) / 2 - (p.y + 105) * z,
        z,
      };
    });
  }
  useImperativeHandle(ref, () => ({ fit, focus }));
  const fitted = useRef('');
  useEffect(() => {
    const host = root.current;
    if (!host) return;
    const resize = () => {
      const size = host.clientWidth + ':' + host.clientHeight;
      if (fitted.current !== size) {
        fitted.current = size;
        fit();
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => observer.disconnect();
  });
  function zoom(ratio: number, x?: number, y?: number) {
    const cx = x ?? (root.current?.clientWidth ?? 0) / 2,
      cy = y ?? (root.current?.clientHeight ?? 0) / 2;
    setView((v) => {
      const z = clamp(v.z * ratio);
      return {
        z,
        x: cx - ((cx - v.x) * z) / v.z,
        y: cy - ((cy - v.y) * z) / v.z,
      };
    });
  }
  function pointer(e: Pointer) {
    const rect = root.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function start(e: Pointer, id?: string, out?: Link) {
    if (e.button !== 0 && e.button !== 1) return;
    if (!id && (e.target as HTMLElement).closest('button,article,select,input'))
      return;
    e.preventDefault();
    e.stopPropagation();
    root.current?.focus({ preventScroll: true });
    root.current?.setPointerCapture(e.pointerId);
    if (out) link(out);
    else link(null);
    if (id) pick(id);
    drag.current = {
      pointer: e.pointerId,
      start: pointer(e),
      id,
      from: id ? positions[id] : view,
      link: out,
    };
  }
  function motion(e: Pointer) {
    const active = drag.current;
    const p = pointer(e);
    if (pending)
      setCursor({ x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z });
    if (!active || active.pointer !== e.pointerId) return;
    const dx = p.x - active.start.x,
      dy = p.y - active.start.y;
    if (Math.abs(dx) + Math.abs(dy) < 3 && !active.didMove) return;
    active.didMove = true;
    if (active.link) return;
    if (active.id)
      setGhost({
        id: active.id,
        at: { x: active.from.x + dx / view.z, y: active.from.y + dy / view.z },
      });
    else setView({ ...view, x: active.from.x + dx, y: active.from.y + dy });
  }
  function cancel() {
    drag.current = null;
    setGhost(undefined);
    link(null);
    setCursor(undefined);
  }
  function connectInput(id: string, port: Port, source = pending) {
    if (!source) {
      pick(id);
      message(
        '先点上游节点右侧的输出圆点，再点这里。也可在属性面板中选择来源。',
      );
      return;
    }
    if (source.data === isModelPort(port))
      message('请选择同色端口：绿色连接模型，蓝色传递数值。');
    else wire(id, port, source.id);
    cancel();
  }
  function end(e: Pointer) {
    const active = drag.current;
    if (!active || active.pointer !== e.pointerId) return;
    drag.current = null;
    if (active.link && active.didMove) {
      const target = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-input-port]');
      if (target?.dataset.inputPort && target.dataset.nodeId)
        connectInput(
          target.dataset.nodeId,
          target.dataset.inputPort as Port,
          active.link,
        );
      else cancel();
    } else if (ghost && active.id) {
      move(active.id, ghost.at);
      setGhost(undefined);
    }
  }
  const wires = graph.nodes.flatMap((n) =>
    edges(n).map((e) => {
      const data = !isModelPort(e.port);
      const a = endpoint(positions[e.from], data ? 91 : 57, true),
        b = endpoint(positions[n.id], top(n, e.port));
      return (
        <path
          key={n.id + ':' + e.port}
          d={curve(a, b, positions, data)}
          className={data ? 'is-data' : ''}
          data-selected={selected === e.from || selected === n.id}
        />
      );
    }),
  );
  const bySnapshot = new Map(
    graph.nodes.filter((n) => n.snapshot).map((n) => [n.snapshot, n.id]),
  );
  const history = project.snapshots.map((s) => {
    const to = bySnapshot.get(s.id),
      from = s.parentId && bySnapshot.get(s.parentId);
    return to && from ? (
      <path
        key={s.id}
        className="is-history"
        d={curve(
          endpoint(positions[from], 57, true),
          endpoint(positions[to], 57),
          positions,
        )}
      />
    ) : null;
  });
  return (
    // The focusable application surface owns pan, zoom, Escape and Fit.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex
    <div
      className="mf-board"
      role="application"
      tabIndex={-1}
      ref={root}
      aria-label="节点工作区"
      style={{
        backgroundSize: 24 * view.z + 'px ' + 24 * view.z + 'px',
        backgroundPosition: view.x + 'px ' + view.y + 'px',
      }}
      onPointerDown={(e) => start(e)}
      onPointerMove={motion}
      onPointerUp={end}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancel();
        if (e.key === 'f' || e.key === 'F') fit();
      }}
      onWheel={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        zoom(
          Math.exp(-e.deltaY * 0.0014),
          e.clientX - r.left,
          e.clientY - r.top,
        );
      }}
    >
      <div
        className="mf-plane"
        style={{
          transform:
            'translate(' +
            view.x +
            'px,' +
            view.y +
            'px) scale(' +
            view.z +
            ')',
        }}
      >
        <svg width="1" height="1" className="mf-wires" aria-hidden="true">
          {history}
          {wires}
          {pending && cursor && nodes.has(pending.id) && (
            <path
              d={curve(
                endpoint(positions[pending.id], pending.data ? 91 : 57, true),
                cursor,
              )}
              className={pending.data ? 'is-data' : ''}
            />
          )}
        </svg>
        {graph.nodes.map((n, i) => (
          <FlowCard
            key={n.id}
            n={n}
            i={i}
            results={results}
            selected={selected}
            graph={graph}
            positions={positions}
            renderer={renderer}
            pending={pending}
            pick={pick}
            move={move}
            link={link}
            start={start}
            focus={focus}
            connectInput={connectInput}
          />
        ))}
      </div>
      {pending && (
        <button className="mf-link-tip" onClick={cancel} type="button">
          请选择{pending.data ? '蓝色参数' : '绿色模型'}输入 · 取消
        </button>
      )}
      <div className="mf-zoom">
        <button type="button" aria-label="缩小链路" onClick={() => zoom(0.82)}>
          <Minus />
        </button>
        <button type="button" onClick={() => zoom(1 / view.z)}>
          {Math.round(view.z * 100)}%
        </button>
        <button type="button" aria-label="放大链路" onClick={() => zoom(1.22)}>
          <Plus />
        </button>
        <button
          type="button"
          title="适应链路 · F"
          aria-label="适应链路"
          onClick={fit}
        >
          <Focus />
        </button>
      </div>
    </div>
  );
}

function FlowCard({
  n,
  i,
  results,
  selected,
  graph,
  positions,
  renderer,
  pending,
  pick,
  move,
  link,
  start,
  focus,
  connectInput,
}: Pick<Props, 'results' | 'selected' | 'graph' | 'pick' | 'move'> & {
  n: FlowNode;
  i: number;
  positions: Record<string, XY>;
  renderer: Projections;
  pending: Link | null;
  link: (state: Link | null) => void;
  start: (e: Pointer, id?: string, out?: Link) => void;
  focus: (id: string) => void;
  connectInput: (id: string, port: Port) => void;
}) {
  const ev = results.get(n.id)!;
  const input = (port: Port, label: string) => (
    <button
      type="button"
      key={port}
      className={'mf-in ' + (!isModelPort(port) ? 'is-data' : '')}
      data-node-id={n.id}
      data-input-port={port}
      style={{ top: top(n, port) }}
      aria-label={n.name + ' 输入 ' + label}
      title={label + ' · 接收' + (isModelPort(port) ? '模型' : '数值')}
      onClick={() => connectInput(n.id, port)}
    >
      <i />
      {isModelPort(port) && label}
    </button>
  );
  const output = (data: boolean) => (
    <button
      type="button"
      className={'mf-out ' + (data ? 'is-data' : '')}
      style={{ top: data ? 91 : 57 }}
      aria-label={n.name + (data ? ' 数值输出' : ' 模型输出')}
      title={data ? '数值输出 · 可选外廓或参数' : '模型输出'}
      aria-pressed={pending?.id === n.id && pending.data === data}
      onPointerDown={(e) => start(e, n.id, { id: n.id, data })}
      onClick={(e) => {
        if (e.detail === 0) link({ id: n.id, data });
      }}
    >
      {data ? 'ƒ' : '◈'}
      <i />
    </button>
  );
  return (
    <article
      className="mf-node"
      data-flow-kind={n.kind}
      data-node={n.id}
      data-selected={selected === n.id}
      data-invalid={!!ev.error}
      data-output={graph.output === n.id}
      style={{
        left: positions[n.id].x,
        top: positions[n.id].y,
        width: cardWidth,
      }}
    >
      <button
        type="button"
        className="mf-node-head"
        title={n.name + ' · 拖动移动'}
        onClick={() => pick(n.id)}
        onPointerDown={(e) => start(e, n.id)}
        onKeyDown={(e) => {
          const dir: Record<string, XY> = {
            ArrowLeft: { x: -10, y: 0 },
            ArrowRight: { x: 10, y: 0 },
            ArrowUp: { x: 0, y: -10 },
            ArrowDown: { x: 0, y: 10 },
          };
          if (dir[e.key]) {
            e.preventDefault();
            move(n.id, {
              x: positions[n.id].x + dir[e.key].x,
              y: positions[n.id].y + dir[e.key].y,
            });
          }
        }}
      >
        <small>{String(i + 1).padStart(2, '0')}</small>
        <b>{n.name}</b>
        {graph.output === n.id ? <Check /> : <Move />}
      </button>
      <button
        type="button"
        className="mf-body"
        onClick={() => pick(n.id)}
        onDoubleClick={() => focus(n.id)}
        aria-label={'查看 ' + n.name}
      >
        {ev.error ? (
          <span className="mf-invalid">
            <AlertTriangle />
            等待输入
          </span>
        ) : ev.model ? (
          <ModelImage renderer={renderer} model={ev.model} />
        ) : (
          <b>{num(ev.values.value ?? 0)}</b>
        )}
        {inputs(n).map((f) => (
          <span className="mf-field" key={f.key}>
            {f.label}
            <em>
              {typeof n.fields?.[f.key] === 'object' ? 'ƒ ' : ''}
              {ev.values[f.key] === undefined ? '—' : num(ev.values[f.key]!)}
            </em>
          </span>
        ))}
        <span className="mf-foot">
          {flowKinds[n.kind]}
          <small>
            {ev.error
              ? '待修复'
              : ev.model
                ? ev.model.parts.length + ' 件'
                : '数值'}
          </small>
        </span>
      </button>
      {hasInput(n.kind) && input('a', 'A')}
      {n.kind === 'merge' && input('b', 'B')}
      {inputs(n).map((f) => input(f.key, f.label))}
      {n.kind !== 'number' && output(false)}
      {output(true)}
    </article>
  );
}
