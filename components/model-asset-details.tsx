'use client';

import { useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
type Language = 'zh' | 'en';

export function ModelAssetDetails({
  language,
  model,
  onAttachSource,
  onUpdate,
}: {
  language: Language;
  model: DesktopModel;
  onAttachSource: () => void;
  onUpdate: (patch: DesktopModelPatch) => Promise<void>;
}) {
  const [name, setName] = useState(model.name);
  const [nameZh, setNameZh] = useState(model.nameZh);
  const [domain, setDomain] = useState(model.domain);
  const [kind, setKind] = useState(model.kind);
  const [tags, setTags] = useState(model.tags.join(', '));
  const [collections, setCollections] = useState(model.collections.join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const splitList = (value: string) => value.split(/[,，]/).map(item => item.trim()).filter(Boolean);
  const save = async (patch: DesktopModelPatch = {}) => {
    setSaving(true);
    setError('');
    try {
      await onUpdate({ name, nameZh, domain, kind, tags: splitList(tags), collections: splitList(collections), ...patch });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : language === 'zh' ? '保存失败' : 'Save failed');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="border-t border-[var(--line)] bg-[var(--panel)] p-3 text-[10px]" data-model-details={model.id}>
      <datalist id={`model-domain-${model.id}`}>
        {['mechanical', 'architecture', 'character', 'product', 'environment', 'biological', 'uncategorized'].map(item => <option key={item} value={item}>{item}</option>)}
      </datalist>
      <datalist id={`model-kind-${model.id}`}>
        {['part', 'assembly', 'scene', 'character', 'rig', 'model'].map(item => <option key={item} value={item}>{item}</option>)}
      </datalist>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '中文名称' : 'Chinese name'}</span>
          <Input value={nameZh} onChange={event => setNameZh(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '英文名称' : 'English name'}</span>
          <Input value={name} onChange={event => setName(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '领域' : 'Domain'}</span>
          <Input list={`model-domain-${model.id}`} value={domain} onChange={event => setDomain(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
        <label className="space-y-1 text-[var(--soft-text)]">
          <span>{language === 'zh' ? '类型' : 'Kind'}</span>
          <Input list={`model-kind-${model.id}`} value={kind} onChange={event => setKind(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
        </label>
      </div>
      <label className="mt-2 block space-y-1 text-[var(--soft-text)]">
        <span>{language === 'zh' ? '标签（逗号分隔）' : 'Tags (comma separated)'}</span>
        <Input value={tags} onChange={event => setTags(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
      </label>
      <label className="mt-2 block space-y-1 text-[var(--soft-text)]">
        <span>{language === 'zh' ? '集合（逗号分隔）' : 'Collections (comma separated)'}</span>
        <Input value={collections} onChange={event => setCollections(event.target.value)} className="h-7 rounded-none px-2 text-xs" />
      </label>
      <div className="mt-3 border-t border-[var(--line)] pt-2">
        <div className="mb-1.5 flex items-center justify-between text-[var(--soft-text)]">
          <span>{language === 'zh' ? '源文件 / 表示' : 'Source files / representations'}</span>
          <span>{model.origin.type}</span>
        </div>
        <div className="space-y-1">
          {model.representations.map(item => (
            <div key={item.id} className="flex items-center gap-2 border border-[var(--line)] px-2 py-1.5">
              <span className={`size-1.5 shrink-0 rounded-full ${item.available ? item.syncState === 'conflict' || item.syncState === 'error' ? 'bg-[var(--danger)]' : 'bg-[var(--primary)]' : 'bg-[var(--muted-text)]'}`} />
              <span className="min-w-0 flex-1 truncate font-mono" title={item.file}>{item.file}</span>
              <span className="shrink-0 text-[var(--soft-text)]">{item.role}</span>
              {item.id === model.primaryRepresentationId ? (
                <span className="shrink-0 text-[var(--signal)]">{language === 'zh' ? '主文件' : 'Primary'}</span>
              ) : item.available ? (
                <button type="button" disabled={saving} onClick={() => void save({ primaryRepresentationId: item.id })} className="shrink-0 text-[var(--muted-text)] hover:text-[var(--signal)]">
                  {language === 'zh' ? '设为主文件' : 'Make primary'}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
      {error ? <p className="mt-2 text-[var(--danger)]">{error}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={onAttachSource} className="h-8 rounded-none border-[var(--line)] text-[10px]">
          <Plus className="size-3" />{language === 'zh' ? '附加源文件' : 'Attach source'}
        </Button>
        <Button type="button" disabled={saving} onClick={() => void save()} className="h-8 rounded-none bg-[var(--primary)] text-[10px] text-[var(--primary-foreground)]">
          <Save className="size-3" />{saving ? language === 'zh' ? '保存中…' : 'Saving…' : language === 'zh' ? '保存信息' : 'Save details'}
        </Button>
      </div>
    </div>
  );
}
