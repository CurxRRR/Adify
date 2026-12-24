export type CanvasPoint = { x: number; y: number };
export type CanvasViewport = CanvasPoint & { zoom: number };
export type ModelCardSize = { width: number; height: number };
export type CanvasSide = 'top' | 'right' | 'bottom' | 'left';
export type CanvasAnchor = { side: CanvasSide; offset: number };
export type ConnectionAnchors = Record<string, { source?: CanvasAnchor; target?: CanvasAnchor }>;
export type CanvasRect = CanvasPoint & ModelCardSize;
export type CanvasLayout = { positions: Record<string, CanvasPoint>; viewport: CanvasViewport; links: 'straight' | 'elbow' | 'hidden'; modelSize: ModelCardSize; spatialSize: ModelCardSize; anchors: ConnectionAnchors; primitiveImageIds?: string[] };
export const DEFAULT_MODEL_SIZE: ModelCardSize = { width: 600, height: 380 };
export const DEFAULT_SPATIAL_SIZE: ModelCardSize = { width: 640, height: 430 };
export const modelCardSize = (width: number, height: number): ModelCardSize => ({ width: Math.max(420, Math.min(1400, width)), height: Math.max(280, Math.min(1000, height)) });
export const spatialCardSize = (width: number, height: number): ModelCardSize => ({ width: Math.max(520, Math.min(1400, width)), height: Math.max(300, Math.min(1000, height)) });
export const DEFAULT_CANVAS: CanvasLayout = { positions: {}, viewport: { x: 40, y: 80, zoom: 0.85 }, links: 'straight', modelSize: DEFAULT_MODEL_SIZE, spatialSize: DEFAULT_SPATIAL_SIZE, anchors: {} };
export const clampZoom = (zoom: number) => Math.max(0.25, Math.min(2, zoom));

export function anchorPoint(rect: CanvasRect, anchor: CanvasAnchor): CanvasPoint {
  return { x: rect.x + (anchor.side === 'left' ? 0 : anchor.side === 'right' ? rect.width : rect.width * anchor.offset), y: rect.y + (anchor.side === 'top' ? 0 : anchor.side === 'bottom' ? rect.height : rect.height * anchor.offset) };
}

export function nearestAnchor(point: CanvasPoint, rect: CanvasRect): CanvasAnchor {
  const x = Math.max(0, Math.min(rect.width, point.x - rect.x));
  const y = Math.max(0, Math.min(rect.height, point.y - rect.y));
  const edges: [CanvasSide, number, number][] = [['top', y, x / Math.max(rect.width, 1)], ['right', rect.width - x, y / Math.max(rect.height, 1)], ['bottom', rect.height - y, x / Math.max(rect.width, 1)], ['left', x, y / Math.max(rect.height, 1)]];
  const [side, , offset] = edges.reduce((nearest, edge) => edge[1] < nearest[1] ? edge : nearest);
  return { side, offset: Math.round(offset * 1000) / 1000 };
}

export function connectionPath(start: CanvasPoint, end: CanvasPoint, from: CanvasSide, to: CanvasSide, style: 'straight' | 'elbow'): string {
  if (style === 'straight') return `M${start.x},${start.y} L${end.x},${end.y}`;
  const normals = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
  const a = { x: start.x + normals[from].x * 20, y: start.y + normals[from].y * 20 };
  const b = { x: end.x + normals[to].x * 20, y: end.y + normals[to].y * 20 };
  const horizontalFrom = from === 'left' || from === 'right', horizontalTo = to === 'left' || to === 'right';
  const middleX = from === to ? from === 'right' ? Math.max(a.x, b.x) : Math.min(a.x, b.x) : (a.x + b.x) / 2;
  const middleY = from === to ? from === 'bottom' ? Math.max(a.y, b.y) : Math.min(a.y, b.y) : (a.y + b.y) / 2;
  const route = horizontalFrom && horizontalTo ? `H${middleX} V${b.y} H${b.x}` : !horizontalFrom && !horizontalTo ? `V${middleY} H${b.x} V${b.y}` : horizontalFrom ? `H${b.x} V${b.y}` : `V${b.y} H${b.x}`;
  return `M${start.x},${start.y} L${a.x},${a.y} ${route} L${end.x},${end.y}`;
}

export function zoomAt(view: CanvasViewport, point: CanvasPoint, zoom: number): CanvasViewport {
  const next = clampZoom(zoom);
  return { x: point.x - (point.x - view.x) * next / view.zoom, y: point.y - (point.y - view.y) * next / view.zoom, zoom: next };
}

export function readCanvasLayout(raw: string | null): CanvasLayout {
  try {
    const value = JSON.parse(raw || 'null');
    const validPoint = (point: CanvasPoint) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && Math.abs(point.x) < 1e6 && Math.abs(point.y) < 1e6;
    if (!value || !validPoint(value.viewport) || !Number.isFinite(value.viewport.zoom)) return DEFAULT_CANVAS;
    const anchors: ConnectionAnchors = {};
    for (const [key, pair] of Object.entries(value.anchors || {}).slice(0, 1000)) {
      if (key.length > 240 || ['__proto__', 'constructor', 'prototype'].includes(key) || !pair || typeof pair !== 'object') continue;
      for (const endpoint of ['source', 'target'] as const) {
        const anchor = (pair as Record<string, CanvasAnchor>)[endpoint];
        if (anchor && ['top', 'right', 'bottom', 'left'].includes(anchor.side) && Number.isFinite(anchor.offset)) {
          (anchors[key] ||= {})[endpoint] = { side: anchor.side, offset: Math.max(0, Math.min(1, anchor.offset)) };
        }
      }
    }
    return {
      positions: Object.fromEntries(Object.entries(value.positions || {}).filter(([key, point]) => key.length < 100 && validPoint(point as CanvasPoint)).slice(0, 100)) as Record<string, CanvasPoint>,
      viewport: { ...value.viewport, zoom: clampZoom(value.viewport.zoom) },
      links: ['straight', 'elbow', 'hidden'].includes(value.links) ? value.links : 'straight',
      modelSize: Number.isFinite(value.modelSize?.width) && Number.isFinite(value.modelSize?.height) ? modelCardSize(value.modelSize.width, value.modelSize.height) : DEFAULT_MODEL_SIZE,
      spatialSize: Number.isFinite(value.spatialSize?.width) && Number.isFinite(value.spatialSize?.height) ? spatialCardSize(value.spatialSize.width, value.spatialSize.height) : DEFAULT_SPATIAL_SIZE,
      anchors,
      ...(Array.isArray(value.primitiveImageIds) ? { primitiveImageIds: [...new Set<string>(value.primitiveImageIds.filter((v:unknown) => typeof v === 'string'))] } : {}),
    };
  } catch { return DEFAULT_CANVAS; }
}
