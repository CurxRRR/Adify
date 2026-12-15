'use client';

/* oxlint-disable next/no-img-element -- Electron renders local reference images without an image server. */

import { useRef, useState, type ReactNode } from 'react';
import { ImagePlus, LayoutTemplate, Monitor, Smartphone, Sparkles, Square, Trash2, X } from 'lucide-react';
import type { CanvasContent } from '@/lib/canvas-content';
import { interfaceBrief, interfaceElements, interfaceFields, interfaceScreens, interfaceSizes, interfaceTargets, type InterfaceSettings } from '@/lib/interface-design';

export type InterfaceBatch = { completed: number; total: number; status: 'running' | 'complete' | 'stopped' | 'error'; taskId?: string };
type Props = {
  card: CanvasContent; settings: InterfaceSettings; zh: boolean; busy: boolean; importing: boolean;
  batch: InterfaceBatch | null; outputCount: number;
  header: (id: string, title: string, icon: ReactNode) => ReactNode;
  onChange: (patch: Partial<InterfaceSettings>) => void;
  onStyleFiles: (files: File[]) => void; onRun: () => void; onStop: () => void; onShowResults: () => void;
  onRemove: () => void; onRemoveSet: () => void;
};
const toggle = (values: string[], value: string) => values.includes(value) ? values.filter(item => item !== value) : [...values, value];

