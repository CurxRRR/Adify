import { inferCategory, profiles } from './design-study.ts';
import type { DesignCategory } from './primitive-model';
export type AssetOrganization = 'domain' | 'collection' | 'application' | 'kind' | 'tag' | 'design';
const designLabels: Record<DesignCategory,string> = {
  machine:'Industrial machinery', transport:'Mobility & robotics', architecture:'Architecture & spaces',
  furniture:'Furniture & joinery', electronics:'Lighting & electronics', wearable:'Wearables & ergonomics',
  vessel:'Vessels & packaging',creative:'Digital assets',general:'General geometry',
};
function assetCategory(model:DesktopModel) {
  const detected=inferCategory({name:[model.nameZh,model.name,...model.tags].join(' '),parts:[]});
  if(detected!=='general')return detected;
  if(model.domain==='mechanical')return 'machine';
  if(model.domain==='architecture')return 'architecture';
  if(model.domain==='character'||model.domain==='environment')return 'creative';
  return 'general';
}
export type AssetFilters = { query: string; domain: string; kind: string; application: string; format: string; status: string };
export const EMPTY_ASSET_FILTERS: AssetFilters = { query: '', domain: '', kind: '', application: '', format: '', status: '' };

const labels: Record<string, [string, string]> = {
  uncategorized: ['未分类', 'Uncategorized'], mechanical: ['机械', 'Mechanical'], architecture: ['建筑', 'Architecture'],
  character: ['角色', 'Character'], product: ['产品', 'Product'], environment: ['环境', 'Environment'], biological: ['生物', 'Biological'],
  part: ['零件', 'Part'], assembly: ['装配', 'Assembly'], scene: ['场景', 'Scene'], rig: ['骨骼', 'Rig'], model: ['模型', 'Model'],
  blender: ['Blender', 'Blender'], rhino: ['Rhino', 'Rhino'], brep: ['BRep', 'BRep'], autocad: ['AutoCAD', 'AutoCAD'], solidworks: ['SolidWorks', 'SolidWorks'],
  blend: ['Blender', 'Blender'], '3dm': ['3DM', '3DM'], adbrep: ['BRep', 'BRep'],
  local: ['本地', 'Local'], synced: ['已同步', 'Synced'], syncing: ['同步中', 'Syncing'], stale: ['待更新', 'Outdated'],
  conflict: ['冲突', 'Conflict'], missing: ['缺失', 'Missing'], error: ['错误', 'Error'],
};
export const assetLabel = (value: string, language: 'zh' | 'en') => labels[value]?.[language === 'zh' ? 0 : 1] || value;

export function filterAssets(models: DesktopModel[], filters: AssetFilters, editingIds: string[] = []) {
  const words = filters.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const editing = new Set(editingIds);
  return models.filter(model => {
    if (filters.domain && model.domain !== filters.domain) return false;
    if (filters.kind && model.kind !== filters.kind) return false;
    if ((filters.application || filters.format) && !model.representations.some(item => (!filters.application || item.application === filters.application) && (!filters.format || item.format === filters.format))) return false;
    if (filters.status === 'available' && !model.representations.some(item => item.available)) return false;
    if (filters.status === 'missing' && !model.representations.some(item => !item.available)) return false;
    if (filters.status === 'editing' && !editing.has(model.id)) return false;
    if (filters.status === 'attention' && !model.representations.some(item => ['stale', 'conflict', 'missing', 'error'].includes(item.syncState))) return false;
    const values = [model.name, model.nameZh, model.domain, model.kind, ...model.tags, ...model.collections,
      ...model.representations.flatMap(item => [item.file, item.application, item.format, item.formatLabel || ''])];
    const searchable = values.flatMap(value => [value, assetLabel(value, 'zh'), assetLabel(value, 'en')]).join(' ').toLocaleLowerCase();
    return words.every(word => searchable.includes(word));
  });
}

export function organizeAssets(models: DesktopModel[], organization: AssetOrganization, language: 'zh' | 'en', sort: 'name' | 'updated') {
  const groups = new Map<string, DesktopModel[]>();
  const modified = (model: DesktopModel) => Math.max(0, ...[model.updatedAt, ...model.representations.map(item => item.modifiedAt)].map(value => Date.parse(value || '') || 0));
  const ordered = [...models].sort((a, b) => {
    const recent = sort === 'updated' ? modified(b) - modified(a) : 0;
    return recent || (language === 'zh' ? a.nameZh : a.name).localeCompare(language === 'zh' ? b.nameZh : b.name, language, { numeric: true }) || a.id.localeCompare(b.id);
  });
  for (const model of ordered) {
    const values = organization === 'design' ? [assetCategory(model)] : organization === 'collection' ? model.collections : organization === 'tag' ? model.tags : organization === 'application' ? model.representations.map(item => item.application) : [model[organization]];
    for (const value of new Set(values.length ? values : [''])) groups.set(value, [...(groups.get(value) || []), model]);
  }
  return [...groups].map(([value, assets]) => ({
    key: `${organization}:${value}`,
    label: organization === 'design' ? (language==='zh'?profiles[value as DesignCategory].title:designLabels[value as DesignCategory]) :
      value ? ['collection', 'tag'].includes(organization) ? value : assetLabel(value, language) : language === 'zh' ? organization === 'collection' ? '未加入集合' : organization === 'tag' ? '无标签' : '未分类' : organization === 'collection' ? 'No collection' : organization === 'tag' ? 'Untagged' : 'Uncategorized',
    models: assets,
  })).sort((a, b) => a.label.localeCompare(b.label, language, { numeric: true }));
}
