'use client';

import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';

type Props = {
  id: string; kind: string; title: string; className: string; style: CSSProperties;
  editing: boolean; zh: boolean; contentId?: string; children: ReactNode;
  onBegin: (event: PointerEvent<HTMLElement>, id: string) => void;
  onEdit: (id: string) => void;
  onMoveKey: (event: KeyboardEvent<HTMLElement>, id: string) => void;
};

export function CanvasCard({ id, kind, title, className, style, editing, zh, contentId, children, onBegin, onEdit, onMoveKey }: Props) {
  return <article data-canvas-card={kind} data-canvas-node={id} data-content-id={contentId} data-card-mode={editing ? 'edit' : 'move'} className={className} style={style} aria-label={title} tabIndex={-1}>
    <div className="canvas-card-interior" inert={!editing}>{children}</div>
    {!editing && <button type="button" className="canvas-card-move-surface" aria-label={`${zh ? '编辑卡片' : 'Edit card'} ${title}`} title={zh ? '拖动移动卡片 · 单击进入编辑' : 'Drag to move card · Click to edit'} onPointerDown={event => onBegin(event, id)} onClick={() => onEdit(id)} onKeyDown={event => onMoveKey(event, id)} />}
  </article>;
}
