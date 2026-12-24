'use client';

/* oxlint-disable next/no-img-element -- Electron renders local data URLs without an image server. */

import { Download, Image as ImageIcon, FileText, Film, Play, ScanEye, Sparkles, Square, Trash2, SlidersHorizontal, Pencil } from 'lucide-react';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { canvasImageSize, imageFileName, type CanvasContent } from '@/lib/canvas-content';

export type CanvasContentEditor = { finishEditing: () => void };
type Props = {
  ref?: Ref<CanvasContentEditor>;
  card: CanvasContent; zh: boolean; selected: boolean; busy: boolean; error?: string;
  statusMessage?: string;
  capabilities?: CanvasCapabilities; header: (id: string, title: string, icon: ReactNode) => ReactNode;
  onChange: (patch: Partial<CanvasContent>) => void; onToggle: () => void; onRemove: () => void;
  onRun: () => void; onStop: () => void; onAnalyze?: () => void; onGenerate?: () => void; onUseSelection: () => void;
  onReveal: (element: HTMLElement) => void;
};

export function CanvasContentCard({ ref: editorRef, card, zh, selected, busy, error, statusMessage, capabilities, header, onChange, onToggle, onRemove, onRun, onStop, onAnalyze, onGenerate, onUseSelection, onReveal }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useRef<HTMLDivElement>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);
  const cancelName = useRef(false);
  useLayoutEffect(() => { if (editingName) { nameInput.current?.focus(); nameInput.current?.select(); } }, [editingName]);
  const finishName = () => {
    if (!cancelName.current && nameDraft.trim()) onChange({ title: imageFileName(card, nameDraft) });
    cancelName.current = true;
    setEditingName(false);
  };
  // Explicitly finish the draft before the card becomes inert, including windows
  // that do not dispatch a native blur when focus is released.
  useImperativeHandle(editorRef, () => ({ finishEditing: () => { if (editingName) finishName(); } }));
  const imageOnly = card.kind === 'image' && Boolean(card.imageUrl);
  useLayoutEffect(() => { if (settingsOpen && settings.current) onReveal(settings.current); }, [settingsOpen, imageOnly, onReveal]);
  const output = Boolean(card.imageUrl || card.text || card.frames?.length);
  const operation = card.operation === 'image' ? 'image' : card.operation === 'understand' ? 'vision' : card.operation === 'model' ? 'model' : 'text';
  const configured = operation === 'model' ? undefined : capabilities?.[operation];
  const title = card.interfaceSnapshot ? card.title : card.operation === 'image' ? zh ? '图像生成' : 'Image generation' : card.operation === 'text' ? zh ? '文字生成' : 'Text generation' : card.operation === 'understand' ? zh ? '视觉理解' : 'Visual understanding' : card.operation === 'model' ? zh ? '模型生成' : 'Model generation' : card.title;
  const download = () => {
    const link = document.createElement('a');
    const blob = card.imageUrl ? undefined : new Blob([card.text || ''], { type: 'text/plain;charset=utf-8' });
    const url = blob ? URL.createObjectURL(blob) : card.imageUrl!;
    link.href = url;
    link.download = card.imageUrl ? imageFileName(card) : `Adify-${card.id.slice(0, 8)}.txt`;
    link.click();
    if (blob) setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const actions = <div className="canvas-content-actions">
      <label><input type="checkbox" checked={selected} disabled={!output} onChange={onToggle} />{zh ? '选为参考' : 'Use as reference'}</label>
      <span className="ml-auto" />
      {imageOnly && <button type="button" onClick={() => setSettingsOpen(value => !value)} aria-expanded={settingsOpen} aria-label={zh ? '图片设置' : 'Image settings'} title={zh ? '图片设置' : 'Image settings'}><SlidersHorizontal size={13} /></button>}
      {onAnalyze && (card.imageUrl || card.frames?.length) && <button type="button" onClick={onAnalyze} title={zh ? '理解内容' : 'Understand content'}><ScanEye size={13} />{zh ? '理解' : 'Understand'}</button>}
      {onGenerate && card.imageUrl && <button type="button" onClick={onGenerate} title={zh ? '参考这张图生成' : 'Generate from this image'}><Sparkles size={13} />{zh ? '生成' : 'Generate'}</button>}
      {(card.imageUrl || card.text) && <button type="button" onClick={download} aria-label={zh ? '下载内容' : 'Download content'}><Download size={13} /></button>}
      <button type="button" disabled={busy} onClick={onRemove} aria-label={zh ? '删除内容卡片' : 'Delete content card'}><Trash2 size={13} /></button>
    </div>;
  const generationForm = card.operation && <div className="canvas-generation-form" data-canvas-scroll>
      <textarea aria-label={zh ? '卡片生成指令' : 'Card generation prompt'} value={card.prompt} maxLength={8000} disabled={busy} placeholder={card.operation === 'model' ? zh ? '描述你希望生成的模型，例如尺寸、功能与材质…' : 'Describe the model you want to create…' : zh ? '描述你希望生成的内容…' : 'Describe what you want to create…'} onChange={event => onChange({ prompt: event.target.value })} />
      {card.operation === 'model' && <select className="canvas-model-target" aria-label={zh ? '建模目标软件' : 'Modeling target'} value={card.modelTarget || 'brep'} disabled={busy} onChange={event => onChange({ modelTarget: event.target.value as CanvasContent['modelTarget'] })}>
        <option value="brep">{zh ? 'BRep 精确几何' : 'BRep geometry'}</option>
        <option value="blender">Blender</option>
        <option value="rhino">Rhino</option>
      </select>}
      <div className="canvas-generation-controls"><button type="button" onClick={onUseSelection} disabled={busy}>{zh ? `使用已选参考 · ${card.sourceIds.length}` : `Use selection · ${card.sourceIds.length}`}</button><button type="button" className="canvas-run" onClick={busy ? onStop : onRun} disabled={!busy && !card.prompt.trim()}>{busy ? <Square size={11} /> : <Play size={11} />}{busy ? zh ? '停止' : 'Stop' : output ? zh ? '重新生成' : 'Regenerate' : zh ? '生成' : 'Generate'}</button></div>
      {card.operation === 'image' && card.sourceIds.length > 0 && <p className="canvas-content-note">{zh ? '参考图会先被理解，再用于构思生图。' : 'Visual references are interpreted before image generation.'}</p>}
      {card.operation === 'model' && card.sourceIds.length > 0 && <p className="canvas-content-note">{zh ? '参考图会先被理解，再用于构思建模；结果出现在模型视图集合。' : 'Visual references are interpreted before modeling; results appear in the model views.'}</p>}
    </div>;
  if (imageOnly) return <>
    <div className="canvas-image-tools">
      <div className="canvas-image-toolbar">{actions}</div>
      {settingsOpen && <div ref={settings} className="canvas-image-settings" data-canvas-scroll>
        <label className="canvas-image-width"><span>{zh ? '图片宽度' : 'Image width'}</span><input type="range" min={160} max={960} step={10} aria-label={zh ? '图片宽度' : 'Image width'} value={canvasImageSize(card).width} onChange={event => onChange({ displayWidth: Number(event.target.value) })} /><output>{Math.round(canvasImageSize(card).width)}</output><button type="button" onClick={() => onChange({ displayWidth: undefined })}>{zh ? '重置' : 'Reset'}</button></label>
        {generationForm}
        {card.model && <p className="canvas-content-note">{card.model}</p>}
      </div>}
    </div>
    <img className="canvas-image-original" src={card.imageUrl} alt={card.title} draggable={false} onLoad={event => {
      const image = event.currentTarget;
      if (card.imageDimensions?.width !== image.naturalWidth || card.imageDimensions?.height !== image.naturalHeight) onChange({ imageDimensions: { width: image.naturalWidth, height: image.naturalHeight } });
    }} />
    <div className="canvas-image-caption">
      {editingName ? <input ref={nameInput} type="text" value={nameDraft} maxLength={120} aria-label={zh ? '图片文件名' : 'Image filename'} onChange={event => setNameDraft(event.target.value)} onBlur={finishName} onKeyDown={event => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); finishName(); }
        if (event.key === 'Escape') { event.preventDefault(); cancelName.current = true; setEditingName(false); }
      }} /> : <button type="button" className="canvas-image-name" aria-label={zh ? '编辑图片文件名' : 'Edit image filename'} title={imageFileName(card)} onClick={() => { cancelName.current = false; setNameDraft(imageFileName(card)); setEditingName(true); }}><span>{imageFileName(card)}</span><Pencil size={11} /></button>}
    </div>
    {busy && <output className="canvas-image-status">{zh ? '生成中…' : 'Generating…'}<button type="button" onClick={onStop}>{zh ? '停止' : 'Stop'}</button></output>}
    {error && <p className="canvas-content-error canvas-image-error" role="alert">{error}</p>}
  </>;
  return <>
    {header(card.id, title, card.kind === 'video' ? <Film size={13} /> : card.kind === 'image' ? <ImageIcon size={13} /> : <FileText size={13} />)}
    {actions}
    {generationForm}
    <div className="canvas-content-result" data-canvas-scroll aria-busy={busy}>
      {card.imageUrl && <img src={card.imageUrl} alt={card.title} draggable={false} />}
      {card.text && <div className="canvas-generated-text">{card.text}</div>}
      {card.frames && <><div className="canvas-video-frames">{card.frames.map((frame, index) => <figure key={index}><img src={frame.imageUrl} alt={`${card.title} ${frame.timeSeconds}s`} draggable={false} /><figcaption>{frame.timeSeconds ?? '?'}s</figcaption></figure>)}</div><p className="canvas-content-note">{zh ? '视频关键帧 · 不包含音频' : 'Sampled video frames · No audio'}</p></>}
      {!output && <div className="canvas-content-empty">{busy ? statusMessage || (zh ? '正在生成…' : 'Generating…') : card.kind === 'image' ? zh ? '图像将在这里生成' : 'Your image will appear here' : card.operation === 'model' ? zh ? '模型将在这里显示进度，完成后进入模型视图集合' : 'Model progress appears here; results land in the model views' : zh ? '文字将在这里生成' : 'Your text will appear here'}</div>}
    </div>
    {error && <p className="canvas-content-error" role="alert">{error}</p>}
    <div className="canvas-card-footer"><span title={card.model || (card.operation === 'model' ? zh ? '模型管线' : 'Model pipeline' : configured?.model)}>{card.model || (card.operation ? (card.operation === 'model' ? zh ? '模型管线' : 'Model pipeline' : configured?.configured ? configured.model : zh ? '模型未配置' : 'Model not configured') : zh ? '本地素材' : 'Local media')}</span><span>{busy ? zh ? '生成中' : 'Generating' : selected ? zh ? '已选参考' : 'Selected' : card.kind === 'video' ? `${card.frames?.length || 0} ${zh ? '帧' : 'frames'}` : ''}</span></div>
  </>;
}
