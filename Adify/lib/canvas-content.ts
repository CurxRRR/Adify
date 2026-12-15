import type { InterfaceSettings, InterfaceTaskType } from './interface-design';

export type CanvasContent = {
  id: string; kind: 'image' | 'video' | 'text'; title: string;
  prompt: string; text?: string; imageUrl?: string;
  frames?: DesktopModelingReference[];
  sourceIds: string[]; operation?: 'text' | 'image' | 'understand' | 'model';
  modelTarget?: 'brep' | 'blender' | 'rhino';
  model?: string; createdAt: string;
  imageDimensions?: { width: number; height: number };
  displayWidth?: number;
  templateRole?: 'preview' | 'elements' | 'layout' | 'purpose' | 'style';
  interfaceSettings?: InterfaceSettings;
  interfaceSnapshot?: InterfaceSettings;
  interfaceTask?: InterfaceTaskType;
  interfaceWorkflowVersion?: 1;
};
export const MAX_CANVAS_CARDS = 60;

export function imageFileName(card: Pick<CanvasContent, 'id' | 'title' | 'imageUrl' | 'operation'>, title = card.title) {
  const extension = card.imageUrl?.startsWith('data:image/jpeg') ? 'jpg' : card.imageUrl?.startsWith('data:image/webp') ? 'webp' : 'png';
  const fallback = `Adify-${card.id.slice(0, 8)}`;
  const clean = title.replace(/\p{Cc}/gu, '_');
  const name = (card.operation === 'image' && ['图像生成', 'Image generation'].includes(clean) ? fallback : clean).trim().replace(/[<>:"/\\|?*]/g, '_').replace(/\.(png|jpe?g|webp)$/i, '').replace(/[. ]+$/, '').slice(0, 115);
  return `${name || fallback}.${extension}`;
}

export function canvasImageSize(card: CanvasContent) {
  const dimensions = card.imageDimensions;
  const valid = dimensions && Number.isFinite(dimensions.width) && Number.isFinite(dimensions.height) && dimensions.width > 0 && dimensions.height > 0;
  const ratio = valid ? dimensions.width / dimensions.height : 1;
  const initialWidth = valid ? Math.min(dimensions.width, 410, 410 * ratio) : 410;
  const width = Number.isFinite(card.displayWidth) ? Math.max(160, Math.min(960, card.displayWidth!)) : initialWidth;
  return { width, height: width / ratio };
}

export function readCanvasContent(value: unknown): CanvasContent[] {
  if (!Array.isArray(value)) return [];
  return value.filter((card): card is CanvasContent => card && typeof card.id === 'string' && card.id.length < 100 &&
    ['text', 'image', 'video'].includes(card.kind) && typeof card.title === 'string' && typeof card.prompt === 'string' &&
    Array.isArray(card.sourceIds) && card.sourceIds.every((id: unknown) => typeof id === 'string') &&
    (!card.imageUrl || /^data:image\/(png|jpeg|webp);base64,/.test(card.imageUrl)) &&
    (!card.frames || (Array.isArray(card.frames) && card.frames.length <= 16 && card.frames.every((frame: DesktopModelingReference) => frame?.kind === 'video_frame' && /^data:image\/(png|jpeg|webp);base64,/.test(frame.imageUrl))))
  // A full legacy UI canvas gains one card when its preview becomes a specification panel.
  ).slice(0, MAX_CANVAS_CARDS + (value.some(card => card?.templateRole === 'preview' && card?.interfaceSettings?.version === 2) ? 1 : 0));
}

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return database ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('adify-canvas', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('documents');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(new Error('无法打开画布存储 / Canvas storage unavailable')); };
  });
}

export async function loadCanvasContent(sessionId: string): Promise<CanvasContent[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('documents', 'readonly').objectStore('documents').get(sessionId);
    request.onsuccess = () => resolve(readCanvasContent(request.result));
    request.onerror = () => reject(new Error('无法读取画布 / Cannot load canvas'));
  });
}

export async function saveCanvasContent(sessionId: string, cards: CanvasContent[]) {
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('documents', 'readwrite');
    transaction.objectStore('documents').put(cards, sessionId);
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(new Error('画布内容未保存，请检查磁盘空间 / Canvas content could not be saved'));
  });
}

async function bridge<T>(route: string, input?: unknown): Promise<T> {
  const response = await fetch(`http://127.0.0.1:8765/api/canvas/${route}`, input === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'Canvas request failed');
  return result;
}
export const getCanvasCapabilities = () => window.modelingDesktop?.getCanvasCapabilities() ?? bridge<CanvasCapabilities>('capabilities');
export const generateCanvas = (input: CanvasGenerationInput) => window.modelingDesktop?.generateCanvas(input) ?? bridge<CanvasGenerationResult>('generate', input);
export const cancelCanvas = (requestId: string) => window.modelingDesktop?.cancelCanvas(requestId) ?? bridge<{ cancelled: boolean }>('cancel', { requestId });

const JOBS_API = 'http://127.0.0.1:8765/api/jobs';
export const getCanvasJobs = (query: { requestId: string; afterSequence?: number }): Promise<{ jobs: DesktopJob[] }> =>
  window.modelingDesktop?.getJobs(query) ?? fetch(`${JOBS_API}?requestId=${encodeURIComponent(query.requestId)}&afterSequence=${Number(query.afterSequence) || 0}`, { signal: AbortSignal.timeout(5000) }).then(response => response.json()) as Promise<{ jobs: DesktopJob[] }>;
export const cancelCanvasJob = (id: string): Promise<{ cancelled: boolean }> =>
  window.modelingDesktop?.cancelJob(id) ?? fetch(`${JOBS_API}/${encodeURIComponent(id)}/cancel`, { method: 'POST', signal: AbortSignal.timeout(5000) }).then(response => response.json()) as Promise<{ cancelled: boolean }>;
