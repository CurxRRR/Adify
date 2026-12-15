'use client';

import type { ReactNode } from 'react';
import { ArrowUpRight, Link2, Pencil, Play, Square, Sparkles, Trash2 } from 'lucide-react';
import type { CanvasContent } from '@/lib/canvas-content';
import { interfaceTasks } from '@/lib/interface-design';
import type { InterfaceBatch } from './interface-design-card';

type Props = {
  card: CanvasContent; cards: CanvasContent[]; zh: boolean; busy: boolean; batch: InterfaceBatch | null;
  header: (id: string, title: string, icon: ReactNode) => ReactNode;
  onChange: (patch: Partial<CanvasContent>) => void; onRun: () => void; onStop: () => void;
  onRemove: () => void; onShowResult: (id: string) => void;
};

export function InterfaceTaskCard({ card, cards, zh, busy, batch, header, onChange, onRun, onStop, onRemove, onShowResult }: Props) {
  const task = interfaceTasks.find(item => item.id === card.interfaceTask);
  if (!task) return null;
  const modify = task.group === 'modify';
  const sources = cards.filter(item => !item.templateRole && !item.interfaceTask && (modify ? item.imageUrl : item.imageUrl || item.text));
  const selected = sources.find(source => card.sourceIds.includes(source.id));
  const ownBatch = batch?.taskId === card.id ? batch : null;
  const running = ownBatch?.status === 'running';
  const result = cards.findLast(item => !item.interfaceTask && item.sourceIds.includes(card.id) && item.operation);
  return <>
    {header(card.id, zh ? task.zh : task.en, modify ? <Pencil size={13} /> : <Sparkles size={13} />)}
    <div className="interface-task-body" data-canvas-scroll data-ui-task={task.id}>
      <div className="interface-task-meta"><span data-group={task.group}>{modify ? zh ? '修改' : 'MODIFY' : zh ? '生成' : 'GENERATE'} / {task.output === 'image' ? zh ? '图像' : 'IMAGE' : zh ? '文字' : 'TEXT'}</span><button type="button" disabled={busy} onClick={onRemove} aria-label={zh ? '删除创作卡' : 'Delete creative card'}><Trash2 size={13} /></button></div>
      <div className="interface-task-link"><Link2 size={12} />{zh ? '已连接整套 UI 规格 · 执行时同步' : 'Connected to suite · synced on run'}</div>
      <label className="interface-task-source"><span>{modify ? zh ? '修改 / 评审原图' : 'Original to revise / review' : zh ? '内容参考（选填）' : 'Content reference (optional)'}</span><select aria-label={zh ? '创作卡参考来源' : 'Creative card reference'} disabled={busy} value={selected?.id || ''} onChange={event => onChange({ sourceIds: ['interface-preview', ...(event.target.value ? [event.target.value] : [])] })}><option value="">{modify ? zh ? '选择画布上的原图…' : 'Choose an image on the canvas…' : zh ? '仅使用整套规格' : 'Use suite specifications only'}</option>{sources.map(source => <option value={source.id} key={source.id}>{source.title}</option>)}</select></label>
      <label className="interface-task-instruction"><span>{zh ? '创作指令' : 'Creative instruction'}</span><textarea aria-label={zh ? '创作卡指令' : 'Creative card instruction'} value={card.prompt} maxLength={7400} disabled={busy} onChange={event => onChange({ prompt: event.target.value })} /></label>
      <p className="interface-hint">{modify ? task.output === 'image' ? zh ? '参考原图重绘，结果另存；可继续迭代。' : 'Recreate from the original; save separately and iterate.' : zh ? '结合原图与规格，输出可执行的修改清单。' : 'Review the original against the suite and list actionable changes.' : zh ? '沿用当前规格与风格参考，结果另存为新卡。' : 'Use the current suite and style references; save a new result.'}</p>
      <div className="interface-task-actions"><button type="button" className="interface-task-run" disabled={!running && (busy || !card.prompt.trim() || (modify && !selected))} onClick={running ? onStop : onRun}>{running ? <Square size={12} /> : <Play size={12} />}{running ? zh ? '停止' : 'Stop' : task.output === 'understand' ? zh ? '开始评审' : 'Review' : modify ? zh ? '生成修改版' : 'Create revision' : zh ? '生成新结果' : 'Create result'}</button>{result && <button type="button" onClick={() => onShowResult(result.id)}>{zh ? '查看结果' : 'View result'}<ArrowUpRight size={12} /></button>}</div>
      {ownBatch && <output>{ownBatch.status === 'running' ? zh ? '生成中…' : 'Generating…' : ownBatch.status === 'complete' ? zh ? '已生成新卡片' : 'New result saved' : ownBatch.status === 'stopped' ? zh ? '已停止' : 'Stopped' : zh ? '生成失败，请查看结果卡的提示' : 'Failed; check the result card'}</output>}
    </div>
  </>;
}
