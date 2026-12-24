import { Vector3 } from 'three';
import {
  lengthText,
  num,
  type Frame,
  type StudyOverlay,
} from '@/lib/design-study';
import type { Vec3 } from '@/lib/primitive-model';

type P = { x: number; y: number };
const add = (a: P, b: P, s = 1) => ({ x: a.x + b.x * s, y: a.y + b.y * s });
const between = (a: P, b: P, t = 0.5) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const pathLength = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
const lime = '#d5f653',
  blue = '#62dbf8',
  orange = '#ffbc72';
const corners = (frame: Frame) =>
  Array.from(
    { length: 8 },
    (_, k) =>
      new Vector3(
        ...(frame.min.map((v, i) => (k & (1 << i) ? frame.max[i] : v)) as Vec3),
      ),
  );

/** Drawn in viewport units, after every orbit/zoom and again for a high-DPI export. */
export function paintStudy(
  ctx: CanvasRenderingContext2D,
  view: StudyOverlay,
  project: (v: Vector3) => P,
  w: number,
  h: number,
) {
  if (w < 40 || h < 30) return;
  ctx.save();
  const thin = Math.min(w, h) < 380;
  const size = thin ? 10 : 12;
  ctx.font = '600 ' + size + 'px "Segoe UI","Microsoft YaHei UI",sans-serif';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const taken: { x: number; y: number; a: number }[] = [];
  function line(pts: P[], color: string, weight = 1.2, dash: number[] = []) {
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.setLineDash(dash);
    ctx.lineWidth = weight + 0.95;
    ctx.strokeStyle = 'rgba(0,0,0,.4)';
    ctx.stroke();
    ctx.lineWidth = weight;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function dot(p: P, c: string, r = 3) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#101414';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = c;
    ctx.fill();
  }
  function label(name: string, aim: P, c: string, source?: P) {
    const width = Math.min(w - 10, ctx.measureText(name).width + 14),
      height = size + 10;
    const x = Math.min(w - width / 2 - 5, Math.max(width / 2 + 5, aim.x));
    const minY = h > 225 ? 57 : height / 2 + 5,
      maxY = Math.max(minY, h - (h > 180 ? 35 : height / 2 + 4));
    const clamp = (v: number) => Math.max(minY, Math.min(maxY, v));
    let y = clamp(aim.y);
    for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const t = clamp(aim.y + d * (height + 4));
      if (
        !taken.some(
          (p) =>
            Math.abs(p.y - t) < height + 2 &&
            Math.abs(p.x - x) < (width + p.a) / 2 + 4,
        )
      ) {
        y = t;
        break;
      }
    }
    taken.push({ x, y, a: width });
    if (source && pathLength(source, { x, y }) > 9)
      line([source, { x, y }], c, 1);
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - height / 2, width, height, 4);
    ctx.fillStyle = '#0a1215f5';
    ctx.fill();
    ctx.strokeStyle = c;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = c;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, x, y + 0.25, width - 8);
  }
  function frameLines(f: Frame, c: string, dash: number[], fill = false) {
    const vs = corners(f).map(project);
    if (fill) {
      ctx.fillStyle = c + '0c';
      for (const index of [
        [0, 1, 3, 2],
        [4, 5, 7, 6],
        [2, 3, 7, 6],
      ]) {
        ctx.beginPath();
        for (const i of index) ctx.lineTo(vs[i].x, vs[i].y);
        ctx.closePath();
        ctx.fill();
      }
    }
    for (let k = 0; k < 8; k++)
      for (const m of [1, 2, 4])
        if (!(k & m)) line([vs[k], vs[k + m]], c, 1, dash);
  }
  if (view.clearance) frameLines(view.clearance, blue, [5, 4], true);
  if (view.crate) frameLines(view.crate, orange, [], true);
  if (view.frame) {
    const f = view.frame,
      vs = corners(f).map(project),
      center = project(new Vector3(...f.center));
    const tint = view.crate ? orange : view.clearance ? blue : lime;
    if (!view.crate && !view.clearance) frameLines(f, '#cbecfc4d', [3, 6]);
    for (const i of [0, 1, 2]) {
      const m = 1 << i;
      const length = pathLength(vs[0], vs[m]);
      const direction = {
        x: (vs[m].x - vs[0].x) / (length || 1),
        y: (vs[m].y - vs[0].y) / (length || 1),
      };
      const outward = { x: -direction.y, y: direction.x };
      const want = [
        { x: 0, y: 1 },
        { x: -1, y: 0 },
        { x: 1, y: -0.45 },
      ][i];
      let best = -Infinity,
        k = 0,
        sign = 1;
      for (let j = 0; j < 8; j++) {
        if (j & m) continue;
        const mid = between(vs[j], vs[j + m]);
        const offset =
          (mid.x - center.x) * outward.x + (mid.y - center.y) * outward.y;
        const s = offset < 0 ? -1 : 1;
        const score =
          Math.abs(offset) +
          0.27 * Math.min(w, h) * s * (want.x * outward.x + want.y * outward.y);
        if (score > best) {
          best = score;
          k = j;
          sign = s;
        }
      }
      const n = { x: outward.x * sign, y: outward.y * sign };
      const a = vs[k],
        b = vs[k + m],
        p = add(a, n, thin ? 13 : 22),
        q = add(b, n, thin ? 13 : 22);
      const labelText =
        ['X', 'Y', 'Z'][i] + '  ' + lengthText(f.size[i], view.mm);
      if (length < 7) {
        dot(a, tint);
        label(labelText, add(a, want, thin ? 32 : 68), tint, a);
        continue;
      }
      for (const [start, end] of [
        [a, p],
        [b, q],
      ]) {
        line([start, add(end, n, 5)], tint + 'b5', 0.95);
        line(
          [
            add(add(end, direction, -3.5), n, 3.5),
            add(add(end, direction, 3.5), n, -3.5),
          ],
          tint,
          1.6,
        );
      }
      line([p, q], tint, 1.15);
      const mid = between(p, q);
      const pos = length < 90 ? add(mid, n, thin ? 23 : 40) : mid;
      label(labelText, pos, tint, mid);
    }
  }
  if (view.circle) {
    const m = view.circle,
      c = new Vector3(...m.center),
      p = project(c);
    const u = new Vector3(...m.start),
      v = new Vector3(...m.tangent);
    const at = (t: number) =>
      project(
        c
          .clone()
          .addScaledVector(u, Math.cos(t) * m.radius)
          .addScaledVector(v, Math.sin(t) * m.radius),
      );
    const arc = Array.from({ length: 65 }, (_, i) => at((i * m.radians) / 64));
    if (!m.estimate)
      line(
        Array.from({ length: 97 }, (_, i) => at((2 * Math.PI * i) / 96)),
        blue + 'a9',
        1,
        [4, 4],
      );
    line([arc[0], p, arc[64]], blue, 1, [5, 3]);
    line(arc, blue, 2.8);
    for (const q of [p, arc[0], arc[64]]) dot(q, blue);
    label(
      (m.estimate ? 'R ≈ ' : 'R  ') + lengthText(m.radius, view.mm),
      add(p, { x: -1, y: -0.35 }, thin ? 62 : 96),
      blue,
      between(p, arc[0]),
    );
    label(
      num(m.radians) + ' rad',
      add(arc[32], { x: 1, y: -0.42 }, thin ? 58 : 96),
      blue,
      arc[32],
    );
  }
  if (view.feature) {
    const f = view.feature,
      a = project(new Vector3(...f.from)),
      b = project(new Vector3(...f.to));
    const mid = between(a, b);
    line([a, b], blue, 2, [5, 3]);
    dot(a, blue, 4);
    dot(b, blue, 4);
    label(
      f.title + '  ' + lengthText(f.distance, view.mm),
      add(mid, { x: mid.x > w * 0.6 ? -1 : 1, y: -0.53 }, thin ? 63 : 102),
      blue,
      mid,
    );
  }
  if (view.angle) {
    const m = view.angle,
      c = new Vector3(...m.origin),
      u = new Vector3(...m.first),
      f = new Vector3(...m.next);
    const p = project(c),
      a = project(c.clone().add(u)),
      b = project(c.clone().add(f));
    const radius = Math.min(u.length(), f.length()) * 0.69;
    const cross = u.clone().cross(f);
    if (cross.length() < 1e-8)
      cross
        .copy(u)
        .cross(
          Math.abs(u.x) > Math.abs(u.y)
            ? new Vector3(0, 1, 0)
            : new Vector3(1, 0, 0),
        );
    cross.normalize();
    u.normalize();
    const at = (a: number, scale = 1) =>
      project(
        c
          .clone()
          .addScaledVector(u.clone().applyAxisAngle(cross, a), radius * scale),
      );
    if (m.count) {
      const pts = Array.from({ length: 97 }, (_, i) =>
        at((i * Math.PI * 2) / 96, 1 / 0.69),
      );
      line(pts, orange + 'a5', 1, [4, 5]);
      for (let i = 0; i < m.count; i++)
        dot(at(i * m.radians, 1 / 0.69), orange, 2.6);
    }
    line([a, p, b], orange, 1.45);
    const arc = Array.from({ length: 41 }, (_, i) => at((m.radians * i) / 40));
    line(arc, orange, 2.6);
    for (const q of [a, p, b]) dot(q, orange);
    const middle = arc[20];
    label(
      num((m.radians * 180) / Math.PI) + '°',
      add(middle, { x: 1, y: -0.6 }, thin ? 51 : 83),
      orange,
      middle,
    );
  }
  if (view.legend) label(view.legend, { x: w / 2, y: h - 49 }, lime);
  ctx.restore();
}
