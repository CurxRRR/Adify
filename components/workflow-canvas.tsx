'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode, type PointerEvent, type KeyboardEvent } from 'react';
import { Cuboid, GripHorizontal, Maximize2, Minus, Plus, Scan, Workflow, ImagePlus, FileText, Sparkles, MoveDiagonal2, LayoutTemplate, Pencil, CircleDot } from 'lucide-react';
import { DEFAULT_CANVAS, DEFAULT_MODEL_SIZE, DEFAULT_SPATIAL_SIZE, modelCardSize, spatialCardSize, readCanvasLayout, zoomAt, type CanvasLayout, type CanvasPoint, type CanvasAnchor } from '@/lib/workflow-canvas';
import { useCanvasContent } from './use-canvas-content';
import { CanvasContentCard, type CanvasContentEditor } from './canvas-content-card';
import { CanvasCard } from './canvas-card';
import { ModelFlowEditor } from './model-flow-editor';
import { PrimitiveGenerator, type GeometrySource } from './primitive-generator';
import { PrimitiveCardEditor } from './primitive-card-editor';
import { PrimitiveViewport } from './primitive-viewport';
import type { useCanvasPrimitives } from './use-canvas-primitives';
import type { PrimitiveChatContext } from '@/lib/primitive-canvas-context';
import type { StudioDocument } from '@/lib/primitive-library';
import { CanvasConnections, type CanvasConnection } from './canvas-connections';
import { VideoReferencePicker } from './video-reference-picker';
import { imageReference, referenceBytes, type ModelingReference } from '@/lib/reference-media';
import { cancelCanvasJob, getCanvasJobs, canvasImageSize, type CanvasContent } from '@/lib/canvas-content';
import * as canvasAI from '@/lib/canvas-content';
import { collectCardSources } from '@/lib/canvas-sources';
import { createInterfaceTemplate, createInterfaceTask, interfaceCardRect, interfaceDocumentId, interfaceFields, interfaceTasks, isInterfaceStarterCard, migrateInterfaceLayout, scrollGameExample } from '@/lib/interface-design';
import { InterfaceDesignCard } from './interface-design-card';
import { InterfaceTaskCard } from './interface-task-card';
import { useInterfaceGeneration } from './use-interface-generation';
import { CanvasRadialMenu, type CanvasMenuCategory } from './canvas-radial-menu';

type Props = {
  primitives:ReturnType<typeof useCanvasPrimitives> | Pick<ReturnType<typeof useCanvasPrimitives>,'doc'|'update'>;
  initialStepId?:string;
  primitiveKey: string;
  primitiveSources: GeometrySource[];
  focusPrimitive: boolean;
  onPrimitiveFocused: () => void;
  onPrimitiveContext: (context: PrimitiveChatContext|null) => void;
  onOpenPrimitiveCopy: (doc:StudioDocument) => Promise<void>;
  onPrimitiveLibrary: () => void;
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
  onGenerateModel?: (input: { requestId: string; prompt: string; references: ModelingReference[]; targets: string[] }) => Promise<{ message: string; modelFile?: string }>;
  designMode?: string;
  designPreset?: DesignPresetOverrides;
  readOnly?: boolean;
};

export function WorkflowCanvas(props:Props){
  const [mode,setMode]=useState<'cards'|'flow'|'return'>(()=>props.primitives.doc?.flow?'flow':'cards');
  const doc=props.primitives.doc;
  const available=!!doc && !props.readOnly && props.designMode!=='interface';
  const {onPrimitiveFocused}=props;
  const complete=useCallback(()=>{
    setMode('cards');onPrimitiveFocused();
  },[onPrimitiveFocused]);
  if(mode==='flow'&&available)return <ModelFlowEditor key={doc.project.id} doc={doc} step={props.initialStepId}
    save={props.primitives.update} open={props.onOpenPrimitiveCopy} onContext={props.onPrimitiveContext} onBack={()=>setMode('return')}/>;
  return <CardCanvas {...props} startFlow={available?()=>setMode('flow'):undefined} focusPrimitive={props.focusPrimitive||mode==='return'} onPrimitiveFocused={complete}/>;
}

