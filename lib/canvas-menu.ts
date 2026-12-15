type Point = { x: number; y: number };
type Size = { width: number; height: number };

export function canvasMenuPlacement(point: Point, bounds: Size) {
  const margin = 12, gap = 12;
  const size = Math.max(1, Math.min(280, bounds.width - margin * 2, bounds.height - margin * 2));
  const clamp = (value: number, limit: number) => Math.max(margin, Math.min(value, limit - margin));
  const ring = { x: clamp(point.x - size / 2, bounds.width - size), y: clamp(point.y - size / 2, bounds.height - size), size };
  const width = Math.max(1, Math.min(268, bounds.width - margin * 2));
  const height = Math.max(1, Math.min(388, bounds.height - margin * 2));
  if (bounds.width >= size + gap + width + margin * 2 && ring.x + size + gap + width > bounds.width - margin && ring.x - gap - width < margin) {
    const forRight = bounds.width - margin - width - gap - size;
    const forLeft = margin + width + gap;
    ring.x = Math.abs(ring.x - forRight) <= Math.abs(ring.x - forLeft) ? forRight : forLeft;
  }
  const right = ring.x + size + gap, left = ring.x - gap - width;
  const overlay = right + width > bounds.width - margin && left < margin;
  const x = right + width <= bounds.width - margin ? right : left >= margin ? left : clamp(point.x - width / 2, bounds.width - width);
  return { ring, list: { x, y: clamp(point.y - height / 2, bounds.height - height), width, height }, overlay };
}

export function canvasMenuSector(index: number, count: number) {
  const angle = (index * 360 / count - 90) * Math.PI / 180;
  const half = (180 / count - 2) * Math.PI / 180;
  const point = (radius: number, at: number) => `${(140 + Math.cos(at) * radius).toFixed(3)},${(140 + Math.sin(at) * radius).toFixed(3)}`;
  return { path: `M${point(134, angle - half)} A134,134 0 0 1 ${point(134, angle + half)} L${point(62, angle + half)} A62,62 0 0 0 ${point(62, angle - half)} Z`, label: { x: 140 + Math.cos(angle) * 97, y: 140 + Math.sin(angle) * 97 } };
}
