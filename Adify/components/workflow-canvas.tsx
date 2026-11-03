'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent, type KeyboardEvent } from 'react';
import { Cuboid, GripHorizontal, Maximize2, Minus, Plus, Scan, Workflow, ImagePlus, FileText, Sparkles, MoveDiagonal2, LayoutTemplate } from 'lucide-react';
import { DEFAULT_CANVAS, DEFAULT_MODEL_SIZE, DEFAULT_SPATIAL_SIZE, modelCardSize, spatialCardSize, readCanvasLayout, zoomAt, type CanvasLayout, type CanvasPoint, type CanvasAnchor } from '@/lib/workflow-canvas';
import { useCanvasContent } from './use-canvas-content';
import { CanvasContentCard, type CanvasContentEditor } from './canvas-content-card';
import { CanvasCard } from './canvas-card';
import { CanvasConnections, type CanvasConnection } from './canvas-connections';
import { VideoReferencePicker } from './video-reference-picker';
import { imageReference, type ModelingReference } from '@/lib/reference-media';
import { canvasImageSize, type CanvasContent } from '@/lib/canvas-content';

type Props = {
  spatialDiagram: ReactNode;
  sessionId: string;
  language: 'zh' | 'en';
  messages: { role: 'user' | 'assistant'; text: string }[];
  modelName?: string;
  target: string;
  status: 'idle' | 'running' | 'success' | 'error';
  trace: string;
  children: ReactNode;
  onExpand: () => void;
  designMode?: string;
  designPreset?: DesignPresetOverrides;
  readOnly?: boolean;
};

