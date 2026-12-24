import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAssets, organizeAssets, EMPTY_ASSET_FILTERS } from '../lib/asset-manager.ts';

const source = (file, application, format, available = true) => ({ file, application, format, available, syncState: available ? 'local' : 'missing' });
const assets = [
  { id: 'a', name: 'Housing 10', nameZh: '外壳 10', domain: 'mechanical', kind: 'part', tags: ['圆角'], collections: ['产品', '样件', '样件'], updatedAt: '2026-01-01', representations: [source('case.adbrep', 'brep', 'adbrep'), source('case.blend', 'blender', 'blend')] },
  { id: 'b', name: 'Housing 2', nameZh: '外壳 2', domain: 'mechanical', kind: 'part', tags: ['通孔'], collections: ['样件'], updatedAt: '2026-01-02', representations: [source('plate.3dm', 'rhino', '3dm')] },
  { id: 'c', name: 'Pavilion', nameZh: '亭子', domain: 'architecture', kind: 'scene', tags: [], collections: [], updatedAt: '2026-01-03', representations: [source('lost.blend', 'blender', 'blend', false)] },
];

await test('design-scene organization uses model labels without replacing user domains', () => {
  const groups = organizeAssets(assets, 'design', 'zh', 'name');
  assert.equal(groups.find(group=>group.label==='机械与工业装备').models.length,2);
  assert.equal(groups.find(group=>group.label==='建筑与空间').models[0].id,'c');
  assert.equal(assets[0].domain,'mechanical');
});

await test('asset filters combine keywords, metadata and source conditions without cross-source false matches', () => {
  const filter = patch => filterAssets(assets, { ...EMPTY_ASSET_FILTERS, ...patch }).map(item => item.id);
  assert.deepEqual(filter({ query: '外壳 圆角', domain: 'mechanical', application: 'brep' }), ['a']);
  assert.deepEqual(filter({ query: '机械 通孔' }), ['b']);
  assert.deepEqual(filter({ application: 'brep', format: 'blend' }), []);
  assert.deepEqual(filter({ application: 'blender', format: 'blend', status: 'available' }), ['a']);
  assert.deepEqual(filter({ status: 'missing' }), ['c']);
  assert.deepEqual(filterAssets(assets, { ...EMPTY_ASSET_FILTERS, status: 'editing' }, ['b']).map(item => item.id), ['b']);
});

await test('asset organization preserves shared membership, deduplicates each branch and keeps unassigned assets', () => {
  const groups = organizeAssets(assets, 'collection', 'zh', 'name');
  assert.deepEqual(groups.find(group => group.label === '样件').models.map(item => item.id), ['b', 'a']);
  assert.equal(groups.find(group => group.label === '未加入集合').models[0].id, 'c');
  assert.equal(organizeAssets(assets, 'application', 'zh', 'name').find(group => group.label === 'Blender').models.length, 2);
  assert.deepEqual(organizeAssets(assets, 'domain', 'en', 'updated').find(group => group.label === 'Mechanical').models.map(item => item.id), ['b', 'a']);
  assert.deepEqual(assets.map(item => item.id), ['a', 'b', 'c'], 'sorting does not mutate the model catalog');
});
