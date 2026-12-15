import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CANVAS, readCanvasLayout, zoomAt, anchorPoint, nearestAnchor } from '../lib/workflow-canvas.ts';
import { canvasMenuPlacement, canvasMenuSector } from '../lib/canvas-menu.ts';

await test('radial menu and action list remain inside narrow canvases and every screen corner', () => {
  for (const bounds of [{ width: 824, height: 944 }, { width: 600, height: 500 }, { width: 300, height: 420 }, { width: 240, height: 220 }]) {
    for (const x of [0, bounds.width / 2, bounds.width]) for (const y of [0, bounds.height / 2, bounds.height]) {
      const { ring, list, overlay } = canvasMenuPlacement({ x, y }, bounds);
      for (const rect of [{ ...ring, width: ring.size, height: ring.size }, list]) {
        assert.ok(rect.x >= 12 && rect.y >= 12);
        assert.ok(rect.x + rect.width <= bounds.width - 12);
        assert.ok(rect.y + rect.height <= bounds.height - 12);
      }
      if (!overlay) assert.ok(list.x >= ring.x + ring.size + 12 || list.x + list.width + 12 <= ring.x);
    }
  }
  const sectors = Array.from({ length: 5 }, (_, index) => canvasMenuSector(index, 5));
  assert.equal(new Set(sectors.map(sector => sector.path)).size, 5);
  assert.ok(sectors.every(sector => Number.isFinite(sector.label.x) && Number.isFinite(sector.label.y) && !sector.path.includes('NaN')));
});

await test('canvas zoom stays anchored at the cursor and clamps at both limits', () => {
  const view = { x: -150, y: 80, zoom: 0.75 };
  const cursor = { x: 270, y: 210 };
  for (const zoom of [0.01, 1.2, 10]) {
    const next = zoomAt(view, cursor, zoom);
    assert.ok(next.zoom >= 0.25 && next.zoom <= 2);
    assert.ok(Math.abs((cursor.x - next.x) / next.zoom - (cursor.x - view.x) / view.zoom) < 1e-8);
    assert.ok(Math.abs((cursor.y - next.y) / next.zoom - (cursor.y - view.y) / view.zoom) < 1e-8);
  }
});

await test('edge anchors stay at the same relative position after canvas zoom, pan and card resize', () => {
  for (const side of ['top', 'right', 'bottom', 'left']) for (const offset of [.17, .5, .83]) {
    const anchor = { side, offset };
    for (const zoom of [.25, .85, 2]) {
      const rect = { x: -300 * zoom + 155, y: 260 * zoom - 80, width: 740 * zoom, height: 310 * zoom };
      assert.deepEqual(nearestAnchor(anchorPoint(rect, anchor), rect), anchor);
    }
  }
});

await test('stored anchors migrate from older layouts and reject malformed edge settings independently', () => {
  const original = { viewport: { x: 20, y: 40, zoom: .8 } };
  assert.deepEqual(readCanvasLayout(JSON.stringify(original)).anchors, {});
  const result = readCanvasLayout(JSON.stringify({ ...original, anchors: {
    a: { source: { side: 'left', offset: .27 }, target: { side: 'diagonal', offset: .5 } },
    b: { source: { side: 'top', offset: -1 }, target: { side: 'bottom', offset: 3 } },
    c: { source: { side: 'right', offset: '0.5' } },
  } }));
  assert.deepEqual(result.anchors, { a: { source: { side: 'left', offset: .27 } }, b: { source: { side: 'top', offset: 0 }, target: { side: 'bottom', offset: 1 } } });
  assert.deepEqual(result.viewport, original.viewport);
});

await test('canvas layout restores positions and rejects malformed or unbounded persisted data', () => {
  assert.deepEqual(readCanvasLayout('{'), DEFAULT_CANVAS);
  assert.deepEqual(readCanvasLayout('{"viewport":{"x":0,"y":0}}'), DEFAULT_CANVAS);
  const saved = { positions: { model: { x: -250, y: 400 }, invalid: { x: 2e9, y: 0 } }, viewport: { x: 20, y: 40, zoom: 0.8 }, links: 'hidden' };
  const restored = readCanvasLayout(JSON.stringify(saved));
  assert.deepEqual(restored.positions, { model: saved.positions.model });
  assert.equal(restored.links, 'hidden');
});
