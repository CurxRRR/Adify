'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Check,
  ChevronDown,
  Download,
  GitBranch,
  History,
  Layers,
  PanelRight,
  Plus,
  Redo2,
  Undo2,
  X,
} from 'lucide-react';
import {
  readFlowDraft,
  saveFlowDraft,
  type StudioDocument,
} from '@/lib/primitive-library';
import { commitSnapshot, type Model } from '@/lib/primitive-model';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import {
  connect,
  controls,
  edges,
  evaluateFlow,
  expandHistory,
  flowKinds,
  hasInput,
  newNode,
  ordered,
  patchNode,
  replayFlow,
  resultSnapshot,
  startFlow,
  withoutNode,
  type FlowNode,
  type FlowGraph,
  type Slot,
  type Port,
  type XY,
  type Kind,
} from '@/lib/model-flow';
import { FlowBoard, vacant, type BoardHandle } from './flow-board';
import { FlowInspector } from './flow-inspector';
import { StudioDivider } from './studio-divider';
import { PrimitiveAssetLibrary } from './primitive-asset-library';
import './model-flow.css';

type Props = {
  doc: StudioDocument;
  step?: string;
  onBack: () => void;
  save: (d: StudioDocument) => Promise<void>;
  open: (d: StudioDocument) => Promise<void>;
  onContext: (c: PrimitiveChatContext | null) => void;
};
const label = (s: string) => s || '未命名';
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
function download(doc: StudioDocument, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(doc)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.download =
    name.replace(/[<>:"/\\|?*]/g, '_').slice(0, 75) + '.adify.json';
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function layout(graph: FlowGraph) {
  const levels = new Map<string, number>(),
    counts = new Map<number, number>(),
    positions: FlowGraph['positions'] = {};
  for (const n of ordered(graph.nodes)) {
    const rank = Math.max(
      0,
      ...edges(n).map((e) => 1 + (levels.get(e.from) ?? 0)),
    );
    const row = counts.get(rank) ?? 0;
    levels.set(n.id, rank);
    counts.set(rank, row + 1);
    positions[n.id] = { x: rank * 276, y: row * 244 };
  }
  return { ...graph, positions };
}
function append(g: FlowGraph, node: FlowNode, pos: XY, makeOutput = true) {
  if (g.nodes.length >= 256) throw Error('当前链路最多可放置 256 个节点。');
  return {
    ...g,
    nodes: [...g.nodes, node],
    positions: { ...g.positions, [node.id]: pos },
    output: makeOutput ? node.id : g.output,
  };
}
export function ModelFlowEditor(props: Props) {
  const [loaded, setLoaded] = useState<{ graph: FlowGraph; error?: string }>();
  const initial = useRef(props);
  useEffect(() => {
    let active = true;
    const { doc, step } = initial.current;
    const current =
      doc.project.snapshots.find((s) => s.id === step) ??
      doc.project.snapshots.at(-1)!;
    void readFlowDraft(doc)
      .then((saved) => {
        if (active) setLoaded({ graph: saved ?? startFlow(current) });
      })
      .catch((e) => {
        if (active)
          setLoaded({
            graph: doc.flow ?? startFlow(current),
            error: '草稿未载入：' + reason(e),
          });
      });
    return () => {
      active = false;
    };
  }, []);
  if (!loaded) return <div className="mf-editor">正在读取建模链路…</div>;
  return <Editor {...props} initial={loaded.graph} warning={loaded.error} />;
}

function Editor({
  initial,
  warning,
  doc,
  step,
  onBack,
  save,
  open,
  onContext,
}: Props & { initial: FlowGraph; warning?: string }) {
  const { project } = doc;
  const [graph, setGraph] = useState(initial);
  const [id, setSelected] = useState(
    () =>
      initial.nodes.find((n) => n.kind === 'number' && !edges(n).length)?.id ??
      initial.nodes.find((n) => n.kind === 'control')?.id ??
      initial.output,
  );
  const [cursor, selectStep] = useState(step);
  const current =
    project.snapshots.find((s) => s.id === cursor) ?? project.snapshots.at(-1)!;
  const node =
    graph.nodes.find((n) => n.id === id) ??
    graph.nodes.find((n) => n.id === graph.output)!;
  const [ids, setIds] = useState<string[]>([]);
  const [proposed, showProposal] = useState<Model | null>(null);
  const [popup, setPopup] = useState<'add' | 'snapshots' | 'export' | null>(
    null,
  );
  const [library, showLibrary] = useState<'add' | 'replace'>();
  const [hidden, hide] = useState(false);
  const [error, setError] = useState(warning ?? '');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [past, setPast] = useState<FlowGraph[]>([]),
    [future, setFuture] = useState<FlowGraph[]>([]);
  const board = useRef<BoardHandle>(null);
  const results = useMemo(
    () => evaluateFlow(graph, project, current),
    [graph, project, current],
  );
  const active = results.get(node.id)?.model;
  const output = results.get(graph.output);
  const problem = output?.error
    ? Array.from(results).find(
        ([, ev]) => ev.error && !ev.error.startsWith('上游未就绪'),
      )
    : undefined;
  const outNode = graph.nodes.find((n) => n.id === graph.output)!;
  const last = useRef(graph);
  const dirty = useRef(false);
  const [saved, setSaved] = useState(true);
  const persist = useCallback(
    (draft: FlowGraph) => {
      void saveFlowDraft(project.id, draft)
        .then(() => {
          if (last.current === draft) {
            dirty.current = false;
            setSaved(true);
          }
        })
        .catch((e) => setError('草稿未保存：' + reason(e)));
    },
    [project.id, setError],
  );
  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => persist(graph), 270);
    const flush = () => persist(graph);
    window.addEventListener('pagehide', flush);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
    };
  }, [graph, persist]);
  useEffect(
    () => () => {
      if (dirty.current) persist(last.current);
    },
    [persist],
  );
  const pick = (target: string) => {
    setSelected(target);
    setIds([]);
    setPopup(null);
    setError('');
  };
  function commitGraph(
    next: FlowGraph,
    focus?: string,
    arrange = false,
    history = true,
  ) {
    if (lock.current) return;
    if (history) {
      setPast([...past.slice(-31), graph]);
      setFuture([]);
    }
    if (focus) pick(focus);
    else setError('');
    last.current = next;
    dirty.current = true;
    setSaved(false);
    setGraph(next);
    setPopup(null);
    setNotice('');
    if (arrange) requestAnimationFrame(() => board.current?.fit());
  }
  const attempt = (f: () => void) => {
    try {
      f();
    } catch (e) {
      setError(reason(e));
    }
  };
  const patch = (values: Partial<FlowNode>) =>
    attempt(() => commitGraph(patchNode(graph, node.id, values)));
  function wire(to: string, port: Port, from: string) {
    attempt(() => {
      let next = connect(graph, to, port, from || undefined);
      const dest = next.nodes.find((n) => n.id === to)!;
      if (dest.kind === 'control' && port === 'a' && from) {
        const replacement = newNode(
          'control',
          next.nodes.find((n) => n.id === from),
          results.get(from)?.model,
          dest.id,
        );
        const model = results.get(from)?.model;
        const same = model && controls(model).find((d) => d.id === dest.driver);
        next = patchNode(
          next,
          to,
          same
            ? { scope: undefined, target: same.targets[0] }
            : { ...replacement, scope: undefined },
        );
      }
      commitGraph(next, to);
    });
  }
  function add(kind: Kind, extra?: Partial<FlowNode>) {
    attempt(() => {
      // Loading a second asset and pressing Fusion should consume the live
      // result, not silently bypass the existing modifier chain.
      const pairWithResult =
        kind === 'merge' &&
        (node.kind === 'source' || node.kind === 'solid') &&
        node.id !== outNode.id &&
        node.id !== outNode.a &&
        !!output?.model;
      const parent = node.kind === 'number' || pairWithResult ? outNode : node;
      const seed = results.get(parent.id)?.model;
      const src = { ...newNode(kind, parent, seed), ...extra };
      if (kind === 'merge')
        src.b = pairWithResult
          ? node.id
          : [...graph.nodes]
              .reverse()
              .find(
                (n) =>
                  n.id !== parent.id &&
                  n.kind === 'source' &&
                  !!results.get(n.id)?.model?.parts.length,
              )?.id;
      const title = src.name;
      let serial = 2;
      while (graph.nodes.some((n) => n.name === src.name))
        src.name = title + ' ' + serial++;
      const modifier = hasInput(kind);
      const beforeOutput =
        modifier && outNode.kind === 'output' && outNode.a === parent.id;
      let next = append(
        graph,
        src,
        beforeOutput
          ? graph.positions[outNode.id]
          : vacant(graph, parent.id, !modifier),
        modifier && !beforeOutput,
      );
      if (beforeOutput) {
        next = patchNode(next, outNode.id, { a: src.id });
        next.positions[outNode.id] = vacant(next, src.id);
      }
      commitGraph(next, src.id, true);
      hide(false);
    });
  }
  function promote(port: Slot, value: number, title: string) {
    attempt(() => {
      const source = node.a ? results.get(node.a)?.model : undefined;
      const driver =
        node.kind === 'control' && source
          ? controls(source, node.scope, project.build?.control).find(
              (d) => d.id === node.driver,
            )
          : undefined;
      const parameter = {
        ...newNode('number'),
        name: node.name + ' · ' + title,
        fields: { value },
        range: driver
          ? { min: driver.min, max: driver.max, integer: !!driver.repeat }
          : undefined,
      };
      const next = append(
        graph,
        parameter,
        vacant(graph, node.a ?? node.id, true),
        false,
      );
      commitGraph(
        connect(next, node.id, port, parameter.id),
        parameter.id,
        true,
      );
    });
  }
  function undo(redo = false) {
    const from = redo ? future : past;
    const next = from.at(-1);
    if (next) {
      if (redo) {
        setFuture(future.slice(0, -1));
        setPast([...past, graph]);
      } else {
        setPast(past.slice(0, -1));
        setFuture([...future, graph]);
      }
      commitGraph(
        next,
        next.nodes.some((n) => n.id === node.id) ? node.id : next.output,
        false,
        false,
      );
    }
  }
  const write = useCallback(
    async (next: StudioDocument & { flow: FlowGraph }) => {
      if (lock.current) return false;
      lock.current = true;
      setBusy(true);
      setError('');
      try {
        await save(next);
        const head = next.project.snapshots.at(-1)!;
        last.current = next.flow;
        dirty.current = true;
        persist(next.flow);
        setGraph(next.flow);
        setSelected(next.flow.output);
        setIds([]);
        selectStep(head.id);
        setPast([]);
        setFuture([]);
        setNotice(
          '已存快照 V' +
            String(next.project.snapshots.length - 1).padStart(2, '0'),
        );
        return true;
      } catch (e) {
        setError(reason(e));
        return false;
      } finally {
        setBusy(false);
        lock.current = false;
      }
    },
    [save, persist, setBusy, setError, setIds, setPast, setFuture, setNotice],
  );
  const apply = useCallback(
    async (model: Model, title: string, detail: string) => {
      const next = commitSnapshot(project, current.id, model, title, detail);
      const snap = next.snapshots.at(-1)!;
      const card = { ...newNode('source'), name: title, snapshot: snap.id };
      const flow = append(graph, card, vacant(graph, node.id));
      const ok = await write({ ...doc, project: next, flow });
      if (ok) requestAnimationFrame(() => board.current?.fit());
      return ok;
    },
    [project, current, graph, doc, node.id, write],
  );
  // Keep the original conversation attached to the selected node, not the
  // hidden canvas model. Numeric nodes expose the designated geometry result.
  const chatModel = active ?? output?.model;
  const chatIds = useMemo(
    () => ids.filter((id) => chatModel?.parts.some((p) => p.id === id)),
    [ids, chatModel],
  );
  const ctx = useRef(onContext);
  useEffect(() => {
    ctx.current = onContext;
  }, [onContext]);
  const submit = useRef(apply);
  useEffect(() => {
    submit.current = apply;
  }, [apply]);
  const submitChat = useCallback<typeof apply>(
    (...args) => submit.current(...args),
    [],
  );
  useEffect(() => {
    ctx.current(
      chatModel
        ? {
            model: chatModel,
            ids: chatIds,
            projectId: project.id,
            snapshotId: current.id,
            build: project.build,
            showProposal,
            apply: submitChat,
          }
        : null,
    );
  }, [chatModel, chatIds, project.id, current.id, project.build, submitChat]);
  useEffect(() => () => ctx.current(null), []);
  function snapshot() {
    attempt(() => {
      const next = resultSnapshot(graph, project, current);
      void write({ ...doc, ...next });
    });
  }
  const downloadGraph = () =>
    download({ ...doc, flow: graph }, current.model.name + '-建模链路');
  const playCopy = async () => {
    if (lock.current) return;
    setBusy(true);
    lock.current = true;
    try {
      await open(replayFlow(graph, project, current));
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopup(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  const submitBack = () => {
    if (dirty.current) persist(graph);
    onBack();
  };
  return (
    <section className="mf-editor" aria-label="参数化建模链路">
      <header className="mf-bar">
        <button
          type="button"
          disabled={busy}
          onClick={submitBack}
          aria-label="返回卡片画布"
        >
          <ArrowLeft />
          卡片
        </button>
        <b>建模链路</b>
        <button
          type="button"
          className="mf-main"
          onClick={() => setPopup(popup === 'add' ? null : 'add')}
        >
          <Plus />
          添加节点
          <ChevronDown />
        </button>
        <button
          type="button"
          onClick={() => setPopup(popup === 'snapshots' ? null : 'snapshots')}
        >
          <History />
          快照
          <ChevronDown />
        </button>
        <button type="button" onClick={() => showLibrary('add')}>
          <Box />
          载入模型
        </button>
        <button type="button" onClick={() => add('merge')}>
          <GitBranch />
          融合
        </button>
        <span className="mf-space" />
        <button
          type="button"
          onClick={() => undo()}
          disabled={!past.length || busy}
          aria-label="撤销链路修改"
          title="撤销"
        >
          <Undo2 />
        </button>
        <button
          type="button"
          onClick={() => undo(true)}
          disabled={!future.length || busy}
          aria-label="重做链路修改"
          title="重做"
        >
          <Redo2 />
        </button>
        <button
          type="button"
          onClick={() => commitGraph(layout(graph), node.id, true)}
          title="自动排列"
          aria-label="自动排列"
        >
          <Layers />
        </button>
        <button
          type="button"
          onClick={() => setPopup(popup === 'export' ? null : 'export')}
          aria-label="导出链路"
          title="导出链路"
        >
          <Download />
        </button>
        <button
          type="button"
          aria-label="切换节点属性"
          title="切换节点属性"
          onClick={() => hide(!hidden)}
          aria-pressed={!hidden}
        >
          <PanelRight />
        </button>
      </header>
      {popup && (
        <>
          <button
            className="mf-backdrop"
            type="button"
            aria-label="关闭链路菜单"
            onClick={() => setPopup(null)}
          />
          <div className={'mf-menu mf-menu-' + popup}>
            {popup === 'add' && (
              <>
                <small>来源与参数</small>
                <button
                  type="button"
                  onClick={() => add('source', { name: '当前快照' })}
                >
                  当前快照
                </button>
                <button type="button" onClick={() => add('solid')}>
                  基础素体
                </button>
                <button type="button" onClick={() => add('number')}>
                  数值参数
                </button>
                <small>接到选中模型之后</small>
                {(
                  [
                    'control',
                    'extract',
                    'stretch',
                    'move',
                    'rotate',
                    'array',
                    'merge',
                    'output',
                  ] as Kind[]
                ).map((k) => (
                  <button key={k} type="button" onClick={() => add(k)}>
                    {flowKinds[k]}
                  </button>
                ))}
              </>
            )}
            {popup === 'snapshots' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    attempt(() =>
                      commitGraph(expandHistory(graph, project), node.id, true),
                    )
                  }
                >
                  展开全部模型快照
                </button>
                <small>选择快照作为独立模型卡</small>
                {project.snapshots.map(
                  (s, i) =>
                    s.model.parts.length > 0 && (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() =>
                          add('source', {
                            name:
                              'V' +
                              String(i).padStart(2, '0') +
                              ' · ' +
                              s.title,
                            snapshot: s.id,
                          })
                        }
                      >
                        V{String(i).padStart(2, '0')} · {s.title}
                      </button>
                    ),
                )}
              </>
            )}
            {popup === 'export' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPopup(null);
                    downloadGraph();
                  }}
                >
                  导出完整链路工程
                </button>
                <button
                  type="button"
                  disabled={!output?.model}
                  onClick={() => {
                    setPopup(null);
                    attempt(() =>
                      download(
                        replayFlow(graph, project, current),
                        outNode.name + '-步骤回放',
                      ),
                    );
                  }}
                >
                  导出可回放分支
                </button>
                <button
                  type="button"
                  disabled={!output?.model || busy}
                  onClick={() => {
                    setPopup(null);
                    void playCopy();
                  }}
                >
                  另存并打开回放工程
                </button>
              </>
            )}
          </div>
        </>
      )}
      <div className="mf-body-grid" data-panel={!hidden}>
        <FlowBoard
          ref={board}
          graph={graph}
          project={project}
          results={results}
          selected={node.id}
          pick={pick}
          message={setError}
          wire={wire}
          move={(id, at) =>
            commitGraph({
              ...graph,
              positions: { ...graph.positions, [id]: at },
            })
          }
        />
        {!hidden && (
          <FlowInspector
            graph={graph}
            project={project}
            node={node}
            results={results}
            ids={ids}
            select={setIds}
            proposed={proposed}
            patch={patch}
            connect={(p, from) => wire(node.id, p, from)}
            promote={promote}
            library={() => showLibrary('replace')}
            mark={() => commitGraph({ ...graph, output: node.id })}
            duplicate={() =>
              attempt(() => {
                const copy = {
                  ...node,
                  id: crypto.randomUUID(),
                  name: node.name + ' · 副本',
                };
                commitGraph(
                  append(graph, copy, vacant(graph, node.id, true), false),
                  copy.id,
                  true,
                );
              })
            }
            remove={() =>
              attempt(() => {
                const next = withoutNode(graph, node.id, results);
                commitGraph(next, next.output);
              })
            }
          />
        )}
        {!hidden && <StudioDivider pane="inspector" />}
      </div>
      <footer className="mf-status">
        <button
          type="button"
          className="mf-dest"
          title="定位输出"
          onClick={() => {
            pick(graph.output);
            board.current?.focus(graph.output);
          }}
        >
          <Check />
          {label(outNode.name)} ·{' '}
          {output?.model ? output.model.parts.length + ' 件' : '待连接'}
        </button>
        <span>
          {graph.nodes.length} 节点 · {saved ? '草稿就绪' : '保存中'}
        </span>
        <span className="mf-space" />
        {problem && (
          <button
            type="button"
            className="mf-problem"
            title={problem[1].error}
            onClick={() => {
              pick(problem[0]);
              hide(false);
              board.current?.focus(problem[0]);
            }}
          >
            定位错误
          </button>
        )}
        {notice && <output>{notice}</output>}
        <button
          type="button"
          className="mf-main"
          disabled={busy || !output?.model?.parts.length || !!proposed}
          onClick={snapshot}
        >
          存结果快照
        </button>
      </footer>
      {error && (
        <div className="mf-error" role="alert">
          {error}
          <button
            type="button"
            aria-label="关闭链路提示"
            onClick={() => setError('')}
          >
            <X />
          </button>
        </div>
      )}
      {library && (
        <PrimitiveAssetLibrary
          onClose={() => showLibrary(undefined)}
          onOpen={async (d) => {
            const asset = d.project.snapshots.at(-1)!.model;
            if (!asset.parts.length) throw Error('该工程尚无素体。');
            if (library === 'replace')
              patch({ snapshot: undefined, asset, name: asset.name });
            else add('source', { asset, name: asset.name });
          }}
        />
      )}
    </section>
  );
}
