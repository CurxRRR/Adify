'use client';

import { useState, type SubmitEvent } from 'react';
import {
  ChevronDown,
  FolderTree,
  Move,
  Pencil,
  Plus,
  Ungroup,
} from 'lucide-react';
import {
  dissolveGroup,
  primitiveNames,
  saveGroup,
  translateGroup,
  type Model,
  type PartGroup,
  type Vec3,
} from '@/lib/primitive-model';
import { StudioDialog } from './primitive-dialogs';
import { textField } from '@/lib/utils';
import type { ApplyEdit } from './primitive-inspector';
import './primitive-groups.css';

type Props = {
  model: Model;
  selectedIds: string[];
  activeGroupId?: string | null;
  readOnly?: boolean;
  onSelect: (ids: string[], groupId?: string) => void;
  apply: ApplyEdit;
  report: (message: string) => void;
};
type Dialog =
  | { kind: 'create' }
  | { kind: 'edit' | 'move' | 'dissolve'; groupId: string };

export function PrimitiveGroups({
  model,
  selectedIds,
  activeGroupId,
  readOnly = false,
  onSelect,
  apply,
  report,
}: Props) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const groups = model.groups ?? [];
  const byId = new Map(model.parts.map((p) => [p.id, p]));
  const group =
    dialog && 'groupId' in dialog
      ? groups.find((g) => g.id === dialog.groupId)
      : undefined;
  const chosen = new Set(selectedIds);
  const defaultMembers = new Set(group?.partIds ?? selectedIds);
  const partNames = (ids: string[]) =>
    ids.map((id) => byId.get(id)?.name ?? id).join('、');

  function open(next: Dialog) {
    setError('');
    setDialog(next);
  }
  function selectMember(id: string, additive: boolean) {
    if (!additive) {
      onSelect([id]);
      return;
    }
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelect([...next]);
  }
  async function change(
    next: Model,
    title: string,
    description: string,
    ids: string[],
    nextGroup?: string,
  ) {
    setBusy(true);
    try {
      const saved = await apply(next, title, description, ids);
      if (!saved) {
        setError('未保存群组更改，请检查工作室提示后重试。');
        return;
      }
      setDialog(null);
      setExpanded(nextGroup ?? null);
      onSelect(ids, nextGroup);
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || busy || readOnly) return;
    const data = new FormData(event.currentTarget);
    try {
      if (dialog.kind === 'dissolve' && group) {
        await change(
          dissolveGroup(model, group.id),
          '解散群组',
          '解散「' + group.name + '」，成员与几何连接保持不变。',
          group.partIds,
        );
      } else if (dialog.kind === 'move' && group) {
        const delta: Vec3 = [
          Number(data.get('x')),
          Number(data.get('y')),
          Number(data.get('z')),
        ];
        await change(
          translateGroup(model, group.id, delta),
          '整体平移群组',
          '「' +
            group.name +
            '」沿世界 X、Y、Z 平移 ' +
            delta.join('、') +
            '；保留部件连接。',
          group.partIds,
          group.id,
        );
      } else if (
        dialog.kind === 'create' ||
        (dialog.kind === 'edit' && group)
      ) {
        const next: PartGroup = {
          id: group?.id ?? crypto.randomUUID(),
          name: textField(data, 'name').trim(),
          partIds: data
            .getAll('member')
            .filter((v): v is string => typeof v === 'string'),
        };
        if (!next.name || !next.partIds.length)
          throw new Error('请填写群组名称，并至少选择一个部件。');
        const previous = new Set(group?.partIds ?? []);
        const members = new Set(next.partIds);
        const added = next.partIds.filter((id) => !previous.has(id));
        const removed = (group?.partIds ?? []).filter((id) => !members.has(id));
        const details: string[] = [];
        if (group && next.name !== group.name)
          details.push('由「' + group.name + '」更名');
        if (added.length) details.push('加入' + partNames(added));
        if (removed.length) details.push('移出' + partNames(removed));
        if (!details.length) throw new Error('群组名称与成员没有变化。');
        await change(
          saveGroup(model, next),
          group ? '编辑群组' : '建立命名群组',
          '「' + next.name + '」：' + details.join('；') + '。',
          next.partIds,
          next.id,
        );
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      report(message);
    }
  }
  const editing = dialog?.kind === 'create' || dialog?.kind === 'edit';
  return (
    <section className="pg-panel" aria-label="命名群组">
      <header>
        <h3>
          <FolderTree size={15} />
          命名群组
        </h3>
        <button
          type="button"
          className="pg-action"
          disabled={readOnly || !model.parts.length}
          onClick={() => open({ kind: 'create' })}
        >
          <Plus size={13} />
          新建群组
        </button>
      </header>
      {!groups.length && (
        <p>
          {model.parts.length
            ? '用当前选区建立群组，也可以在新建时勾选成员。'
            : '添加素体后，可将相关部件命名为群组。'}
        </p>
      )}
      {groups.map((g) => {
        const visible =
          expanded === g.id || (expanded === null && activeGroupId === g.id);
        return (
          <div key={g.id} className="pg-item" data-group-id={g.id}>
            <div className="pg-row">
              <button
                type="button"
                className="pg-toggle"
                aria-label={(visible ? '收起' : '展开') + g.name}
                aria-expanded={visible}
                onClick={() => setExpanded(visible ? '' : g.id)}
              >
                <ChevronDown size={14} />
              </button>
              <button
                type="button"
                className="pg-select"
                aria-pressed={activeGroupId === g.id}
                onClick={() => {
                  onSelect([...g.partIds], g.id);
                  setExpanded(g.id);
                }}
              >
                <b>{g.name}</b>
                <small>{g.partIds.length} 件</small>
              </button>
            </div>
            {visible && (
              <>
                <ul className="pg-members">
                  {g.partIds.map((id) => {
                    const part = byId.get(id);
                    return (
                      part && (
                        <li key={id}>
                          <button
                            type="button"
                            title={part.name}
                            aria-pressed={chosen.has(id)}
                            onClick={(event) =>
                              selectMember(id, event.shiftKey)
                            }
                          >
                            <i style={{ background: part.color }} />
                            <span>{part.name}</span>
                            <small>{primitiveNames[part.kind]}</small>
                          </button>
                        </li>
                      )
                    );
                  })}
                </ul>
                <div className="pg-actions">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => open({ kind: 'edit', groupId: g.id })}
                  >
                    <Pencil size={12} />
                    编辑群组
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => open({ kind: 'move', groupId: g.id })}
                  >
                    <Move size={12} />
                    整体平移
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => open({ kind: 'dissolve', groupId: g.id })}
                  >
                    <Ungroup size={12} />
                    解组
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {!readOnly && dialog && (dialog.kind === 'create' || group) && (
        <StudioDialog
          title={
            dialog.kind === 'create'
              ? '建立命名群组'
              : dialog.kind === 'edit'
                ? '编辑命名群组'
                : dialog.kind === 'move'
                  ? '整体平移群组'
                  : '解散群组'
          }
          onClose={() => {
            if (!busy) setDialog(null);
          }}
        >
          <form className="ps-dialog-form pg-form" onSubmit={submit}>
            {editing && (
              <>
                <label className="ps-field">
                  群组名称
                  <input
                    required
                    maxLength={100}
                    name="name"
                    defaultValue={group?.name}
                  />
                </label>
                <fieldset>
                  <legend>成员部件</legend>
                  <div className="pg-checklist">
                    {model.parts.map((p) => (
                      <label key={p.id}>
                        <input
                          type="checkbox"
                          name="member"
                          value={p.id}
                          defaultChecked={defaultMembers.has(p.id)}
                        />
                        <i style={{ background: p.color }} />
                        <span>{p.name}</span>
                        <small>{primitiveNames[p.kind]}</small>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            {group && dialog.kind === 'move' && (
              <>
                <p>
                  移动「{group.name}」的 {group.partIds.length}{' '}
                  个成员。连接在这些成员上的子件会随动。
                </p>
                <div className="ps-three">
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <label key={axis} className="ps-field">
                      世界 Δ{axis.toUpperCase()}
                      <input
                        type="number"
                        step="any"
                        name={axis}
                        required
                        defaultValue={0}
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
            {group && dialog.kind === 'dissolve' && (
              <p>
                解散「{group.name}」？保留全部 {group.partIds.length}{' '}
                个部件和它们之间的几何连接。
              </p>
            )}
            {error && (
              <p role="alert" className="pg-error">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className="ps-primary">
              {busy
                ? '保存中…'
                : dialog.kind === 'dissolve'
                  ? '确认解组并存快照'
                  : '保存群组快照'}
            </button>
          </form>
        </StudioDialog>
      )}
    </section>
  );
}
