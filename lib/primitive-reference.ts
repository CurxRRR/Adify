import type { Part, PrimitiveKind, Vec3 } from './primitive-model';

export type ReferenceFeatures = {
  name: string;
  thumbnail: string;
  color: string;
  aspect: number;
  silhouette: PrimitiveKind;
  orientation: 'horizontal' | 'vertical' | null;
  repeats: number;
};

const hexColor = (rgb: number[]) =>
  '#' + rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
const channels = (hex: string) =>
  [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

// Use foreground runs, not just the image dimensions: a portrait photo may contain a wide object.
export function analyzePixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const corners = [
    0,
    width - 1,
    (height - 1) * width,
    width * height - 1,
  ].filter((i) => pixels[i * 4 + 3] > 50);
  const backdrop = [0, 1, 2].map(
    (channel) =>
      corners.reduce((v, i) => v + pixels[i * 4 + channel], 0) /
      (corners.length || 1),
  );
  const mask = new Uint8Array(width * height);
  let count = 0;
  for (let i = 0; i < mask.length; i++) {
    const j = 4 * i;
    if (
      pixels[j + 3] > 50 &&
      (!corners.length ||
        Math.hypot(
          pixels[j] - backdrop[0],
          pixels[j + 1] - backdrop[1],
          pixels[j + 2] - backdrop[2],
        ) > 50)
    ) {
      mask[i] = 1;
      count++;
    }
  }
  const useMask = count > mask.length * 0.035;
  const bins = new Map<string, { count: number; sum: number[] }>();
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  const rowWidths = Array<number>(height).fill(0);
  const rowLight = Array<number>(height).fill(0),
    columnLight = Array<number>(width).fill(0),
    columnCounts = Array<number>(width).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x,
        j = i * 4;
      if (pixels[j + 3] <= 50 || (useMask && !mask[i])) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const rgb = [pixels[j], pixels[j + 1], pixels[j + 2]];
      const key = rgb.map((c) => c >> 5).join('/');
      const bin = bins.get(key) ?? { count: 0, sum: [0, 0, 0] };
      bin.count++;
      rgb.forEach((v, k) => {
        bin.sum[k] += v;
      });
      bins.set(key, bin);
      const light = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
      rowWidths[y]++;
      rowLight[y] += light;
      columnCounts[x]++;
      columnLight[x] += light;
    }
  }
  const dominant = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  if (!dominant) throw new Error('这张图没有可见像素，请换一张参考图。');
  const aspect = (right - left + 1) / (bottom - top + 1);
  const band = (fraction: number) =>
    rowWidths[Math.round(top + fraction * (bottom - top))] / (right - left + 1);
  const narrowTop = band(0.15),
    middle = band(0.5),
    lower = band(0.85);
  const silhouette: PrimitiveKind =
    narrowTop < lower * 0.6
      ? 'cone'
      : useMask && middle > Math.max(narrowTop, lower) * 1.15
        ? 'sphere'
        : 'box';
  function peaks(sums: number[], counts: number[]) {
    const signal = sums.map((v, i) => (counts[i] ? v / counts[i] : NaN));
    let last = -3,
      n = 0;
    for (let i = 2; i < signal.length - 2; i++) {
      if (
        i - last >= 3 &&
        signal[i] - signal[i - 2] > 10 &&
        signal[i] - signal[i + 2] > 10
      ) {
        n++;
        last = i;
      }
    }
    return n;
  }
  const rows = peaks(rowLight, rowWidths),
    cols = peaks(columnLight, columnCounts);
  const repeats = Math.min(8, Math.max(rows, cols));
  const orientation: ReferenceFeatures['orientation'] =
    repeats < 2 ? null : rows > cols ? 'horizontal' : 'vertical';
  return {
    color: hexColor(dominant.sum.map((v) => v / dominant.count)),
    aspect,
    silhouette,
    orientation,
    repeats,
  };
}

export async function readReference(input: File | { imageUrl:string; name:string }): Promise<ReferenceFeatures> {
  const embedded = 'imageUrl' in input;
  if (embedded ? !/^data:image\//i.test(input.imageUrl) : !input.type.startsWith('image/')) {
    throw new Error('请选择或粘贴图片。');
  }
  // Image decoding uses img-src, so a local data URL never needs connect-src.
  const url = embedded ? input.imageUrl : URL.createObjectURL(input);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(
      1,
      160 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法读取参考图像素。');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const analysis = analyzePixels(
      context.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
    );
    return {
      ...analysis,
      thumbnail: canvas.toDataURL('image/png'),
      name: input.name || '粘贴的参考图',
    };
  } finally {
    if (!embedded) URL.revokeObjectURL(url);
  }
}

export type Transfer = 'color' | 'proportion' | 'shape';
export function transferFeatures(
  part: Part,
  resolved: Part,
  features: ReferenceFeatures,
  modes: Transfer[],
  strength: number,
): Part {
  const t = Math.min(1, Math.max(0, strength));
  const blended = { ...part };
  if (modes.includes('color')) {
    const a = channels(part.color),
      b = channels(features.color);
    blended.color = hexColor(a.map((v, i) => v + (b[i] - v) * t));
  }
  if (modes.includes('proportion')) {
    const aspect = Math.max(0.125, Math.min(8, features.aspect));
    const width = resolved.size[0] * (1 - t) + resolved.size[1] * aspect * t;
    blended.size = [width, part.size[1], part.size[2]] as Vec3;
    if (part.formulas?.w) {
      const formulas = { ...part.formulas };
      delete formulas.w;
      blended.formulas = formulas;
    }
  }
  if (modes.includes('shape') && t >= 0.5) blended.kind = features.silhouette;
  return blended;
}
