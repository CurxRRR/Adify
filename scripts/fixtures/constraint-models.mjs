// Tiny dependency graphs for testing user imports independently of the shipping examples.
import { readFileSync } from 'node:fs';
import { makePart } from '../../lib/primitive-model.ts';
const part = (
  id,
  name,
  parentId,
  position = [0, 0, 0],
  size = [1, 1, 1],
  type = 'stack',
) =>
  makePart('box', {
    id,
    name,
    size,
    position,
    relation: parentId ? { type, parentId } : null,
  });
export function example(id = 'lamp') {
  if (id === 'pump' || id === 'r9')
    return JSON.parse(
      readFileSync(
        new URL(
          '../../public/primitive-cases/' + id + '.adify.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ).project.snapshots.at(-1).model;
  if (id === 'stool')
    return {
      name: '座椅',
      parts: [
        part('seat', '座板', null, [0, 2.1, 0], [3, 0.2, 3]),
        ...[-1, 1].flatMap((x) =>
          [-1, 1].map((z) =>
            part(
              'leg' + x + z,
              '支腿 · 方腿',
              'seat',
              [x, -1.1, z],
              [0.2, 2, 0.2],
              'attach',
            ),
          ),
        ),
      ],
    };
  if (id === 'pavilion')
    return {
      name: '建筑',
      parts: [
        part('floor', '地面'),
        part('post', '立柱', 'floor', [0, 0, 0], [0.2, 2, 0.2]),
        part('roof', '薄板屋盖', 'post'),
        ...Array.from({ length: 5 }, (_, i) =>
          part('grid' + i, '背屏木格', 'floor', [i, 0, 2], [0.15, 2, 0.1]),
        ),
      ],
    };
  if (id !== 'lamp') throw Error('Unknown fixture ' + id);
  const shade = {
    ...part('shade', '测试灯罩', 'neck'),
    parametric: true,
    formulas: { w: 'parentW*2' },
  };
  const ribs = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return part(
      'rib-' + i,
      '灯罩肋 ' + i,
      'shade',
      [Math.cos(a), 0, Math.sin(a)],
      [0.1, 0.2, 0.2],
      'attach',
    );
  });
  return {
    name: '台灯',
    parts: [
      part('foot', '底座'),
      part('stem', '灯柱', 'foot', [0, 0, 0], [0.2, 1.6, 0.2]),
      part('neck', '灯头', 'stem'),
      shade,
      ...ribs,
    ],
    groups: [
      { id: 'base', name: '支撑', partIds: ['foot', 'stem', 'neck'] },
      {
        id: 'shade-assembly',
        name: '测试上部',
        partIds: ['shade', ...ribs.map((p) => p.id)],
      },
    ],
  };
}
