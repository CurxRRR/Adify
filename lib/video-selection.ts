export type FrameFeatures = { time: number; signature: number[]; sharpness: number; exposure: number };
export type SelectionMode = 'form' | 'motion';

export function sampleTimes(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Invalid video duration');
  const count = Math.min(120, Math.max(2, Math.ceil(Math.min(duration * 12, Math.max(32, duration * 2)))));
  const end = Math.max(0, duration - Math.min(0.04, duration / 4));
  return Array.from({ length: count }, (_, i) => end * i / (count - 1));
}

// Spatial RGB and edge descriptors retain composition and small pose changes.
export function frameFeatures(rgba: Uint8ClampedArray, width: number, height: number) {
  const gray = new Float64Array(width * height);
  let exposure = 0;
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255;
    exposure += gray[i];
  }
  let sharpness = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    const laplacian = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
    sharpness += laplacian * laplacian;
  }
  const signature: number[] = [];
  for (let by = 0; by < 12; by++) for (let bx = 0; bx < 16; bx++) {
    let r = 0, g = 0, b = 0, edge = 0, n = 0;
    for (let y = Math.floor(by * height / 12); y < Math.floor((by + 1) * height / 12); y++) {
      for (let x = Math.floor(bx * width / 16); x < Math.floor((bx + 1) * width / 16); x++) {
        const i = y * width + x;
        r += rgba[i * 4] / 255; g += rgba[i * 4 + 1] / 255; b += rgba[i * 4 + 2] / 255;
        if (x > 0) edge += Math.abs(gray[i] - gray[i - 1]);
        if (y > 0) edge += Math.abs(gray[i] - gray[i - width]);
        n++;
      }
    }
    signature.push(r / n, g / n, b / n, edge / n);
  }
  return { signature, sharpness: sharpness / Math.max(1, (width - 2) * (height - 2)), exposure: exposure / gray.length };
}

export function frameDistance(a: FrameFeatures, b: FrameFeatures) {
  let total = 0;
  for (let i = 0; i < a.signature.length; i++) total += (a.signature[i] - b.signature[i]) ** 2;
  return Math.sqrt(total / a.signature.length);
}

export function selectFrames<T extends FrameFeatures>(frames: T[], limit: number, mode: SelectionMode = 'form'): T[] {
  if (!frames.length || limit <= 0) return [];
  const ordered = [...frames].sort((a, b) => a.time - b.time);
  const sharp = ordered.map(f => f.sharpness).sort((a, b) => a - b);
  const referenceSharpness = sharp[Math.floor((sharp.length - 1) * 0.75)];
  const filtered = ordered.filter(f => f.exposure > 0.025 && f.exposure < 0.975 &&
    f.sharpness >= Math.min(referenceSharpness * 0.22, 0.006));
  // An entirely static/dark clip still offers one frame for the user to review.
  const usable = filtered.length ? filtered : [ordered.reduce((a, b) => a.sharpness >= b.sharpness ? a : b)];
  const maxSharpness = Math.max(...usable.map(f => f.sharpness), 0.000001);
  const quality = (frame: T) => Math.min(1, frame.sharpness / maxSharpness);
  const movement = new Map(ordered.map((f, i) => [f, Math.max(
    i ? frameDistance(f, ordered[i - 1]) : 0,
    i + 1 < ordered.length ? frameDistance(f, ordered[i + 1]) : 0,
  )]));
  const chosen: T[] = [usable.reduce((a, b) => quality(a) >= quality(b) ? a : b)];
  const span = Math.max(ordered.at(-1)!.time - ordered[0].time, 0.01);
  while (chosen.length < limit) {
    let best: T | undefined, bestScore = -1;
    for (const candidate of usable) {
      if (chosen.includes(candidate)) continue;
      const distance = Math.min(...chosen.map(f => frameDistance(candidate, f)));
      if (distance < (mode === 'motion' ? 0.018 : 0.035)) continue;
      const timeGap = Math.min(...chosen.map(f => Math.abs(f.time - candidate.time))) / span;
      const score = distance * (mode === 'form' ? 0.8 : 0.6) + timeGap * 0.18 + quality(candidate) * 0.04 +
        (mode === 'motion' ? (movement.get(candidate) || 0) * 0.3 : 0);
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen.sort((a, b) => a.time - b.time);
}