function ScreenDimension({ label, value, onCommit }: { label: string; value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input type="number" min={240} max={7680} step={1} aria-label={label} value={draft ?? value} onChange={event => setDraft(event.target.value)} onBlur={event => {
    const number = event.currentTarget.valueAsNumber;
    onCommit(Number.isFinite(number) ? Math.max(240, Math.min(7680, Math.round(number))) : value);
    setDraft(null);
  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

export function InterfaceDesignCard({ card, settings, zh, busy, importing, batch, outputCount, header, onChange, onStyleFiles, onRun, onStop, onShowResults, onRemove, onRemoveSet }: Props) {
  const upload = useRef<HTMLInputElement>(null);
  const field = interfaceFields.find(item => item.key === card.templateRole);
  if (field) return <>
    <div className="interface-card-head">
      {header(card.id, zh ? field.zh : field.en, <LayoutTemplate size={13} />)}
      <button type="button" className="interface-card-remove" disabled={busy || importing} onClick={onRemove} aria-label={`${zh ? '删除规格卡' : 'Delete specification card'} · ${zh ? field.zh : field.en}`} title={zh ? '删除这张规格卡' : 'Delete this specification card'}><Trash2 size={12} /></button>
    </div>
    <fieldset className="interface-section" disabled={busy || importing} data-canvas-scroll>
      {field.key === 'elements' && <>
        <fieldset className="interface-check-grid" aria-label={zh ? '选择 UI 要素' : 'Select UI elements'}>
          {interfaceElements.map(element => <label key={element.id}><input type="checkbox" checked={settings.elements.includes(element.id)} onChange={() => onChange({ elements: toggle(settings.elements, element.id) })} /><span>{zh ? element.zh : element.en}</span></label>)}
        </fieldset>
        <input className="interface-input" aria-label={zh ? '其他 UI 要素' : 'Other UI elements'} placeholder={zh ? '其他要素（选填）' : 'Other elements (optional)'} value={settings.elementNotes} maxLength={2000} onChange={event => onChange({ elementNotes: event.target.value })} />
      </>}
      {field.key === 'layout' && <>
        <fieldset className="interface-device" aria-label={zh ? '屏幕类型' : 'Screen type'}>
          {(['desktop', 'mobile'] as const).map(device => <button type="button" key={device} aria-pressed={settings.device === device} onClick={() => onChange({ device, ...interfaceSizes[device][0] })}>{device === 'desktop' ? <Monitor size={14} /> : <Smartphone size={14} />}{device === 'desktop' ? zh ? '电脑屏幕' : 'Desktop' : zh ? '手机屏幕' : 'Mobile'}</button>)}
        </fieldset>
        <div className="interface-dimensions">
          <label><span>{zh ? '预设尺寸' : 'Preset'}</span><select aria-label={zh ? '屏幕尺寸' : 'Screen size'} value={interfaceSizes[settings.device].some(size => size.width === settings.width && size.height === settings.height) ? `${settings.width}x${settings.height}` : ''} onChange={event => { const [width, height] = event.target.value.split('x').map(Number); onChange({ width, height }); }}><option value="" disabled>{zh ? '自定义' : 'Custom'}</option>{interfaceSizes[settings.device].map(size => <option key={size.width} value={`${size.width}x${size.height}`}>{size.width} × {size.height}</option>)}</select></label>
          {(['width', 'height'] as const).map(dimension => <label key={dimension}><span>{dimension === 'width' ? zh ? '宽 / px' : 'Width / px' : zh ? '高 / px' : 'Height / px'}</span><ScreenDimension label={dimension === 'width' ? zh ? '屏幕宽度' : 'Screen width' : zh ? '屏幕高度' : 'Screen height'} value={settings[dimension]} onCommit={value => onChange({ [dimension]: value })} /></label>)}
        </div>
        <input className="interface-input" aria-label={zh ? '布局补充' : 'Layout notes'} placeholder={zh ? '布局补充（选填）' : 'Layout notes (optional)'} value={settings.layoutNotes} maxLength={2000} onChange={event => onChange({ layoutNotes: event.target.value })} />
      </>}
      {field.key === 'purpose' && <textarea className="interface-purpose" aria-label={zh ? 'UI 目的' : 'UI purpose'} placeholder={zh ? '手动填写：给谁使用？在什么场景下，完成什么任务？' : 'Who uses this interface, in what context, and for which task?'} value={settings.purpose} maxLength={2000} onChange={event => onChange({ purpose: event.target.value })} />}
      {field.key === 'style' && <>
        <input ref={upload} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-testid="interface-style-input" onChange={event => { onStyleFiles([...event.target.files || []]); event.target.value = ''; }} />
        <div className="interface-style-images">
          {settings.styleReferences.map(reference => <figure key={reference.id}><img src={reference.imageUrl} alt={reference.name} draggable={false} /><button type="button" aria-label={`${zh ? '移除风格参考' : 'Remove style reference'} ${reference.name}`} onClick={() => onChange({ styleReferences: settings.styleReferences.filter(item => item.id !== reference.id) })}><X size={12} /></button></figure>)}
          <button type="button" className="interface-upload" onClick={() => upload.current?.click()} disabled={settings.styleReferences.length >= 4 || importing}><ImagePlus size={18} /><span>{importing ? zh ? '导入中…' : 'Importing…' : zh ? '添加参考图' : 'Add reference'}</span></button>
        </div>
        <textarea className="interface-input interface-style-notes" aria-label={zh ? 'UI 风格补充' : 'UI style notes'} placeholder={zh ? '风格补充：例如像素、科幻、极简（选填）' : 'Style notes: pixel, sci-fi, minimal… (optional)'} value={settings.styleNotes} maxLength={2000} onChange={event => onChange({ styleNotes: event.target.value })} />
        <p className="interface-hint">{zh ? '最多 4 张 · 用于整套 UI 的配色、字体与视觉风格' : 'Up to 4 images · Shared color, typography and visual style'}</p>
      </>}
    </fieldset>
  </>;

  const targets = interfaceTargets(settings, zh ? 'zh' : 'en');
  return <>
    <div className="interface-card-head">
      {header(card.id, zh ? '整套 UI 规格' : 'UI suite specifications', <LayoutTemplate size={13} />)}
      <button type="button" className="interface-card-remove" disabled={busy || importing} onClick={onRemoveSet} aria-label={zh ? '删除整套 UI 规格' : 'Delete UI suite specifications'} title={zh ? '删除整套 UI 规格与全部规格卡' : 'Delete the whole suite and all its specification cards'}><Trash2 size={12} /></button>
    </div>
    <div className="interface-spec" data-canvas-scroll>
      <fieldset disabled={busy || importing} className="interface-spec-fields">
        <label className="interface-project"><span>INTERFACE DESIGN</span><input aria-label={zh ? 'UI 项目名称' : 'UI project name'} placeholder={zh ? '未命名 UI 项目' : 'Untitled UI project'} value={settings.name} maxLength={80} onChange={event => onChange({ name: event.target.value })} /></label>
        <div className="interface-spec-summary"><span>{settings.device === 'desktop' ? <Monitor size={14} /> : <Smartphone size={14} />}{settings.width} × {settings.height} px</span><span>{settings.elements.length} {zh ? '项要素' : 'elements'}</span></div>
        <section className="interface-spec-section">
          <h3>{zh ? '统一视觉' : 'Shared visual system'}</h3>
          <div className="interface-token-grid">
            <label><span>{zh ? '主题' : 'Theme'}</span><select aria-label={zh ? 'UI 主题' : 'UI theme'} value={settings.theme} onChange={event => onChange({ theme: event.target.value as InterfaceSettings['theme'] })}><option value="light">{zh ? '浅色' : 'Light'}</option><option value="dark">{zh ? '深色' : 'Dark'}</option></select></label>
            <label><span>{zh ? '主色' : 'Accent'}</span><div className="interface-color"><input type="color" aria-label={zh ? 'UI 主色' : 'UI accent'} value={settings.accent} onChange={event => onChange({ accent: event.target.value })} /><span>{settings.accent}</span></div></label>
            <label><span>{zh ? '字体' : 'Type'}</span><select aria-label={zh ? 'UI 字体' : 'UI font'} value={settings.font} onChange={event => onChange({ font: event.target.value as InterfaceSettings['font'] })}><option value="sans">{zh ? '无衬线' : 'Sans serif'}</option><option value="serif">{zh ? '衬线' : 'Serif'}</option><option value="pixel">{zh ? '像素' : 'Pixel'}</option></select></label>
            <label><span>{zh ? '圆角' : 'Corners'}</span><select aria-label={zh ? 'UI 圆角' : 'UI corners'} value={settings.corners} onChange={event => onChange({ corners: event.target.value as InterfaceSettings['corners'] })}><option value="square">{zh ? '直角' : 'Square'}</option><option value="rounded">{zh ? '圆角' : 'Rounded'}</option><option value="pill">{zh ? '胶囊' : 'Pill'}</option></select></label>
          </div>
        </section>
        <section className="interface-spec-section">
          <h3>{zh ? '生成方式' : 'Generation mode'}</h3>
          <fieldset className="interface-mode-list" aria-label={zh ? 'UI 生成方式' : 'UI generation mode'}>
            {([{ id: 'home-variants', zh: '首页多方案', en: 'Home alternatives' }, { id: 'key-screens', zh: '全部重要画面', en: 'All key screens' }, { id: 'single', zh: '指定页面', en: 'Single screen' }] as const).map(mode => <button type="button" key={mode.id} aria-pressed={settings.mode === mode.id} onClick={() => onChange({ mode: mode.id })}>{zh ? mode.zh : mode.en}</button>)}
          </fieldset>
          {settings.mode === 'home-variants' && <label className="interface-variant-count"><span>{zh ? '方案数量' : 'Alternatives'}</span><select aria-label={zh ? '首页方案数量' : 'Home alternative count'} value={settings.variants} onChange={event => onChange({ variants: Number(event.target.value) })}>{[2,3,4,5,6].map(count => <option key={count} value={count}>{count} {zh ? '张' : 'screens'}</option>)}</select></label>}
          {settings.mode === 'key-screens' && <fieldset className="interface-check-grid interface-screen-list" aria-label={zh ? '重要画面' : 'Key screens'}>{interfaceScreens.map(screen => <label key={screen.id}><input type="checkbox" checked={settings.screens.includes(screen.id)} onChange={() => onChange({ screens: toggle(settings.screens, screen.id) })} /><span>{zh ? screen.zh : screen.en}</span></label>)}</fieldset>}
          {settings.mode === 'single' && <select className="interface-single-screen" aria-label={zh ? '指定 UI 页面' : 'Requested UI screen'} value={settings.screen} onChange={event => onChange({ screen: event.target.value })}>{interfaceScreens.map(screen => <option key={screen.id} value={screen.id}>{zh ? screen.zh : screen.en}</option>)}</select>}
        </section>
        <details className="interface-prompt-preview"><summary>{zh ? '查看组合提示词' : 'View combined prompt'}</summary><pre>{interfaceBrief(settings)}{'\n\n'}{targets.map(target => target.title).join(' / ')}</pre></details>
      </fieldset>
      <div className="interface-spec-footer">
        <p className="interface-hint">{zh ? '鼠标中键 → 选择分类 → 添加生成 / 修改卡片' : 'Middle click → Choose a category → Add creative cards'}</p>
        <p className="interface-hint">{zh ? `本次生成 ${targets.length} 张，逐张保存在画布上` : `${targets.length} screens, saved separately on the canvas`}</p>
        <button type="button" className="interface-generate" onClick={busy ? onStop : onRun} disabled={!busy && (importing || !targets.length)}>{busy ? <Square size={13} /> : <Sparkles size={15} />}{busy ? zh ? `停止 · ${batch?.completed || 0}/${batch?.total || 0}` : `Stop · ${batch?.completed || 0}/${batch?.total || 0}` : zh ? `生成 ${targets.length} 张界面` : `Generate ${targets.length} screens`}</button>
        {batch && !busy && <output className={batch.status === 'error' ? 'interface-batch-error' : ''}>{batch.status === 'complete' ? zh ? '生成完成' : 'Completed' : batch.status === 'stopped' ? zh ? '已停止' : 'Stopped' : zh ? '生成中断，请检查结果卡片' : 'Generation interrupted; check the result card'} · {batch.completed}/{batch.total}</output>}
        {outputCount > 0 && <button type="button" className="interface-show-results" onClick={onShowResults}>{zh ? `查看已生成界面 · ${outputCount}` : `View generated screens · ${outputCount}`}</button>}
      </div>
    </div>
  </>;
}