export function WorkflowCanvas({ spatialDiagram, sessionId, language, messages, modelName, target, status, trace, children, onExpand, designMode, designPreset, readOnly }: Props) {
  const zh = language === 'zh';
  const hasSpatial = Boolean(spatialDiagram);
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const [videoFiles, setVideoFiles] = useState<File[]>([]);
  const [importing, setImporting] = useState(false);
  const content = useCanvasContent(sessionId, designMode, designPreset);
  const storageKey = `adify.canvas.v1.${sessionId}`;
  const [layout, setLayout] = useState<CanvasLayout>(() => {
    try { return readCanvasLayout(typeof window === 'undefined' ? null : window.localStorage.getItem(storageKey)); }
    catch { return DEFAULT_CANVAS; }
  });
  const [storageError, setStorageError] = useState(false);
  const [editingCard, setEditingCard] = useState<string | null>(null);
  const activeContentEditor = useRef<CanvasContentEditor>(null);
  const suppressEditClick = useRef(false);
  const latestLayout = useRef(layout);
  useEffect(() => { latestLayout.current = layout; }, [layout]);
  useEffect(() => () => {
    try { localStorage.setItem(storageKey, JSON.stringify(latestLayout.current)); } catch { /* The mounted view reports storage failures. */ }
  }, [storageKey]);
  const drag = useRef<{ pointer: number; id?: string; start: CanvasPoint; origin: CanvasPoint; zoom: number; moved: boolean } | null>(null);
  const resizeDrag = useRef<{ id: 'model' | 'spatial'; pointer: number; x: number; y: number; width: number; height: number; zoom: number } | null>(null);
  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      const current = drag.current;
      if (current?.pointer === event.pointerId) {
        const dx = event.clientX - current.start.x, dy = event.clientY - current.start.y;
        if (!current.moved && Math.hypot(dx, dy) >= 5) current.moved = true;
        if (current.moved) setLayout(previous => current.id ? { ...previous, positions: { ...previous.positions, [current.id]: { x: current.origin.x + dx / current.zoom, y: current.origin.y + dy / current.zoom } } } : { ...previous, viewport: { ...previous.viewport, x: current.origin.x + dx, y: current.origin.y + dy } });
      }
      const start = resizeDrag.current;
      if (!start || start.pointer !== event.pointerId) return;
      setLayout(current => ({ ...current, [start.id === 'model' ? 'modelSize' : 'spatialSize']: (start.id === 'model' ? modelCardSize : spatialCardSize)(start.width + (event.clientX - start.x) / start.zoom, start.height + (event.clientY - start.y) / start.zoom) }));
    };
    const end = (event: globalThis.PointerEvent) => {
      if (drag.current?.pointer === event.pointerId) { suppressEditClick.current = drag.current.moved; drag.current = null; }
      if (resizeDrag.current?.pointer === event.pointerId) resizeDrag.current = null;
    };
    const cancel = () => { if (drag.current) suppressEditClick.current = true; drag.current = null; resizeDrag.current = null; };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !host.current?.contains(event.target as Node)) return;
      event.preventDefault();
      activeContentEditor.current?.finishEditing();
      if (document.activeElement instanceof HTMLElement && world.current?.contains(document.activeElement)) document.activeElement.blur();
      setEditingCard(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', cancel); window.removeEventListener('blur', cancel); window.removeEventListener('keydown', escape); };
  }, []);
  const commands = messages.flatMap((message, index) => message.role === 'user' ? [{ id: `command-${index}`, text: message.text, response: messages[index + 1]?.role === 'assistant' ? messages[index + 1].text : '' }] : []);
  const nodes = commands.length ? commands : [{ id: 'draft', text: zh ? '在右侧输入想法，开始生成形态。' : 'Describe your idea in the conversation to start creating.', response: '' }];
  const point = (id: string): CanvasPoint => layout.positions[id] || (content.cards.some(card => card.id === id) ? { x: 480 + content.cards.findIndex(card => card.id === id) * 460, y: 0 } : id === 'model' ? { x: 0, y: 260 } : id === 'spatial' ? { x: layout.modelSize.width + 80, y: 260 } : { x: (nodes.findIndex(node => node.id === id) - nodes.length + 1) * 450, y: 0 });
  const modelPoint = point('model');
  const spatialPoint = point('spatial');
  const contentSize = (card: CanvasContent) => card.kind === 'image' && card.imageUrl ? canvasImageSize(card) : { width: 410, height: 580 };
  const connectionNodes = [...nodes.map(node => ({ id: node.id, title: node.text.slice(0, 36), ...point(node.id), width: 410, height: 190 })), { id: 'model', title: modelName || (zh ? '模型视图集合' : 'Model views'), ...modelPoint, ...layout.modelSize }, ...(hasSpatial ? [{ id: 'spatial', title: zh ? '几何关系 · 功能块' : 'Geometry · Functions', ...spatialPoint, ...layout.spatialSize }] : []), ...content.cards.map(card => ({ id: card.id, title: card.title, ...point(card.id), ...contentSize(card) }))];
  const connections: CanvasConnection[] = [...nodes.map((node, index) => {
    const last = index === nodes.length - 1;
    const targetId = last ? 'model' : nodes[index + 1].id;
    return { id: JSON.stringify([node.id, targetId]), source: node.id, target: targetId, from: last ? 'bottom' as const : 'right' as const, to: last ? 'top' as const : 'left' as const };
  }), ...(hasSpatial ? [{ id: JSON.stringify(['spatial', 'model']), source: 'spatial', target: 'model', from: 'left' as const, to: 'right' as const }] : []), ...content.cards.flatMap(card => card.sourceIds.filter(id => content.cards.some(source => source.id === id)).map(source => ({ id: JSON.stringify([source, card.id]), source, target: card.id, from: 'right' as const, to: 'left' as const, content: true })))];
  const changeAnchor = useCallback((id: string, endpoint: 'source' | 'target', anchor?: CanvasAnchor) => {
    setLayout(current => {
      const anchors = { ...current.anchors }, pair = { ...anchors[id] };
      if (anchor) pair[endpoint] = anchor;
      else delete pair[endpoint];
      if (pair.source || pair.target) anchors[id] = pair;
      else delete anchors[id];
      return { ...current, anchors };
    });
  }, []);
  const reveal = useCallback((element: HTMLElement) => {
    const bounds = host.current?.getBoundingClientRect();
    if (!bounds) return;
    const panel = element.getBoundingClientRect();
    const dx = panel.left < bounds.left + 16 ? bounds.left + 16 - panel.left : panel.right > bounds.right - 16 ? bounds.right - 16 - panel.right : 0;
    const dy = Math.max(0, bounds.top + 108 - panel.top);
    if (Math.abs(dx) > 1 || dy > 1) setLayout(current => ({ ...current, viewport: { ...current.viewport, x: current.viewport.x + dx, y: current.viewport.y + dy } }));
  }, []);

  const addContent = (card: CanvasContent, offset = 0) => {
    content.add(card);
    const bounds = host.current?.getBoundingClientRect();
    const source = card.sourceIds.length ? card.sourceIds.map(id => {
      const at = point(id), sourceCard = content.cards.find(item => item.id === id);
      return { ...at, x: at.x + (sourceCard ? contentSize(sourceCard).width : 410) };
    }).reduce((right, next) => next.x > right.x ? next : right) : undefined;
    const position = source ? { x: source.x + 60, y: source.y } : { x: Math.max(480, modelPoint.x + layout.modelSize.width + 80, ...(hasSpatial ? [spatialPoint.x + layout.spatialSize.width + 80] : [])) + (content.cards.length + offset) * 460, y: 0 };
    while (connectionNodes.some(existing => { const next = contentSize(card); return position.x < existing.x + existing.width + 20 && position.x + next.width + 20 > existing.x && position.y < existing.y + existing.height + 80 && position.y + next.height + 80 > existing.y; })) position.y += 660;
    setLayout(current => ({ ...current, positions: { ...current.positions, [card.id]: position }, viewport: { zoom: 0.85, x: ((bounds?.width || 800) - contentSize(card).width * 0.85) / 2 - position.x * 0.85, y: 180 - position.y * 0.85 } }));
  };
  const draft = (operation: 'text' | 'image' | 'understand', sources = content.selected) => {
    try {
      addContent({ id: crypto.randomUUID(), kind: operation === 'image' ? 'image' : 'text', title: operation === 'image' ? zh ? '图像生成' : 'Image generation' : operation === 'understand' ? zh ? '视觉理解' : 'Visual understanding' : zh ? '文字生成' : 'Text generation', prompt: operation === 'understand' ? zh ? '分析参考中的形态、材质、结构与变化，说明可观察的细节和不确定之处。' : 'Analyze visible forms, materials, structures and changes. Distinguish observations from uncertainty.' : '', operation, sourceIds: [...sources], createdAt: new Date().toISOString() });
    } catch (error) { content.setError(error instanceof Error ? error.message : 'Cannot add card'); }
  };
  const importFiles = async (files: File[]) => {
    if (readOnly || !content.ready || importing) return;
    setImporting(true);
    try {
      let offset = 0;
      for (const file of files) {
        if (['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) { setVideoFiles(current => [...current, file]); continue; }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error(zh ? '支持 PNG、JPG、WebP 图片及 MP4、WebM、MOV 视频' : 'Use PNG, JPG, WebP, MP4, WebM or MOV');
        const reference = await imageReference(file);
        addContent({ id: reference.id, kind: 'image', title: file.name.slice(0, 120), prompt: '', imageUrl: reference.imageUrl, sourceIds: [], createdAt: new Date().toISOString() }, offset++);
      }
    } catch (error) { content.setError(error instanceof Error ? error.message : 'Import failed'); }
    finally { setImporting(false); }
  };
  const importFrames = (frames: ModelingReference[]) => {
    try { addContent({ id: crypto.randomUUID(), kind: 'video', title: videoFiles[0].name.slice(0, 120), prompt: '', frames, sourceIds: [], createdAt: new Date().toISOString() }); }
    catch (error) { content.setError(error instanceof Error ? error.message : 'Import failed'); }
    setVideoFiles(files => files.slice(1));
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(storageKey, JSON.stringify(layout)); setStorageError(false); }
      catch { setStorageError(true); }
    }, 200);
    return () => clearTimeout(timer);
  }, [layout, storageKey]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if ((event.target as HTMLElement).closest('[data-model-orbit]')) return;
      if ((event.target as HTMLElement).closest('[data-canvas-scroll],.canvas-toolbar,.canvas-add-toolbar') && !event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      setLayout(current => ({ ...current, viewport: zoomAt(current.viewport, { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, current.viewport.zoom * Math.exp(-event.deltaY * 0.0015)) }));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  const leaveEditing = () => {
    activeContentEditor.current?.finishEditing();
    if (document.activeElement instanceof HTMLElement && world.current?.contains(document.activeElement)) document.activeElement.blur();
    setEditingCard(null);
  };
  const edit = (id: string) => {
    if (suppressEditClick.current) { suppressEditClick.current = false; return; }
    leaveEditing();
    setEditingCard(id);
    world.current?.querySelector<HTMLElement>(`[data-canvas-node="${id}"]`)?.focus({ preventScroll: true });
  };
  const begin = (event: PointerEvent<HTMLElement>, id?: string) => {
    if ((event.target as HTMLElement).closest('[data-model-orbit]')) return;
    if (event.button !== 0 && event.button !== 1) return;
    if (!id && (event.target as HTMLElement).closest('[data-canvas-card],button,select,input,textarea,label,a,.canvas-toolbar,.canvas-add-toolbar,.canvas-anchor-settings,dialog')) return;
    if (!id || (editingCard && editingCard !== id)) leaveEditing();
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    suppressEditClick.current = false;
    drag.current = { pointer: event.pointerId, id, start: { x: event.clientX, y: event.clientY }, origin: id ? point(id) : layout.viewport, zoom: layout.viewport.zoom, moved: false };
  };
  const zoom = (factor: number) => {
    const bounds = host.current?.getBoundingClientRect();
    setLayout(current => ({ ...current, viewport: zoomAt(current.viewport, { x: (bounds?.width || 600) / 2, y: (bounds?.height || 600) / 2 }, current.viewport.zoom * factor) }));
  };
  const fit = () => {
    const bounds = host.current?.getBoundingClientRect();
    if (!bounds) return;
    const positions = [...nodes.map(node => ({ ...point(node.id), width: 410, height: 190 })), { ...modelPoint, ...layout.modelSize }, ...(hasSpatial ? [{ ...spatialPoint, ...layout.spatialSize }] : []), ...content.cards.map(card => {
      const position = point(card.id), size = contentSize(card);
      const toolsHeight = host.current?.querySelector<HTMLElement>(`[data-content-id="${card.id}"] .canvas-image-tools`)?.offsetHeight || 0;
      const above = toolsHeight ? toolsHeight + 10 : 0;
      return { ...position, y: position.y - above, width: Math.max(size.width, toolsHeight ? 320 : 0), height: size.height + above + 48 };
    })];
    const minX = Math.min(...positions.map(p => p.x));
    const minY = Math.min(...positions.map(p => p.y));
    const width = Math.max(...positions.map(p => p.x + p.width)) - minX;
    const height = Math.max(...positions.map(p => p.y + p.height)) - minY;
    const scale = Math.max(0.25, Math.min(1, (bounds.width - 64) / width, (bounds.height - 150) / height));
    setLayout(current => ({ ...current, viewport: { zoom: scale, x: (bounds.width - width * scale) / 2 - minX * scale, y: 104 - minY * scale } }));
  };
  const statusLabel = status === 'running' ? zh ? '生成中' : 'Generating' : status === 'error' ? zh ? '需要检查' : 'Needs attention' : modelName ? zh ? '已同步' : 'Synced' : zh ? '等待模型' : 'Waiting for model';
  const resizeHandle = (id: 'model' | 'spatial') => {
    const key = id === 'model' ? 'modelSize' : 'spatialSize';
    const clamp = id === 'model' ? modelCardSize : spatialCardSize;
    return <button type="button" className={`canvas-card-resize canvas-${id}-resize`} aria-label={id === 'model' ? zh ? '调整模型卡片尺寸' : 'Resize model card' : zh ? '调整几何关系卡片尺寸' : 'Resize spatial card'} title={zh ? '拖动调整宽高 · 方向键微调 · 双击重置' : 'Drag to resize · Arrow keys to adjust · Double-click to reset'} onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
      resizeDrag.current = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, ...layout[key], zoom: layout.viewport.zoom };
    }} onDoubleClick={() => setLayout(current => ({ ...current, [key]: id === 'model' ? DEFAULT_MODEL_SIZE : DEFAULT_SPATIAL_SIZE }))} onKeyDown={event => {
      const dx = event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0;
      const dy = event.key === 'ArrowDown' ? 16 : event.key === 'ArrowUp' ? -16 : 0;
      if (!dx && !dy) return;
      event.preventDefault(); event.stopPropagation(); setLayout(current => ({ ...current, [key]: clamp(current[key].width + dx, current[key].height + dy) }));
    }}><MoveDiagonal2 size={12} /></button>;
  };
  const moveKey = (event: KeyboardEvent<HTMLElement>, id: string) => {
    // A keyboard activation after a drag must not inherit its click suppression.
    if (event.key === 'Enter' || event.key === ' ') suppressEditClick.current = false;
    const steps: Record<string, CanvasPoint> = { ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 }, ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 } };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault(); event.stopPropagation();
    const position = point(id);
    setLayout(current => ({ ...current, positions: { ...current.positions, [id]: { x: position.x + step.x, y: position.y + step.y } } }));
  };
  const header = (id: string, title: string, icon: ReactNode) => <button type="button" className="canvas-card-header" data-move-card={id} onPointerDown={event => begin(event, id)} aria-label={`${zh ? '移动卡片' : 'Move card'} ${title}`} onKeyDown={event => moveKey(event, id)}>{icon}<span>{title}</span><GripHorizontal size={13} className="ml-auto opacity-40" /></button>;

  return <div ref={host} className="workflow-canvas" data-testid="workflow-canvas" data-canvas-mode={editingCard ? 'edit' : 'move'} aria-label={zh ? '创作画布' : 'Creation canvas'} style={{ backgroundSize: `${24 * layout.viewport.zoom}px ${24 * layout.viewport.zoom}px`, backgroundPosition: `${layout.viewport.x}px ${layout.viewport.y}px` }} onPointerDown={event => begin(event)} onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) { suppressEditClick.current = drag.current.moved; drag.current = null; } }} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); void importFiles([...event.dataTransfer.files]); } }}>
    <div className="canvas-toolbar">
      <span className="flex items-center gap-2"><Workflow size={13} /><span>{zh ? '创作画布' : 'Creation canvas'}</span></span>
      <select aria-label={zh ? '卡片连线' : 'Card connections'} value={layout.links} onChange={event => setLayout(current => ({ ...current, links: event.target.value as CanvasLayout['links'] }))}>
        <option value="straight">{zh ? '直线连接' : 'Straight lines'}</option><option value="elbow">{zh ? '折线连接' : 'Elbow lines'}</option><option value="hidden">{zh ? '隐藏连线' : 'Hide connections'}</option>
      </select>
      <button onClick={fit} title={zh ? '适应画布' : 'Fit canvas'} aria-label={zh ? '适应画布' : 'Fit canvas'}><Scan size={14} /></button>
    </div>
    <div className="canvas-add-toolbar" aria-label={zh ? '画布创作工具' : 'Canvas creation tools'}>
      <input ref={mediaInput} data-testid="canvas-media-input" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" multiple hidden onChange={event => { void importFiles([...event.target.files || []]); event.target.value = ''; }} />
      <button type="button" disabled={readOnly || !content.ready || importing} onClick={() => mediaInput.current?.click()}><ImagePlus size={13} />{zh ? '添加图片 / 视频' : 'Add image / video'}</button>
      <button type="button" disabled={readOnly || !content.ready} onClick={() => draft('image')}><Sparkles size={13} />{zh ? '生图' : 'Generate image'}</button>
      <button type="button" disabled={readOnly || !content.ready} onClick={() => draft('text')}><FileText size={13} />{zh ? '生文' : 'Generate text'}</button>
      <span>{content.selected.length ? zh ? `已选 ${content.selected.length} 个参考` : `${content.selected.length} selected` : zh ? '支持拖入素材' : 'Drop media here'}</span>
    </div>
    <div ref={world} className="canvas-world" style={{ transform: `translate(${layout.viewport.x}px, ${layout.viewport.y}px) scale(${layout.viewport.zoom})` }}>
      {nodes.map((node, index) => <CanvasCard key={node.id} id={node.id} editing={editingCard === node.id} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="command" title={`${zh ? '生成指令' : 'Command'} / ${index + 1}`} className="canvas-card canvas-command" style={{ left: point(node.id).x, top: point(node.id).y }}>
        {header(node.id, `${zh ? '生成指令' : 'Command'} / ${String(index + 1).padStart(2, '0')}`, <Workflow size={13} />)}
        <div className="canvas-command-body" data-canvas-scroll><p>{node.text}</p>{node.response && <p className="canvas-command-response">{node.response}</p>}{index === nodes.length - 1 && trace && <details className="canvas-trace"><summary>{zh ? '执行记录' : 'Execution trace'}</summary><pre data-canvas-scroll>{trace}</pre></details>}</div>
        <div className="canvas-card-footer"><span>{target}</span><span>{index === nodes.length - 1 ? statusLabel : zh ? '历史指令' : 'Previous command'}</span></div>
      </CanvasCard>)}
      <CanvasCard id="model" editing={editingCard === 'model'} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="model" title={zh ? '模型视图集合' : 'Model views'} className="canvas-card canvas-model" style={{ left: modelPoint.x, top: modelPoint.y, width: layout.modelSize.width, height: layout.modelSize.height }}>
        <div className="canvas-model-views">{children}</div>
        <div className="canvas-card-footer canvas-model-caption"><div className="canvas-model-title" title={modelName}>{header('model', `${zh ? '模型视图集合' : 'Model views'}${modelName ? ` · ${modelName}` : ''}`, <Cuboid size={13} />)}</div><span className="flex shrink-0 items-center gap-1.5"><i className={`size-1.5 rounded-full ${status === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'}`} />{statusLabel}</span><button onClick={onExpand} className="flex shrink-0 items-center gap-1.5" aria-label={zh ? '展开模型视图' : 'Expand model view'}><Maximize2 size={12} />{zh ? '展开' : 'Expand'}</button></div>
        {resizeHandle('model')}
      </CanvasCard>
      {hasSpatial ? <CanvasCard id="spatial" editing={editingCard === 'spatial'} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="spatial" title={zh ? '几何关系 · 功能块' : 'Geometry · Functions'} className="canvas-card canvas-spatial" style={{ left: spatialPoint.x, top: spatialPoint.y, ...layout.spatialSize }}>
        <div className="canvas-spatial-body" data-canvas-scroll>{spatialDiagram}</div>
        <div className="canvas-card-footer canvas-spatial-caption">{header('spatial', zh ? '几何关系 · 功能块' : 'Geometry · Functions', <LayoutTemplate size={13} />)}</div>
        {resizeHandle('spatial')}
      </CanvasCard> : null}
      {content.cards.map(card => <CanvasCard key={card.id} id={card.id} editing={editingCard === card.id} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind={card.kind} title={card.title} contentId={card.id} className={`canvas-card canvas-content-card ${card.kind === 'image' && card.imageUrl ? 'canvas-image-node' : ''} ${content.selected.includes(card.id) ? 'is-selected' : ''}`} style={{ left: point(card.id).x, top: point(card.id).y, width: contentSize(card).width }}>
        <fieldset disabled={readOnly}>
          <CanvasContentCard ref={editingCard === card.id ? activeContentEditor : undefined} card={card} zh={zh} header={header} selected={content.selected.includes(card.id)} busy={Boolean(content.running[card.id])} error={content.cardErrors[card.id]} capabilities={content.capabilities} onChange={patch => content.update(card.id, patch)} onToggle={() => content.toggle(card.id)} onRemove={() => { leaveEditing(); content.remove(card.id); }} onRun={() => void content.run(card.id)} onStop={() => void content.stop(card.id)} onAnalyze={() => draft('understand', [card.id])} onUseSelection={() => content.update(card.id, { sourceIds: content.selected.filter(id => id !== card.id) })} onReveal={reveal} />
        </fieldset>
      </CanvasCard>)}
    </div>
    <CanvasConnections world={world} nodes={connectionNodes} connections={connections} anchors={layout.anchors} viewport={layout.viewport} style={layout.links} zh={zh} onChange={changeAnchor} />
    {content.error && <div className="canvas-error-banner" role="alert">{content.error}<button type="button" onClick={() => content.setError('')} aria-label={zh ? '关闭提示' : 'Dismiss'}>×</button></div>}
    <output className="canvas-help">{storageError ? zh ? '画布布局暂未保存，本次仍可使用' : 'Layout could not be saved' : editingCard ? zh ? '编辑卡片中 · 点击空白处或 Esc 返回移动' : 'Editing card · Click background or Esc to return to moving' : zh ? '拖动任意卡片移动 · 单击进入编辑 · 空白处平移' : 'Drag any card to move · Click to edit · Drag background to pan'}</output>
    <div className="canvas-zoom"><button aria-label={zh ? '缩小画布' : 'Zoom out'} onClick={() => zoom(1 / 1.2)}><Minus size={13} /></button><span>{Math.round(layout.viewport.zoom * 100)}%</span><button aria-label={zh ? '放大画布' : 'Zoom in'} onClick={() => zoom(1.2)}><Plus size={13} /></button></div>
    {videoFiles[0] && <VideoReferencePicker key={`${videoFiles[0].name}-${videoFiles[0].lastModified}`} file={videoFiles[0]} capacity={16} language={language} onConfirm={importFrames} onCancel={() => setVideoFiles(files => files.slice(1))} />}
  </div>;
}