function CardCanvas({ startFlow,primitives, initialStepId, primitiveKey, primitiveSources, focusPrimitive, onPrimitiveFocused, onPrimitiveContext, onOpenPrimitiveCopy, onPrimitiveLibrary, spatialDiagram, sessionId, language, messages, modelName, target, status, trace, children, onExpand, onGenerateModel, designMode, designPreset, readOnly }: Props & {startFlow?:()=>void}) {
  const zh = language === 'zh';
  const interfaceMode = designMode === 'interface';
  const local = !('attach' in primitives);
  const primitiveDoc = primitives.doc;
  const primitiveModel = primitiveDoc?.project.snapshots.at(-1)?.model;
  const hasModel = !interfaceMode && Boolean(children || primitiveDoc);
  const [generatePrimitives, setGeneratePrimitives] = useState(false);
  const [editingProject, setEditingProject] = useState<string | null>(null);
  const [originalView, setOriginalView] = useState(false);
  const modelTitle = (!originalView && primitiveModel?.name) || modelName;
  const hasSpatial = !interfaceMode && Boolean(spatialDiagram);
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const mediaAt = useRef<CanvasPoint | undefined>(undefined);
  const [videoFiles, setVideoFiles] = useState<{ file: File; at?: CanvasPoint }[]>([]);
  const [importing, setImporting] = useState(false);
  const [menu, setMenu] = useState<{ key: number; point: CanvasPoint; sourceId?: string } | null>(null);
  const menuSequence = useRef(0);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [template] = useState(() => interfaceMode ? createInterfaceTemplate(language) : []);
  const content = useCanvasContent(interfaceMode ? interfaceDocumentId(sessionId) : sessionId, designMode, designPreset, template, !!local);
  // Keep saved starter recipes and their result history, but only show cards added on demand.
  const visibleCards = interfaceMode ? content.cards.filter(card => !isInterfaceStarterCard(card)) : content.cards;
  const storageKey = interfaceMode ? `adify.canvas.interface.v3.${sessionId}` : `adify.canvas.v1.${sessionId}`;
  const legacyStorageKey = `adify.canvas.interface.v2.${sessionId}`;
  const [hasSavedLayout] = useState(() => {
    try { return Boolean(localStorage.getItem(storageKey) || (interfaceMode && localStorage.getItem(legacyStorageKey))); } catch { return false; }
  });
  const [layout, setLayout] = useState<CanvasLayout>(() => {
    try {
      if (typeof window === 'undefined') return DEFAULT_CANVAS;
      const saved = window.localStorage.getItem(storageKey);
      const legacy = interfaceMode && !saved ? window.localStorage.getItem(legacyStorageKey) : null;
      return legacy ? migrateInterfaceLayout(readCanvasLayout(legacy)) : readCanvasLayout(saved);
    }
    catch { return DEFAULT_CANVAS; }
  });
  const ui = useInterfaceGeneration(content, language, cards => {
    setLayout(current => {
      const existing = visibleCards.filter(card => !card.templateRole);
      const right = Math.max(888, ...existing.map((card, index) => (current.positions[card.id]?.x ?? interfaceCardRect(card)?.x ?? 1040 + index * 460) + (interfaceCardRect(card)?.width ?? (card.kind === 'image' && card.imageUrl ? canvasImageSize(card).width : 410)) + 40));
      return { ...current, positions: { ...current.positions, ...Object.fromEntries(cards.map((card, index) => [card.id, { x: right + 40 + index % 2 * 460, y: 0 + Math.floor(index / 2) * 660 }])) } };
    });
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
  const wireDrag = useRef<{ pointer: number; sourceId: string; start: CanvasPoint; at: CanvasPoint } | null>(null);
  const [wire, setWire] = useState<{ sourceId: string; start: CanvasPoint; at: CanvasPoint } | null>(null);
  const [wireMenu, setWireMenu] = useState<{ key: number; point: CanvasPoint; sourceId: string; worldAt: CanvasPoint } | null>(null);
  const wireMenuRef = useRef(wireMenu);
  useEffect(() => { wireMenuRef.current = wireMenu; }, [wireMenu]);
  const wireSequence = useRef(0);
  const [hoveredPort, setHoveredPort] = useState<string | null>(null);
  const modelRuns = useRef(new Map<string, { requestId: string; jobId?: string; sequence: number; timer?: ReturnType<typeof setTimeout>; stopped: boolean }>());
  const [modelBusy, setModelBusy] = useState<Record<string, string>>({});
  const linkedImages = visibleCards.flatMap(card => card.imageUrl && layout.primitiveImageIds?.includes(card.id) ? [{id:card.id, name:card.title, url:card.imageUrl}] : []);
  const linkImage = (id: string, remove = false) => setLayout(current => {
    const old = current.primitiveImageIds || [];
    return { ...current, primitiveImageIds: remove ? old.filter(i => i !== id) : [...new Set([...old,id])] };
  });
  function frameModelCard() {
    const bounds = host.current?.getBoundingClientRect();
    if (!bounds) return;
    setLayout(current => {
      const {width,height} = current.modelSize, position = current.positions.model || {x:0,y:260};
      const zoom = Math.max(.25, Math.min(1, (bounds.width-42)/width, (bounds.height-155)/height));
      return { ...current, viewport:{zoom, x:(bounds.width-width*zoom)/2-position.x*zoom, y:100+(bounds.height-145-height*zoom)/2-position.y*zoom} };
    });
    setEditingCard('model'); setOriginalView(false);
  }
  useEffect(() => {
    if (!focusPrimitive || !primitiveDoc) return;
    // The newly bound model card must be laid out before calculating the view.
    const frame = requestAnimationFrame(() => {
      frameModelCard(); setEditingProject(primitiveDoc.project.id); onPrimitiveFocused();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusPrimitive, primitiveDoc, onPrimitiveFocused]);
  const screenToWorld = (client: { x: number; y: number }): CanvasPoint => {
    const bounds = host.current?.getBoundingClientRect();
    const viewport = latestLayout.current.viewport;
    return { x: (client.x - (bounds?.left || 0) - viewport.x) / viewport.zoom, y: (client.y - (bounds?.top || 0) - viewport.y) / viewport.zoom };
  };
  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => {
      const current = drag.current;
      if (current?.pointer === event.pointerId) {
        const dx = event.clientX - current.start.x, dy = event.clientY - current.start.y;
        if (!current.moved && Math.hypot(dx, dy) >= 5) current.moved = true;
        if (current.moved) setLayout(previous => current.id ? { ...previous, positions: { ...previous.positions, [current.id]: { x: current.origin.x + dx / current.zoom, y: current.origin.y + dy / current.zoom } } } : { ...previous, viewport: { ...previous.viewport, x: current.origin.x + dx, y: current.origin.y + dy } });
      }
      const wireCurrent = wireDrag.current;
      if (wireCurrent?.pointer === event.pointerId) {
        wireCurrent.at = screenToWorld({ x: event.clientX, y: event.clientY });
        setWire({ sourceId: wireCurrent.sourceId, start: wireCurrent.start, at: wireCurrent.at });
      }
      const start = resizeDrag.current;
      if (!start || start.pointer !== event.pointerId) return;
      setLayout(current => ({ ...current, [start.id === 'model' ? 'modelSize' : 'spatialSize']: (start.id === 'model' ? modelCardSize : spatialCardSize)(start.width + (event.clientX - start.x) / start.zoom, start.height + (event.clientY - start.y) / start.zoom) }));
    };
    const end = (event: globalThis.PointerEvent) => {
      if (drag.current?.pointer === event.pointerId) { suppressEditClick.current = drag.current.moved; drag.current = null; }
      if (resizeDrag.current?.pointer === event.pointerId) resizeDrag.current = null;
      const wireCurrent = wireDrag.current;
      if (wireCurrent?.pointer === event.pointerId) {
        wireDrag.current = null; setWire(null);
        const bounds = host.current?.getBoundingClientRect();
        const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-canvas-node="model"]:has([data-primitive-model-preview])');
        if (target && host.current?.contains(target)) { linkImage(wireCurrent.sourceId); return; }
        if (bounds) setWireMenu({ key: ++wireSequence.current, point: { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, sourceId: wireCurrent.sourceId, worldAt: wireCurrent.at });
      }
    };
    const cancel = () => {
      if (drag.current) suppressEditClick.current = true;
      drag.current = null; resizeDrag.current = null;
      wireDrag.current = null; setWire(null);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !host.current?.contains(event.target as Node)) return;
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
      event.preventDefault();
      if (wireDrag.current) { wireDrag.current = null; setWire(null); return; }
      if (wireMenuRef.current) { setWireMenu(null); return; }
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
  const nodes = interfaceMode ? [] : commands;
  const point = (id: string): CanvasPoint => {
    if (layout.positions[id]) return layout.positions[id];
    const card = visibleCards.find(item => item.id === id);
    if (card) return (interfaceMode && interfaceCardRect(card)) || { x: interfaceMode ? 840 + visibleCards.filter(item => !item.templateRole).indexOf(card) * 460 : 480 + visibleCards.indexOf(card) * 460, y: 0 };
    return id === 'model' ? { x: 0, y: 260 } : id === 'spatial' ? { x: layout.modelSize.width + 80, y: 260 } : { x: (nodes.findIndex(node => node.id === id) - nodes.length + 1) * 450, y: 0 };
  };
  const modelPoint = point('model');
  const spatialPoint = point('spatial');
  const contentSize = (card: CanvasContent) => {
    const rect = interfaceMode ? interfaceCardRect(card) : undefined;
    return rect ? { width: rect.width, height: rect.height } : card.interfaceTask ? { width: 384, height: 420 } : card.kind === 'image' && card.imageUrl ? canvasImageSize(card) : { width: 410, height: 580 };
  };
  const modelNodes = [
    ...(hasModel ? [{ id: 'model', title: modelTitle || (zh ? '模型视图集合' : 'Model views'), ...modelPoint, ...layout.modelSize }] : []),
    ...(hasSpatial ? [{ id: 'spatial', title: zh ? '几何关系 · 功能块' : 'Geometry · Functions', ...spatialPoint, ...layout.spatialSize }] : []),
  ];
  const connectionNodes = [...nodes.map(node => ({ id: node.id, title: node.text.slice(0, 36), ...point(node.id), width: 410, height: 190 })), ...modelNodes, ...visibleCards.map(card => ({ id: card.id, title: card.title, ...point(card.id), ...contentSize(card) }))];
  const emptyCanvas = !interfaceMode && !connectionNodes.length;
  const connections: CanvasConnection[] = [...nodes.flatMap((node, index) => {
    const last = index === nodes.length - 1;
    if (last && !hasModel) return [];
    const targetId = last ? 'model' : nodes[index + 1].id;
    return { id: JSON.stringify([node.id, targetId]), source: node.id, target: targetId, from: last ? 'bottom' as const : 'right' as const, to: last ? 'top' as const : 'left' as const };
  }), ...(hasModel && hasSpatial ? [{ id: JSON.stringify(['spatial', 'model']), source: 'spatial', target: 'model', from: 'left' as const, to: 'right' as const }] : []), ...visibleCards.flatMap(card => card.sourceIds.filter(id => visibleCards.some(source => source.id === id && (!interfaceMode || !source.templateRole || card.templateRole === 'preview'))).map(source => ({ id: JSON.stringify([source, card.id]), source, target: card.id, from: 'right' as const, to: 'left' as const, content: !card.templateRole })))];
  if (hasModel) for (const image of linkedImages) {
    connections.push({id:JSON.stringify([image.id,'model']),source:image.id,target:'model',from:'right',to:'left',content:true});
  }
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

  const addContent = (card: CanvasContent, offset = 0, at?: CanvasPoint) => {
    content.add(card);
    if (at) {
      setLayout(current => ({ ...current, positions: { ...current.positions, [card.id]: { ...at } } }));
      return;
    }
    const bounds = host.current?.getBoundingClientRect();
    const source = card.sourceIds.length ? card.sourceIds.map(id => {
      const at = point(id), sourceCard = visibleCards.find(item => item.id === id);
      return { ...at, x: at.x + (sourceCard ? contentSize(sourceCard).width : 410) };
    }).reduce((right, next) => next.x > right.x ? next : right) : undefined;
    const position = source ? { x: source.x + 60, y: source.y } : { x: (interfaceMode ? 1040 : Math.max(480, modelPoint.x + layout.modelSize.width + 80, ...(hasSpatial ? [spatialPoint.x + layout.spatialSize.width + 80] : []))) + (visibleCards.filter(card => !card.templateRole).length + offset) * 460, y: 0 };
    while (connectionNodes.some(existing => { const next = contentSize(card); return position.x < existing.x + existing.width + 20 && position.x + next.width + 20 > existing.x && position.y < existing.y + existing.height + 80 && position.y + next.height + 80 > existing.y; })) position.y += 660;
    setLayout(current => ({ ...current, positions: { ...current.positions, [card.id]: position }, viewport: { zoom: 0.85, x: ((bounds?.width || 800) - contentSize(card).width * 0.85) / 2 - position.x * 0.85, y: 180 - position.y * 0.85 } }));
  };
  const draft = (operation: 'text' | 'image' | 'understand', sources = content.selected, at?: CanvasPoint) => {
    try {
      addContent({ id: crypto.randomUUID(), kind: operation === 'image' ? 'image' : 'text', title: operation === 'image' ? zh ? '图像生成' : 'Image generation' : operation === 'understand' ? zh ? '视觉理解' : 'Visual understanding' : zh ? '文字生成' : 'Text generation', prompt: operation === 'understand' ? interfaceMode ? zh ? '分析参考界面的 UI 要素、布局、目的和风格，区分可见事实与推测。' : 'Analyze the UI elements, layout, purpose and style. Distinguish visible facts from assumptions.' : zh ? '分析参考中的形态、材质、结构与变化，说明可观察的细节和不确定之处。' : 'Analyze visible forms, materials, structures and changes. Distinguish observations from uncertainty.' : '', operation, sourceIds: [...new Set([...sources, ...(interfaceMode ? ['interface-preview'] : [])])], createdAt: new Date().toISOString() }, 0, at);
    } catch (error) { content.setError(error instanceof Error ? error.message : 'Cannot add card'); }
  };
  const importFiles = async (files: File[], at?: CanvasPoint) => {
    if (readOnly || !content.ready || importing) return;
    setImporting(true);
    try {
      let offset = 0;
      for (const file of files) {
        const position = at && { x: at.x + offset * 24, y: at.y + offset * 24 };
        if (['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) { setVideoFiles(current => [...current, { file, at: position }]); offset++; continue; }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error(zh ? '支持 PNG、JPG、WebP 图片及 MP4、WebM、MOV 视频' : 'Use PNG, JPG, WebP, MP4, WebM or MOV');
        const reference = await imageReference(file);
        addContent({ id: reference.id, kind: 'image', title: file.name.slice(0, 120), prompt: '', imageUrl: reference.imageUrl, sourceIds: [], createdAt: new Date().toISOString() }, offset++, position);
      }
    } catch (error) { content.setError(error instanceof Error ? error.message : 'Import failed'); }
    finally { setImporting(false); }
  };
  const importFrames = (frames: ModelingReference[]) => {
    try { addContent({ id: crypto.randomUUID(), kind: 'video', title: videoFiles[0].file.name.slice(0, 120), prompt: '', frames, sourceIds: [], createdAt: new Date().toISOString() }, 0, videoFiles[0].at); }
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
      if ((event.target as HTMLElement).closest('[data-model-orbit], [data-editing-primitives], .ps-dialog')) return;
      event.preventDefault();
      event.stopPropagation();
      const bounds = element.getBoundingClientRect();
      setLayout(current => ({ ...current, viewport: zoomAt(current.viewport, { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, current.viewport.zoom * Math.exp(-event.deltaY * 0.0015)) }));
    };
    // Capture before nested inputs and scroll areas so hover never changes the canvas gesture.
    element.addEventListener('wheel', wheel, { passive: false, capture: true });
    return () => element.removeEventListener('wheel', wheel, true);
  }, []);

  const leaveEditing = () => {
    activeContentEditor.current?.finishEditing();
    if (document.activeElement instanceof HTMLElement && world.current?.contains(document.activeElement)) document.activeElement.blur();
    setEditingCard(null);
  };
  const openMenu = (client?: CanvasPoint, target?: EventTarget | null) => {
    if (!interfaceMode || !host.current) return;
    const bounds = host.current.getBoundingClientRect();
    const point = client ? { x: client.x - bounds.left, y: client.y - bounds.top } : { x: bounds.width / 2, y: bounds.height / 2 };
    const sourceId = target instanceof Element ? target.closest<HTMLElement>('[data-content-id]')?.dataset.contentId : undefined;
    drag.current = null; resizeDrag.current = null;
    suppressEditClick.current = false;
    activeContentEditor.current?.finishEditing();
    setMenu({ key: ++menuSequence.current, point, sourceId });
  };
  const keyboardMenu = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!interfaceMode || event.defaultPrevented || !host.current?.contains(event.target as Node) || (event.target as HTMLElement).closest('input,textarea,select')) return;
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); openMenu(undefined, event.target); }
  });
  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => keyboardMenu(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  const edit = (id: string) => {
    if (suppressEditClick.current) { suppressEditClick.current = false; return; }
    leaveEditing();
    setEditingCard(id);
    world.current?.querySelector<HTMLElement>(`[data-canvas-node="${id}"]`)?.focus({ preventScroll: true });
  };
  const begin = (event: PointerEvent<HTMLElement>, id?: string) => {
    if (interfaceMode && event.button === 1) return;
    if ((event.target as HTMLElement).closest('[data-model-orbit], [data-editing-primitives], .ps-dialog')) return;
    if (event.button !== 0 && event.button !== 1) return;
    if (!id && (event.target as HTMLElement).closest('[data-canvas-card],button,select,input,textarea,label,a,.canvas-toolbar,.canvas-add-toolbar,.canvas-anchor-settings,.canvas-wire-menu,dialog')) return;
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
  const fit = (scope: 'all' | 'template' | 'results' | 'generate' | 'modify' = 'all') => {
    const bounds = host.current?.getBoundingClientRect();
    if (!bounds) return;
    const positions = [...nodes.map(node => ({ ...point(node.id), width: 410, height: 190 })), ...modelNodes, ...visibleCards.filter(card => scope === 'all' || (scope === 'template' ? card.templateRole : scope === 'results' ? !card.templateRole && !card.interfaceTask : interfaceTasks.some(task => task.id === card.interfaceTask && task.group === scope))).map(card => {
      const position = point(card.id), size = contentSize(card);
      const toolsHeight = host.current?.querySelector<HTMLElement>(`[data-content-id="${card.id}"] .canvas-image-tools`)?.offsetHeight || 0;
      const above = toolsHeight ? toolsHeight + 10 : 0;
      return { ...position, y: position.y - above, width: Math.max(size.width, toolsHeight ? 320 : 0), height: size.height + above + 48 };
    })];
    if (!positions.length) return;
    const minX = Math.min(...positions.map(p => p.x));
    const minY = Math.min(...positions.map(p => p.y));
    const width = Math.max(...positions.map(p => p.x + p.width)) - minX;
    const height = Math.max(...positions.map(p => p.y + p.height)) - minY;
    const scale = Math.max(0.25, Math.min(1, (bounds.width - 64) / width, (bounds.height - 150) / height));
    setLayout(current => ({ ...current, viewport: { zoom: scale, x: (bounds.width - width * scale) / 2 - minX * scale, y: 104 - minY * scale } }));
  };
  const showResult = (id: string) => {
    const card = visibleCards.find(item => item.id === id), bounds = host.current?.getBoundingClientRect();
    if (!card || !bounds) return;
    const at = point(id), size = contentSize(card);
    const zoom = Math.min(1, (bounds.width - 80) / size.width, (bounds.height - 240) / size.height);
    setLayout(current => ({ ...current, viewport: { zoom, x: (bounds.width - size.width * zoom) / 2 - at.x * zoom, y: 160 - at.y * zoom } }));
  };
  const removeTemplate = () => {
    leaveEditing();
    for (const id of ['interface-preview', ...interfaceFields.map(field => `interface-${field.key}`)]) content.remove(id);
  };
  const restoreTemplate = () => {
    if (visibleCards.some(card => card.templateRole === 'preview')) return;
    try { content.addMany(template); } catch (reason) { content.setError(reason instanceof Error ? reason.message : 'Cannot add cards'); return; }
    fit('template');
  };
  const startWire = (event: PointerEvent<HTMLElement>, sourceId: string) => {
    if (event.button !== 0 || readOnly) return;
    const source = visibleCards.find(card => card.id === sourceId);
    if (!source) return;
    event.preventDefault(); event.stopPropagation();
    const at = point(sourceId), size = contentSize(source);
    event.currentTarget.setPointerCapture(event.pointerId);
    setWireMenu(null);
    wireDrag.current = { pointer: event.pointerId, sourceId, start: { x: at.x, y: at.y + size.height / 2 }, at: screenToWorld({ x: event.clientX, y: event.clientY }) };
    setWire({ sourceId, start: wireDrag.current.start, at: wireDrag.current.at });
  };
  const draftModel = (sourceId: string, at?: CanvasPoint) => {
    try {
      addContent({ id: crypto.randomUUID(), kind: 'text', title: zh ? '模型生成' : 'Model generation', operation: 'model', modelTarget: 'brep', prompt: '', sourceIds: [sourceId], createdAt: new Date().toISOString() }, 0, at);
    } catch (error) { content.setError(error instanceof Error ? error.message : 'Cannot add card'); }
  };
  const selectWireMenu = (operation: 'text' | 'image' | 'model') => {
    const menu = wireMenu;
    if (!menu) return;
    setWireMenu(null);
    if (!visibleCards.some(card => card.id === menu.sourceId)) return;
    if (operation === 'model') draftModel(menu.sourceId, menu.worldAt);
    else draft(operation, [menu.sourceId], menu.worldAt);
  };
  useEffect(() => {
    if (!wireMenu) return;
    const outside = (event: globalThis.PointerEvent) => { if (!(event.target as HTMLElement).closest('.canvas-wire-menu')) setWireMenu(null); };
    const onBlur = () => setWireMenu(null);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', onBlur);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('blur', onBlur); };
  }, [wireMenu]);
  useEffect(() => {
    if (!wireMenu) return;
    document.querySelector<HTMLButtonElement>('.canvas-wire-menu button')?.focus({ preventScroll: true });
  }, [wireMenu]);
  const portCards = visibleCards.filter(card => !readOnly && card.kind === 'image' && Boolean(card.imageUrl) && !card.templateRole);
  const portIdsKey = portCards.map(card => card.id).join('|');
  useEffect(() => {
    const eligible = new Set(portIdsKey.split('|').filter(Boolean));
    let frame = 0;
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== 'mouse' || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const target = event.target as Element | null;
        if (!target) return;
        const port = target.closest('[data-canvas-port]') as HTMLElement | null;
        const node = target.closest('[data-canvas-node]') as HTMLElement | null;
        const id = port?.dataset.canvasPort || (node?.dataset.canvasCard === 'image' ? node.dataset.canvasNode : undefined);
        const next = id && eligible.has(id) ? id : null;
        setHoveredPort(current => current === next ? current : next);
      });
    };
    window.addEventListener('pointermove', move);
    return () => { window.removeEventListener('pointermove', move); if (frame) cancelAnimationFrame(frame); };
  }, [portIdsKey]);
  const discardModelRun = (cardId: string) => {
    const run = modelRuns.current.get(cardId);
    if (run?.timer) clearTimeout(run.timer);
    modelRuns.current.delete(cardId);
    setModelBusy(current => { const next = { ...current }; delete next[cardId]; return next; });
  };
  useEffect(() => () => { for (const run of modelRuns.current.values()) if (run.timer) clearTimeout(run.timer); }, []);
  const stopModelCard = (card: CanvasContent) => {
    const run = modelRuns.current.get(card.id);
    if (!run) return;
    run.stopped = true;
    if (run.timer) clearTimeout(run.timer);
    if (run.jobId) void cancelCanvasJob(run.jobId).catch(() => {});
    content.setCardError(card.id, '已停止 / Stopped');
    discardModelRun(card.id);
  };
  const runModelCard = async (card: CanvasContent) => {
    if (readOnly || !content.ready || modelRuns.current.has(card.id)) return;
    const requestId = crypto.randomUUID();
    const entry = { requestId, sequence: 0, stopped: false };
    modelRuns.current.set(card.id, entry);
    setModelBusy(current => ({ ...current, [card.id]: zh ? '正在提交建模任务…' : 'Submitting modeling task…' }));
    content.setCardError(card.id, '');
    const poll = async () => {
      const run = modelRuns.current.get(card.id);
      if (!run || run.stopped) return;
      try {
        const { jobs } = await getCanvasJobs({ requestId, afterSequence: run.sequence });
        const job = jobs.find(item => item.requestId === requestId);
        if (job) {
          run.jobId = job.id;
          run.sequence = (job.events || []).reduce((max, event) => Math.max(max, event.sequence), run.sequence);
          if (!run.stopped) setModelBusy(current => ({ ...current, [card.id]: job.message }));
          if (['executed', 'planned', 'built', 'error', 'cancelled'].includes(job.status)) return;
        }
      } catch { /* A failed progress read must not cancel the submission. */ }
      run.timer = setTimeout(() => void poll(), 400);
    };
    void poll();
    try {
      if (!card.prompt.trim()) throw new Error('请输入建模指令 / Enter a modeling prompt');
      const { references } = await collectCardSources(card, content.cards);
      if (!references.length) throw new Error(zh ? '请先从图片端口拖出模型卡，或勾选参考图' : 'Drag from an image port or select reference images');
      if (references.length > 16 || references.reduce((sum, reference) => sum + referenceBytes(reference), 0) > 16 * 1024 * 1024) throw new Error('参考最多 16 张图片或视频帧，总计 16 MB / Too many references');
      if (!onGenerateModel) throw new Error(zh ? '当前环境不支持画布建模' : 'Canvas modeling is unavailable in this environment');
      const result = await onGenerateModel({ requestId, prompt: card.prompt.trim(), references, targets: [card.modelTarget || 'brep'] });
      if (modelRuns.current.get(card.id)?.stopped) return;
      content.update(card.id, { text: result.message || (zh ? '模型已生成，见模型视图集合' : 'Model generated; see model views'), model: result.modelFile || card.modelTarget });
    } catch (reason) {
      if (!modelRuns.current.get(card.id)?.stopped) content.setCardError(card.id, reason instanceof Error ? reason.message : '模型生成失败 / Modeling failed');
    } finally {
      discardModelRun(card.id);
    }
  };
  const menuLocked = Boolean(readOnly || !content.ready || ui.busy || ui.importing);
  const menuSources = visibleCards.filter(card => !card.templateRole && !card.interfaceTask && (menu?.sourceId === card.id || (!menu?.sourceId && content.selected.includes(card.id))));
  const categories: CanvasMenuCategory[] = [
    ...(['generate', 'modify'] as const).map(group => ({ id: group, label: group === 'generate' ? zh ? '生成' : 'Generate' : zh ? '修改' : 'Modify', icon: group === 'generate' ? <Sparkles size={18} /> : <Pencil size={18} />, items: [
      ...interfaceTasks.filter(task => task.group === group).map(task => ({ id: `task:${task.id}`, label: zh ? task.zh : task.en, hint: task.output === 'image' ? zh ? '添加图像创作卡' : 'Add an image task' : zh ? '添加文字创作卡' : 'Add a text task', disabled: menuLocked })),
      ...(group === 'generate' ? [{ id: 'draft:image', label: zh ? '自由生图' : 'Custom image', disabled: menuLocked }, { id: 'draft:text', label: zh ? '自由生文' : 'Custom text', disabled: menuLocked }] : []),
    ] })),
    { id: 'spec', label: zh ? '规格' : 'Specs', icon: <LayoutTemplate size={18} />, items: [
      { id: 'add:template', label: zh ? '重新添加整套 UI 规格' : 'Re-add UI suite specifications', disabled: menuLocked || visibleCards.some(card => card.templateRole === 'preview') },
      { id: 'view:template', label: zh ? '整套 UI 规格' : 'UI suite specifications', disabled: !visibleCards.some(card => card.templateRole === 'preview') },
      ...interfaceFields.map(field => ({ id: `field:${field.key}`, label: zh ? field.zh : field.en, disabled: !visibleCards.some(card => card.templateRole === field.key) })),
      { id: 'mode:home-variants', label: zh ? '首页多方案' : 'Home alternatives', disabled: menuLocked || !visibleCards.some(card => card.templateRole === 'preview') },
      { id: 'mode:key-screens', label: zh ? '全部重要画面' : 'All key screens', disabled: menuLocked || !visibleCards.some(card => card.templateRole === 'preview') },
      { id: 'mode:single', label: zh ? '指定页面' : 'Single screen', disabled: menuLocked || !visibleCards.some(card => card.templateRole === 'preview') },
      { id: 'example', label: zh ? '填入国风卷轴样例' : 'Use ink-scroll example', hint: zh ? '更新规格，保留已有作品' : 'Update specs; keep existing work', disabled: menuLocked || !visibleCards.some(card => card.templateRole === 'preview') },
    ] },
    { id: 'media', label: zh ? '素材' : 'Media', icon: <ImagePlus size={18} />, items: [
      { id: 'import', label: zh ? '添加图片 / 视频' : 'Add image / video', disabled: menuLocked || importing },
      { id: 'style', label: zh ? '添加风格参考图' : 'Add style reference', disabled: menuLocked || ui.settings.styleReferences.length >= 4 },
      { id: 'understand', label: zh ? '分析所选素材' : 'Analyze selected media', hint: zh ? '在图片上按中键，或先勾选参考' : 'Middle-click an image, or select references', disabled: menuLocked || !menuSources.some(card => card.imageUrl || card.frames?.length) },
    ] },
    { id: 'view', label: zh ? '视图' : 'View', icon: <Scan size={18} />, items: [
      { id: 'view:all', label: zh ? '查看全部卡片' : 'View all cards' },
      { id: 'view:generate', label: zh ? '查看生成卡' : 'View generation cards', disabled: !visibleCards.some(card => interfaceTasks.some(task => task.id === card.interfaceTask && task.group === 'generate')) },
      { id: 'view:modify', label: zh ? '查看修改卡' : 'View revision cards', disabled: !visibleCards.some(card => interfaceTasks.some(task => task.id === card.interfaceTask && task.group === 'modify')) },
      { id: 'view:results', label: zh ? '查看结果与素材' : 'View results & media', disabled: !visibleCards.some(card => !card.templateRole && !card.interfaceTask) },
    ] },
  ];
  const selectMenu = (id: string) => {
    const action = categories.flatMap(category => category.items).find(item => item.id === id);
    if (!action || action.disabled) return;
    const menuAt = menu ? { x: (menu.point.x - layout.viewport.x) / layout.viewport.zoom, y: (menu.point.y - layout.viewport.y) / layout.viewport.zoom } : undefined;
    closeMenu();
    if (id === 'add:template') { restoreTemplate(); return; }
    if (id.startsWith('view:')) { fit(id.slice(5) as Parameters<typeof fit>[0]); return; }
    if (id.startsWith('field:')) { showResult(`interface-${id.slice(6)}`); return; }
    if (id.startsWith('mode:')) { ui.change({ mode: id.slice(5) as typeof ui.settings.mode }); fit('template'); return; }
    if (id === 'example') { ui.change({ ...scrollGameExample(), styleReferences: ui.settings.styleReferences }); fit('template'); return; }
    if (id === 'import') { mediaAt.current = menuAt; mediaInput.current?.click(); return; }
    if (id === 'style') { host.current?.querySelector<HTMLInputElement>('[data-testid="interface-style-input"]')?.click(); return; }
    if (id === 'understand') { draft('understand', menuSources.map(card => card.id), menuAt); return; }
    if (id.startsWith('draft:')) { draft(id.slice(6) as 'image' | 'text', menuSources.map(card => card.id), menuAt); return; }
    const task = interfaceTasks.find(task => `task:${task.id}` === id);
    if (task) {
      const card = createInterfaceTask(task.id, language, crypto.randomUUID());
      const sources = menuSources.filter(source => task.group === 'modify' ? source.imageUrl : source.imageUrl || source.text);
      if (sources.length === 1) card.sourceIds.push(sources[0].id);
      try { addContent(card, 0, menuAt); } catch (reason) { content.setError(reason instanceof Error ? reason.message : 'Cannot add card'); }
    }
  };
  const initiallyFitted = useRef(false);
  const fitNewTemplate = useEffectEvent(() => fit('template'));
  useEffect(() => {
    if (!interfaceMode || !content.ready || initiallyFitted.current) return;
    initiallyFitted.current = true;
    if (hasSavedLayout) return;
    fitNewTemplate();
    // Fit a new template once; later movement and zoom belong to the user.
  }, [interfaceMode, content.ready, hasSavedLayout]);
  const statusLabel = status === 'running' ? zh ? '生成中' : 'Generating' : status === 'error' ? zh ? '需要检查' : 'Needs attention' : modelTitle ? zh ? '已同步' : 'Synced' : zh ? '等待模型' : 'Waiting for model';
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

  return <div ref={host} className="workflow-canvas" data-testid="workflow-canvas" data-design-mode={designMode} data-canvas-mode={editingCard ? 'edit' : 'move'} aria-label={zh ? '创作画布' : 'Creation canvas'} style={{ backgroundSize: `${24 * layout.viewport.zoom}px ${24 * layout.viewport.zoom}px`, backgroundPosition: `${layout.viewport.x}px ${layout.viewport.y}px` }} tabIndex={-1} onPointerDownCapture={event => {
    if (interfaceMode && event.button === 1) { event.preventDefault(); event.stopPropagation(); openMenu({ x: event.clientX, y: event.clientY }, event.target); }
  }} onMouseDownCapture={event => { if (interfaceMode && event.button === 1) event.preventDefault(); }} onAuxClickCapture={event => { if (interfaceMode && event.button === 1) { event.preventDefault(); event.stopPropagation(); } }} onPointerDown={event => begin(event)} onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) { suppressEditClick.current = drag.current.moved; drag.current = null; } }} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); void importFiles([...event.dataTransfer.files]); } }}>
    {emptyCanvas && content.ready && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-[var(--muted-text)]" data-empty-canvas>
      <ImagePlus size={36} strokeWidth={1.25} />
      {zh ? '拖入图片或视频，或从上方添加创作卡片' : 'Drop images or videos here, or add a card above'}
    </div>}
    {!emptyCanvas && <div className="canvas-toolbar">
      {!local && <span className="flex items-center gap-2"><Workflow size={13} /><span>{zh ? '创作画布' : 'Creation canvas'}</span></span>}
      {startFlow&&<button type="button" className="canvas-section-nav" disabled={status==='running'} onClick={startFlow} title={zh?'快照、修改器与模型融合':'Snapshots, modifiers and fusion'}><Workflow size={13}/>{zh?'建模链路':'Model graph'}</button>}
      <select aria-label={zh ? '卡片连线' : 'Card connections'} value={layout.links} onChange={event => setLayout(current => ({ ...current, links: event.target.value as CanvasLayout['links'] }))}>
        <option value="straight">{zh ? '直线连接' : 'Straight lines'}</option><option value="elbow">{zh ? '折线连接' : 'Elbow lines'}</option><option value="hidden">{zh ? '隐藏连线' : 'Hide connections'}</option>
      </select>
      <button onClick={() => fit()} title={zh ? '适应画布' : 'Fit canvas'} aria-label={zh ? '适应画布' : 'Fit canvas'}><Scan size={14} /></button>
      {interfaceMode && <button className="canvas-section-nav" onClick={() => openMenu()} title={zh ? '鼠标中键 / Shift+F10' : 'Middle mouse / Shift+F10'} aria-label={zh ? '打开创作菜单' : 'Open creative menu'}><CircleDot size={14} /><span>{zh ? '中键菜单' : 'Middle-click menu'}</span></button>}
    </div>}
    <input ref={mediaInput} data-testid="canvas-media-input" type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" multiple hidden onChange={event => { void importFiles([...event.target.files || []], mediaAt.current); mediaAt.current = undefined; event.target.value = ''; }} />
    {!interfaceMode && !readOnly && <div className="canvas-add-toolbar" aria-label={zh ? '画布创作工具' : 'Canvas creation tools'}>
      <button type="button" disabled={readOnly || !content.ready || importing} onClick={() => mediaInput.current?.click()}><ImagePlus size={13} />{zh ? '添加图片 / 视频' : 'Add image / video'}</button>
      {!local&&<><button type="button" disabled={readOnly || !content.ready} onClick={() => draft('image')}><Sparkles size={13} />{zh ? '生图' : 'Generate image'}</button>
      <button type="button" disabled={readOnly || !content.ready} onClick={() => draft('text')}><FileText size={13} />{zh ? '生文' : 'Generate text'}</button></>}
      {!primitiveDoc && <button type="button" disabled={(local || !primitives.ready) || status === 'running'} onClick={() => setGeneratePrimitives(true)}><Cuboid size={13}/>{zh ? '生成素体' : 'Generate primitives'}</button>}
      {typeof window !== 'undefined' && !window.modelingDesktop?.getModels && <button type="button" onClick={onPrimitiveLibrary}>{zh ? '建模案例' : 'Modeling cases'}</button>}
      <span>{content.selected.length ? zh ? `已选 ${content.selected.length} 个参考` : `${content.selected.length} selected` : zh ? '支持拖入素材' : 'Drop media here'}</span>
    </div>}
    <div ref={world} className="canvas-world" style={{ transform: `translate(${layout.viewport.x}px, ${layout.viewport.y}px) scale(${layout.viewport.zoom})` }}>
      {nodes.map((node, index) => <CanvasCard key={node.id} id={node.id} editing={editingCard === node.id} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="command" title={`${zh ? '生成指令' : 'Command'} / ${index + 1}`} className="canvas-card canvas-command" style={{ left: point(node.id).x, top: point(node.id).y }}>
        {header(node.id, `${zh ? '生成指令' : 'Command'} / ${String(index + 1).padStart(2, '0')}`, <Workflow size={13} />)}
        <div className="canvas-command-body" data-canvas-scroll><p>{node.text}</p>{node.response && <p className="canvas-command-response">{node.response}</p>}{index === nodes.length - 1 && trace && <details className="canvas-trace"><summary>{zh ? '执行记录' : 'Execution trace'}</summary><pre data-canvas-scroll>{trace}</pre></details>}</div>
        <div className="canvas-card-footer"><span>{target}</span><span>{index === nodes.length - 1 ? statusLabel : zh ? '历史指令' : 'Previous command'}</span></div>
      </CanvasCard>)}
      {hasModel && <CanvasCard id="model" editing={editingCard === 'model'} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="model" title={zh ? '模型视图集合' : 'Model views'} className="canvas-card canvas-model" style={{ left: modelPoint.x, top: modelPoint.y, width: layout.modelSize.width, height: layout.modelSize.height }}>
        <div className="canvas-model-views" data-primitive-model-preview={primitiveDoc && !originalView ? '' : undefined}>{primitiveDoc && primitiveModel && !originalView ? editingProject === primitiveDoc.project.id && editingCard === 'model' ?
          <div data-editing-primitives className="h-full w-full" onDrop={event => event.stopPropagation()}>
            <PrimitiveCardEditor key={primitiveDoc.project.id} initialStepId={initialStepId} document={primitiveDoc} linkedImages={linkedImages} readOnly={Boolean(readOnly)} onDocumentChange={primitives.update} onContext={onPrimitiveContext} onClose={() => setEditingProject(null)} ai={local ? undefined : canvasAI} onGenerate={project=>onOpenPrimitiveCopy({project})} />
          </div> :
          <PrimitiveViewport parts={primitiveModel.parts} selectedIds={[]} onSelect={() => {}} mode="orbit" fitKey={primitiveDoc.project.id}/>
          : children}</div>
        <div className="canvas-card-footer canvas-model-caption"><div className="canvas-model-title" title={modelTitle}>{header('model', `${zh ? '模型视图集合' : 'Model views'}${modelTitle ? ` · ${modelTitle}` : ''}`, <Cuboid size={13} />)}</div><span className="flex shrink-0 items-center gap-1.5"><i className={`size-1.5 rounded-full ${status === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]'}`} />{statusLabel}</span>{primitiveDoc ? <>
            {children && <button onClick={() => {setEditingProject(null);setOriginalView(!originalView);}}>{originalView ? '素体预览' : '原模型'}</button>}
            {editingProject !== primitiveDoc.project.id && <button type="button" onClick={() => {setOriginalView(false);setEditingProject(primitiveDoc.project.id);}}>{zh ? '编辑素体' : 'Edit primitives'}</button>}
          </> : <button type="button" disabled={status === 'running' || (!readOnly && (local || !primitives.ready))} onClick={() => setGeneratePrimitives(true)}>{zh ? '生成素体' : 'Generate primitives'}</button>}
          {primitiveDoc && !originalView ? <button onClick={frameModelCard} className="flex shrink-0 items-center gap-1.5"><Scan size={12}/>{zh ? '适应卡片' : 'Fit card'}</button> : <button onClick={onExpand} className="flex shrink-0 items-center gap-1.5" aria-label={zh ? '展开模型视图' : 'Expand model view'}><Maximize2 size={12} />{zh ? '展开' : 'Expand'}</button>}</div>
        {resizeHandle('model')}
      </CanvasCard>}
      {hasSpatial ? <CanvasCard id="spatial" editing={editingCard === 'spatial'} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind="spatial" title={zh ? '几何关系 · 功能块' : 'Geometry · Functions'} className="canvas-card canvas-spatial" style={{ left: spatialPoint.x, top: spatialPoint.y, ...layout.spatialSize }}>
        <div className="canvas-spatial-body" data-canvas-scroll>{spatialDiagram}</div>
        <div className="canvas-card-footer canvas-spatial-caption">{header('spatial', zh ? '几何关系 · 功能块' : 'Geometry · Functions', <LayoutTemplate size={13} />)}</div>
        {resizeHandle('spatial')}
      </CanvasCard> : null}
      {visibleCards.map(card => <CanvasCard key={card.id} id={card.id} editing={Boolean(card.templateRole || card.interfaceTask) || editingCard === card.id} zh={zh} onBegin={begin} onEdit={edit} onMoveKey={moveKey} kind={card.templateRole ? `interface-${card.templateRole}` : card.interfaceTask ? 'interface-task' : card.kind} title={card.templateRole && card.templateRole !== 'preview' ? (zh ? interfaceFields.find(field => field.key === card.templateRole)?.zh : interfaceFields.find(field => field.key === card.templateRole)?.en) || card.title : card.title} contentId={card.id} className={`canvas-card canvas-content-card ${card.templateRole || card.interfaceTask ? 'interface-template-card' : card.kind === 'image' && card.imageUrl ? 'canvas-image-node' : ''} ${content.selected.includes(card.id) ? 'is-selected' : ''}`} style={{ left: point(card.id).x, top: point(card.id).y, width: contentSize(card).width, ...(card.templateRole || card.interfaceTask ? { height: contentSize(card).height } : {}) }}>
        <fieldset disabled={readOnly || (interfaceMode && ui.busy && !card.templateRole && !card.interfaceTask && !content.running[card.id])}>
          {card.templateRole ? <InterfaceDesignCard card={card} settings={ui.settings} zh={zh} header={header} busy={ui.busy} importing={ui.importing} batch={ui.batch} outputCount={visibleCards.filter(item => !item.templateRole && item.imageUrl).length} onChange={ui.change} onStyleFiles={files => void ui.importStyles(files)} onRun={() => void ui.generate()} onStop={() => void ui.stop()} onShowResults={() => fit('results')} onRemove={() => { leaveEditing(); content.remove(card.id); }} onRemoveSet={removeTemplate} /> : card.interfaceTask ? <InterfaceTaskCard card={card} cards={visibleCards} zh={zh} header={header} busy={ui.busy || ui.importing} batch={ui.batch} onChange={patch => content.update(card.id, patch)} onRun={() => void ui.runTask(card)} onStop={() => void ui.stop()} onRemove={() => content.remove(card.id)} onShowResult={showResult} /> : <CanvasContentCard ref={editingCard === card.id ? activeContentEditor : undefined} card={card} zh={zh} header={header} selected={content.selected.includes(card.id)} busy={Boolean(content.running[card.id]) || Boolean(modelBusy[card.id])} statusMessage={modelBusy[card.id]} error={content.cardErrors[card.id]} capabilities={content.capabilities} onChange={patch => content.update(card.id, patch)} onToggle={() => content.toggle(card.id)} onRemove={() => { leaveEditing(); discardModelRun(card.id); content.remove(card.id); }} onRun={() => card.operation === 'model' ? void runModelCard(card) : void content.run(card.id)} onStop={() => card.operation === 'model' ? stopModelCard(card) : void content.stop(card.id)} onAnalyze={local?undefined:() => draft('understand', [card.id])} onGenerate={local?undefined:() => draft('image', [card.id])} onUseSelection={() => content.update(card.id, { sourceIds: [...new Set([...content.selected.filter(id => id !== card.id), ...(interfaceMode ? ['interface-preview'] : [])])] })} onReveal={reveal} />}
        </fieldset>
      </CanvasCard>)}
      {wire && <svg className="canvas-wire" aria-hidden="true"><path d={`M ${wire.start.x} ${wire.start.y} C ${wire.start.x - Math.max(48, Math.abs(wire.at.x - wire.start.x) * 0.5)} ${wire.start.y}, ${wire.at.x + Math.max(48, Math.abs(wire.at.x - wire.start.x) * 0.5)} ${wire.at.y}, ${wire.at.x} ${wire.at.y}`} /><circle cx={wire.at.x} cy={wire.at.y} r="4" /></svg>}
    </div>
    <CanvasConnections world={world} nodes={connectionNodes} connections={connections} anchors={layout.anchors} viewport={layout.viewport} style={layout.links} zh={zh} onChange={changeAnchor} />
    <div className="canvas-ports">{portCards.map(card => {
      const at = point(card.id), size = contentSize(card);
      return <button key={card.id} type="button" className={`canvas-port${hoveredPort === card.id ? ' is-visible' : ''}`} data-canvas-port={card.id} aria-label={`${zh ? '从图片生成' : 'Generate from image'} · ${card.title}`} title={local ? '拖出连线，连接模型参考' : zh ? `按住拖出连线，选择生成文字 / 图片${interfaceMode ? '' : ' / 模型'}` : `Drag out a line to generate text / image${interfaceMode ? '' : ' / model'}`} style={{ left: layout.viewport.x + at.x * layout.viewport.zoom, top: layout.viewport.y + (at.y + size.height / 2) * layout.viewport.zoom }} onPointerDown={event => startWire(event, card.id)} />;
    })}</div>
    {interfaceMode && menu && <CanvasRadialMenu key={menu.key} point={menu.point} categories={categories} zh={zh} onSelect={selectMenu} onClose={closeMenu} />}
    {wireMenu && <fieldset className="canvas-wire-menu" data-canvas-wire-menu
      aria-label={zh ? '从图片生成' : 'Generate from image'}
      style={{
        left: 'clamp(8px, ' + wireMenu.point.x + 'px, 100% - 180px)',
        top: 'clamp(8px, ' + wireMenu.point.y + 'px, 100% - 140px)',
      }}>
      {!local&&<><button type="button" onClick={() => selectWireMenu('text')}><FileText size={13} />{zh ? '生成文字' : 'Generate text'}</button>
      <button type="button" onClick={() => selectWireMenu('image')}><Sparkles size={13} />{zh ? '生成图片' : 'Generate image'}</button></>}
      {primitiveDoc && !originalView && !readOnly && <button onClick={() => {linkImage(wireMenu.sourceId, Boolean(layout.primitiveImageIds?.includes(wireMenu.sourceId))); setWireMenu(null);}}><Cuboid size={13}/>{layout.primitiveImageIds?.includes(wireMenu.sourceId) ? '断开模型参考' : '连接到模型卡'}</button>}
      {!local && !interfaceMode && <button type="button" onClick={() => selectWireMenu('model')}><Cuboid size={13} />{zh ? '生成模型' : 'Generate model'}</button>}
    </fieldset>}
    {!local && generatePrimitives && <PrimitiveGenerator ai={local ? undefined : canvasAI} key={primitiveKey} sources={primitiveSources} language={language}
      initialReferences={visibleCards.flatMap<ModelingReference>(card => {
        if (!content.selected.includes(card.id)) return [];
        return card.imageUrl ? [{ id: card.id, name: card.title, kind: 'image', imageUrl: card.imageUrl, intent: 'all' }]
          : card.frames?.map((frame, i) => ({ ...frame, id: card.id + ':' + i })) ?? [];
      })}
      onClose={() => setGeneratePrimitives(false)} onAccept={async project => {
      if (readOnly) { await onOpenPrimitiveCopy({project}); return; }
      await primitives.attach({project});
      for (const card of visibleCards) if (card.imageUrl && content.selected.includes(card.id)) linkImage(card.id);
      setEditingProject(project.id); frameModelCard();
    }}/>}
    {!local && primitives.error && <div className="canvas-error-banner" role="alert">{primitives.error}<button onClick={primitives.reload}>重试</button></div>}
    {content.error && <div className="canvas-error-banner" role="alert">{content.error}<button type="button" onClick={() => content.setError('')} aria-label={zh ? '关闭提示' : 'Dismiss'}>×</button></div>}
    {(!emptyCanvas || storageError) && <output className="canvas-help">{storageError ? zh ? '画布布局暂未保存，本次仍可使用' : 'Layout could not be saved' : interfaceMode ? zh ? '中键：圆环菜单 · 悬停图片左缘拉线生成 · 拖动空白平移 · 滚轮缩放' : 'Middle click: creative menu · Hover an image edge to generate · Drag background to pan · Scroll to zoom' : local ? '拖动素材或模型卡 · 从图片左缘连线到模型 · 滚轮缩放' : editingCard ? zh ? '编辑卡片中 · 点击空白处或 Esc 返回移动' : 'Editing card · Click background or Esc to return to moving' : zh ? '拖动卡片移动 · 单击编辑 · 悬停图片左缘拉线生成 · 空白处平移' : 'Drag cards to move · Click to edit · Hover an image edge to generate · Drag background to pan'}</output>}
    <div className="canvas-zoom"><button aria-label={zh ? '缩小画布' : 'Zoom out'} onClick={() => zoom(1 / 1.2)}><Minus size={13} /></button><span>{Math.round(layout.viewport.zoom * 100)}%</span><button aria-label={zh ? '放大画布' : 'Zoom in'} onClick={() => zoom(1.2)}><Plus size={13} /></button></div>
    {videoFiles[0] && <VideoReferencePicker key={`${videoFiles[0].file.name}-${videoFiles[0].file.lastModified}`} file={videoFiles[0].file} capacity={16} language={language} onConfirm={importFrames} onCancel={() => setVideoFiles(files => files.slice(1))} />}
  </div>;
}
