'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Cuboid, FileBox, Folder, FolderOpen, FolderInput, ListFilter, Search, Settings, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { ModelAssetDetails } from './model-asset-details';
import { assetLabel, EMPTY_ASSET_FILTERS, filterAssets, organizeAssets, type AssetFilters, type AssetOrganization } from '@/lib/asset-manager';

type Props = {
  language: 'zh' | 'en'; models: DesktopModel[]; loadedModelIds: string[]; selectedModelId: string; selectedModelFile: string; modelDirectory: string;
  onPreviewModel: (modelId: string, file?: string) => void;
  onContinueEditing: (modelId: string, file?: string) => void;
  editingDisabled: boolean; previewOnly: boolean; onExitPreview: () => void;
  onImportModel: () => void; onAttachSource: (modelId: string) => void;
  onUpdateModel: (modelId: string, patch: DesktopModelPatch) => Promise<void>;
  onLoadAllModels: () => void; onDeleteModel: (modelId: string) => void;
  collapsed: boolean; onToggleCollapsed: () => void;
};

export function ModelLibraryPanel({ language, models, loadedModelIds, selectedModelId, selectedModelFile, modelDirectory, onPreviewModel, onContinueEditing, editingDisabled, previewOnly, onExitPreview, onImportModel, onAttachSource, onUpdateModel, onLoadAllModels, onDeleteModel, collapsed, onToggleCollapsed }: Props) {
  const zh = language === 'zh';
  const [organization, setOrganization] = useState<AssetOrganization>('domain');
  const [sort, setSort] = useState<'name' | 'updated'>('name');
  const [filters, setFilters] = useState<AssetFilters>(EMPTY_ASSET_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [rootOpen, setRootOpen] = useState(true);
  const [closedGroups, setClosedGroups] = useState<Set<string>>(() => new Set());
  const [expandedAssets, setExpandedAssets] = useState<Record<string, boolean>>({});
  const [detailsId, setDetailsId] = useState('');
  const visibleModels = useMemo(() => filterAssets(models, filters, loadedModelIds), [models, filters, loadedModelIds]);
  const groups = useMemo(() => organizeAssets(visibleModels, organization, language, sort), [visibleModels, organization, language, sort]);
  const options = useMemo(() => ({
    domain: [...new Set(models.map(model => model.domain))].sort(),
    kind: [...new Set(models.map(model => model.kind))].sort(),
    application: [...new Set(models.flatMap(model => model.representations.map(item => item.application)))].sort(),
    format: [...new Set(models.flatMap(model => model.representations.map(item => item.format)))].sort(),
  }), [models]);
  const conditionCount = Object.entries(filters).filter(([key, value]) => key !== 'query' && value).length;
  const hasFilters = Boolean(filters.query.trim() || conditionCount);
  const changeFilter = (key: keyof AssetFilters, value: string) => { setFilters(current => ({ ...current, [key]: value })); setRootOpen(true); };
  const toggleGroup = (key: string) => setClosedGroups(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const conditionLabels = { domain: zh ? '领域' : 'Domain', kind: zh ? '资产类型' : 'Asset type', application: zh ? '生成方式' : 'Application', format: zh ? '文件格式' : 'File format' };
  const statusLabels: Record<string, string> = { available: zh ? '有可用源文件' : 'Available source', missing: zh ? '有缺失源文件' : 'Missing source', editing: zh ? '当前会话编辑中' : 'Editing in this chat', attention: zh ? '需要处理' : 'Needs attention' };

  if (collapsed) return <aside className="asset-manager asset-manager-collapsed" aria-label={zh ? '模型列表' : 'Model library'} data-testid="asset-manager">
    <button type="button" onClick={onToggleCollapsed} aria-expanded={false} aria-label={zh ? '展开资产管理器' : 'Expand asset manager'}><ChevronsRight size={14} /><span>{zh ? '资产管理器' : 'Assets'}</span></button>
  </aside>;

  return <aside className="asset-manager" aria-label={zh ? '模型列表' : 'Model library'} data-testid="asset-manager">
    <header className="asset-manager-heading"><FolderOpen size={14} /><h2>{zh ? '资产管理器' : 'Asset manager'}</h2><span className="asset-count">{models.length}</span><button type="button" onClick={onToggleCollapsed} aria-expanded aria-label={zh ? '收起资产管理器' : 'Collapse asset manager'}><ChevronsLeft size={14} /></button></header>
    <div className="asset-organizer">
      <label className="asset-control-label" htmlFor="asset-organization"><ListFilter size={13} />{zh ? '筛选器' : 'Organizer'}<span>{zh ? '组织资产' : 'Group assets'}</span></label>
      <div className="asset-organizer-selects">
        <select id="asset-organization" aria-label={zh ? '资产组织方式' : 'Asset organization'} value={organization} onChange={event => { setOrganization(event.target.value as AssetOrganization); setRootOpen(true); }}>
          <option value="domain">{zh ? '按领域' : 'By domain'}</option><option value="collection">{zh ? '按集合' : 'By collection'}</option><option value="application">{zh ? '按生成方式' : 'By application'}</option><option value="kind">{zh ? '按资产类型' : 'By asset type'}</option><option value="tag">{zh ? '按标签' : 'By tag'}</option>
        </select>
        <select aria-label={zh ? '资产排序' : 'Asset sorting'} value={sort} onChange={event => setSort(event.target.value as 'name' | 'updated')}><option value="name">{zh ? '名称顺序' : 'Name'}</option><option value="updated">{zh ? '最近更新' : 'Recent'}</option></select>
      </div>
    </div>
    <div className="asset-filters">
      <div className="asset-control-label"><SlidersHorizontal size={13} /><span>{zh ? '过滤器' : 'Filters'}</span><span>{zh ? '关键词与条件' : 'Keywords & conditions'}</span>{hasFilters && <button type="button" className="asset-clear" onClick={() => setFilters(EMPTY_ASSET_FILTERS)}>{zh ? '清除' : 'Clear'}</button>}</div>
      <div className="asset-search"><Search size={13} /><input aria-label={zh ? '搜索模型' : 'Search models'} placeholder={zh ? '名称、标签、集合、源文件…' : 'Names, tags, collections, files…'} value={filters.query} onChange={event => changeFilter('query', event.target.value)} />{filters.query && <button type="button" aria-label={zh ? '清除关键词' : 'Clear keywords'} onClick={() => changeFilter('query', '')}><X size={12} /></button>}<button type="button" className={filtersOpen || conditionCount ? 'is-active' : ''} aria-label={zh ? '过滤条件' : 'Filter conditions'} aria-expanded={filtersOpen} aria-controls="asset-filter-conditions" onClick={() => setFiltersOpen(current => !current)}><SlidersHorizontal size={13} />{conditionCount > 0 && <span>{conditionCount}</span>}</button></div>
      {filtersOpen && <div id="asset-filter-conditions" className="asset-filter-conditions">
        {(Object.keys(conditionLabels) as (keyof typeof conditionLabels)[]).map(key => <label key={key}><span>{conditionLabels[key]}</span><select aria-label={conditionLabels[key]} value={filters[key]} onChange={event => changeFilter(key, event.target.value)}><option value="">{zh ? '全部' : 'All'}</option>{options[key].map(value => <option key={value} value={value}>{assetLabel(value, language)}</option>)}</select></label>)}
        <label className="asset-wide"><span>{zh ? '状态' : 'Status'}</span><select aria-label={zh ? '资产状态' : 'Asset status'} value={filters.status} onChange={event => changeFilter('status', event.target.value)}><option value="">{zh ? '全部状态' : 'All statuses'}</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <p className="asset-wide">{zh ? '多个关键词与条件同时满足' : 'Match every keyword and condition'}</p>
      </div>}
      {conditionCount > 0 && <div className="asset-filter-chips">{Object.entries(filters).filter(([key, value]) => key !== 'query' && value).map(([key, value]) => <button key={key} type="button" onClick={() => changeFilter(key as keyof AssetFilters, '')} aria-label={`${zh ? '移除过滤条件' : 'Remove filter'} ${key === 'status' ? statusLabels[value] : assetLabel(value, language)}`}><span>{key === 'status' ? statusLabels[value] : assetLabel(value, language)}</span><X size={10} /></button>)}</div>}
    </div>
    <div className="asset-explorer">
      <button className="asset-root" type="button" aria-expanded={rootOpen} onClick={() => setRootOpen(current => !current)} title={modelDirectory}>{rootOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<FolderOpen size={13} /><span>{zh ? '本地资产' : 'Local assets'}</span><span className="asset-count" data-testid="asset-result-count">{visibleModels.length} / {models.length}</span></button>
      {rootOpen && <ul className="asset-groups" aria-label={zh ? '资产层级' : 'Asset hierarchy'}>
        {groups.map(group => <li key={group.key} data-asset-group={group.key}>
          <button className="asset-group" type="button" aria-expanded={!closedGroups.has(group.key)} onClick={() => toggleGroup(group.key)}>{closedGroups.has(group.key) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}{closedGroups.has(group.key) ? <Folder size={13} /> : <FolderOpen size={13} />}<span className="asset-name">{group.label}</span><span className="asset-count">{group.models.length}</span></button>
          {!closedGroups.has(group.key) && <ul className="asset-children">{group.models.map(model => {
            const key = `${group.key}/${model.id}`;
            const active = selectedModelId === model.id;
            const open = expandedAssets[key] ?? active;
            const name = zh ? model.nameZh : model.name;
            const loaded = loadedModelIds.includes(model.id);
            return <li key={model.id} data-asset-id={model.id}>
              <div className={`asset-row ${active ? 'is-active' : ''}`}>
                <button className="asset-disclosure" type="button" aria-expanded={open} aria-label={`${zh ? '展开资产' : 'Expand asset'} ${name}`} onClick={() => setExpandedAssets(current => ({ ...current, [key]: !open }))}>{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</button>
                <button className="asset-preview" type="button" onClick={() => onPreviewModel(model.id)} aria-pressed={active} disabled={!model.available} title={name}><Cuboid size={14} /><span><span className="asset-name">{name}</span><span className="asset-file-summary">{model.file}</span></span></button>
                {loaded && <span className="asset-editing" title={zh ? '当前会话编辑中' : 'Editing in this chat'} />}
                <button className="asset-delete" type="button" aria-label={`${zh ? '删除模型' : 'Delete model'} ${name}`} onClick={() => onDeleteModel(model.id)}><Trash2 size={12} /></button>
              </div>
              {open && <div className="asset-content"><ul className="asset-sources" aria-label={`${name} ${zh ? '源文件' : 'source files'}`}>
                {model.representations.map(item => <li key={item.id}><button className={`asset-source ${active && item.file === selectedModelFile ? 'is-active' : ''}`} type="button" disabled={!item.available} onClick={() => onPreviewModel(model.id, item.file)} aria-label={`${zh ? '预览源文件' : 'Preview source'} ${item.file}`} aria-pressed={active && item.file === selectedModelFile} title={`${item.file} · ${assetLabel(item.syncState, language)}`}><FileBox size={12} /><span className="asset-name">{item.file}</span><span className="asset-format">{!item.available ? zh ? '缺失' : 'Missing' : item.formatLabel || item.format}</span></button></li>)}
              </ul><button type="button" className="asset-details-toggle" aria-label={`${zh ? '模型详情' : 'Model details'} ${name}`} aria-expanded={detailsId === key} onClick={() => setDetailsId(current => current === key ? '' : key)}><Settings size={12} /><span>{zh ? '资产信息' : 'Asset details'}</span>{detailsId === key ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</button>
              {detailsId === key && <ModelAssetDetails key={`${model.id}:${model.updatedAt}`} language={language} model={model} onAttachSource={() => onAttachSource(model.id)} onUpdate={patch => onUpdateModel(model.id, patch)} />}</div>}
            </li>;
          })}</ul>}
        </li>)}
        {!visibleModels.length && <li className="asset-empty"><FolderOpen size={24} strokeWidth={1} /><p>{hasFilters ? zh ? '没有符合条件的资产' : 'No matching assets' : zh ? '资产库还是空的' : 'Your library is empty'}</p><span>{hasFilters ? zh ? '调整关键词或清除过滤条件' : 'Adjust keywords or clear filters' : zh ? '导入模型，或在对话中生成' : 'Import a model or create one in chat'}</span>{hasFilters && <button type="button" onClick={() => setFilters(EMPTY_ASSET_FILTERS)}>{zh ? '清除所有过滤' : 'Clear all filters'}</button>}</li>}
      </ul>}
    </div>
    <div className="asset-library-status">{!loadedModelIds.length && <span data-empty-model>{zh ? '当前会话暂无模型 · ' : 'No model in this chat · '}</span>}{models.reduce((sum, model) => sum + model.representations.length, 0)} {zh ? '个源文件' : 'source files'}</div>
    <footer className="asset-library-actions"><button type="button" className="asset-import" onClick={onImportModel}><FolderInput size={14} />{zh ? '导入 3DM / Blender / BRep' : 'Import 3DM / Blender / BRep'}</button><button type="button" className="asset-continue" disabled={!selectedModelId || editingDisabled} onClick={() => onContinueEditing(selectedModelId, selectedModelFile)}><Cuboid size={13} />{zh ? '继续编辑' : 'Continue Editing'}</button><button type="button" disabled={!previewOnly && !models.some(model => model.representations.some(item => item.available && item.format === '3dm'))} onClick={previewOnly ? onExitPreview : onLoadAllModels}>{previewOnly ? zh ? '返回当前会话' : 'Back to Session' : zh ? '预览全部模型' : 'Preview All Models'}</button></footer>
  </aside>;
}
