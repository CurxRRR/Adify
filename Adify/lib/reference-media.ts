import { frameFeatures, sampleTimes, type FrameFeatures } from './video-selection';

export type ModelingReference = {
  id: string; name: string; kind: 'image' | 'video_frame';
  intent: 'all' | 'form' | 'material' | 'motion'; imageUrl: string; timeSeconds?: number;
};
export const MAX_MODELING_REFERENCES = 16;
export const MAX_REFERENCE_TOTAL_BYTES = 16 * 1024 * 1024;
export const referenceBytes = (reference: ModelingReference) => {
  const base64 = reference.imageUrl.split(',')[1] || '';
  return base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
};

function mediaReady(element: HTMLImageElement | HTMLVideoElement, event: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer); element.removeEventListener(event, ready); element.removeEventListener('error', failed);
      signal?.removeEventListener('abort', aborted);
    };
    const ready = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('无法读取参考媒体 / Unable to decode media')); };
    const aborted = () => { cleanup(); reject(new DOMException('Cancelled', 'AbortError')); };
    const timer = setTimeout(failed, 15000);
    element.addEventListener(event, ready, { once: true }); element.addEventListener('error', failed, { once: true });
    signal?.addEventListener('abort', aborted, { once: true });
    if (signal?.aborted) aborted();
  });
}

export function referenceFrameDataUrl(source: CanvasImageSource, width: number, height: number, longest = 1280) {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法处理参考图像');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  let imageUrl = canvas.toDataURL('image/jpeg', 0.82);
  if (imageUrl.length > 2_700_000) imageUrl = canvas.toDataURL('image/jpeg', 0.65);
  if (imageUrl.length > 2_700_000) throw new Error('参考图像压缩后仍超过 2 MB');
  return imageUrl;
}

export async function imageReference(file: File): Promise<ModelingReference> {
  if (file.size > 12 * 1024 * 1024) throw new Error(`图片 ${file.name} 超过 12 MB`);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    const loaded = mediaReady(image, 'load'); image.src = url; await loaded;
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(`图片 ${file.name} 无法解码`);
    return { id: crypto.randomUUID(), name: file.name, kind: 'image', intent: 'all', imageUrl: referenceFrameDataUrl(image, image.naturalWidth, image.naturalHeight) };
  } finally { URL.revokeObjectURL(url); }
}

export type VideoCandidate = FrameFeatures & { thumbnail: string };
export async function openReferenceVideo(file: File, signal: AbortSignal) {
  if (file.size > 80 * 1024 * 1024) throw new Error(`视频 ${file.name} 超过 80 MB`);
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto'; video.muted = true;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true; video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
  };
  signal.addEventListener('abort', dispose, { once: true });
  try {
    const loaded = mediaReady(video, 'loadedmetadata', signal); video.src = url; await loaded;
    if (video.readyState < 2) await mediaReady(video, 'loadeddata', signal);
    // Some screen-recorded WebM files omit duration metadata; seeking discovers it.
    if (video.duration === Infinity) {
      const ended = mediaReady(video, 'seeked', signal);
      video.currentTime = 1e10;
      await ended;
    }
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth || !video.videoHeight) throw new Error('视频无法解码 / Video cannot be decoded');
    const seek = async (time: number) => {
      signal.throwIfAborted();
      const target = Math.max(0, Math.min(time, Math.max(0, duration - 0.01)));
      if (Math.abs(video.currentTime - target) > 0.0001) {
        const ready = mediaReady(video, 'seeked', signal); video.currentTime = target; await ready;
      }
      signal.throwIfAborted();
      return video.currentTime;
    };
    const candidate = async (time: number): Promise<VideoCandidate> => {
      const actual = await seek(time);
      const canvas = document.createElement('canvas'); canvas.width = 96; canvas.height = 72;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('无法处理视频帧');
      ctx.drawImage(video, 0, 0, 96, 72);
      return { time: actual, ...frameFeatures(ctx.getImageData(0, 0, 96, 72).data, 96, 72),
        thumbnail: referenceFrameDataUrl(video, video.videoWidth, video.videoHeight, 240) };
    };
    return {
      url, duration, candidate,
      scan: async (progress: (value: number) => void) => {
        const frames: VideoCandidate[] = [], times = sampleTimes(duration);
        for (const time of times) { frames.push(await candidate(time)); progress(frames.length / times.length); }
        return frames;
      },
      reference: async (time: number, intent: ModelingReference['intent']): Promise<ModelingReference> => {
        const actual = await seek(time);
        return { id: crypto.randomUUID(), name: file.name, kind: 'video_frame', intent,
          timeSeconds: Math.round(actual * 100) / 100,
          imageUrl: referenceFrameDataUrl(video, video.videoWidth, video.videoHeight) };
      },
      dispose: () => { signal.removeEventListener('abort', dispose); dispose(); },
    };
  } catch (error) { signal.removeEventListener('abort', dispose); dispose(); throw error; }
}
