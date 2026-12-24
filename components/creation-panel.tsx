'use client';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  ClipboardList,
  GitBranch,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { getLineage, type Project, type Snapshot } from '@/lib/primitive-model';
import { extras, type PlanPanel } from '@/lib/modeling-plan';
import { num } from '@/lib/design-study';

type View = 'controls' | 'timeline' | 'brief';

export function CreationPanel({
  project,
  snapshot,
  playing,
  onPick,
  onPlay,
  onStop,
  onRedesign,
  disabled,
  children,
}: {
  project: Project;
  snapshot: Snapshot;
  playing: boolean;
  onPick: (s: Snapshot) => void;
  onPlay: () => void;
  onStop: () => void;
  onRedesign?: () => void;
  disabled: boolean;
  children: ReactNode;
}) {
  const record = project.build;
  const [view, setView] = useState<View>('controls');
  const path = useMemo(
    () => (record ? getLineage(project, record.lastStep) : []),
    [project, record],
  );
  if (!record) return children;
  const step = path.findIndex((s) => s.id === snapshot.id);
  const final = path.at(-1)!;
  const control = record.control;
  return (
    <>
      <div className="mw-panel-head">
        <div>
          <strong>
            {record.goal} · {record.depth}
          </strong>
          <small>
            {record.count} 件 / {path.length - 1} 步
          </small>
        </div>
        <div className="mw-panel-tabs">
          {(
            [
              ['controls', '参数调节', SlidersHorizontal],
              ['timeline', '创建过程', GitBranch],
              ['brief', '生成记录', ClipboardList],
            ] as const
          ).map(([k, title, Icon]) => (
            <button
              key={k}
              type="button"
              aria-pressed={view === k}
              onClick={() => {
                onStop();
                setView(k);
              }}
            >
              <Icon />
              {title}
            </button>
          ))}
        </div>
      </div>
      {view === 'controls' &&
        (snapshot.model.parts.length ? (
          children
        ) : (
          <div className="mw-record">
            <p>这是起始空模型。请选择其他步骤再调节参数。</p>
            <button type="button" onClick={() => onPick(final)}>
              查看生成结果
            </button>
          </div>
        ))}
      {view === 'timeline' && (
        <div className="mw-record">
          {onRedesign && (
            <button
              type="button"
              className="pt-redesign"
              disabled={disabled}
              onClick={onRedesign}
            >
              <GitBranch />
              改流程 · 同类方案
              <ArrowRight />
            </button>
          )}
          <div className="mw-inline">
            <button
              type="button"
              className="mw-main"
              disabled={disabled}
              onClick={onPlay}
            >
              {playing ? (
                <>
                  <Pause />
                  暂停创建过程
                </>
              ) : (
                <>
                  <Play />
                  播放创建过程
                </>
              )}
            </button>
            <small>
              {step < 0 ? '后续编辑' : step + ' / ' + (path.length - 1)}
            </small>
          </div>
          <p aria-live="polite">{snapshot.description}</p>
          <div className="mw-timeline">
            {path.slice(1).map((s, i) => (
              <button
                type="button"
                key={s.id}
                disabled={disabled}
                aria-current={s.id === snapshot.id ? 'step' : undefined}
                onClick={() => onPick(s)}
              >
                <span>
                  {step > i + 1 ? <Check /> : String(i + 1).padStart(2, '0')}
                </span>
                <b>{s.title}</b>
                <small>
                  +{s.model.parts.length - path[i].model.parts.length} 件
                </small>
              </button>
            ))}
          </div>
          {project.snapshots.at(-1)?.id !== record.lastStep && (
            <button
              type="button"
              onClick={() => onPick(project.snapshots.at(-1)!)}
            >
              回到最新编辑
              <ArrowRight />
            </button>
          )}
        </div>
      )}
      {view === 'brief' && (
        <div className="mw-record">
          <h4>
            生成范围 · {record.count} / {record.limit} 件
          </h4>
          {record.answers.map((a, i) => (
            <div className="mw-answer" key={i}>
              <small>{a.question}</small>
              <p>{a.answer}</p>
            </div>
          ))}
          {control && (
            <div className="mw-answer">
              <small>初始主参数 · {control.label}</small>
              <p>
                {num(control.value)} {control.unit}　范围 {num(control.min)} –{' '}
                {num(control.max)} {control.unit}
              </p>
            </div>
          )}
          <div className="mw-answer">
            <small>已生成面板</small>
            <p>
              参数调节、创建过程、生成记录
              {record.panels
                .map((p) => extras[p as PlanPanel])
                .filter((v) => typeof v === 'string')
                .map((v) => '、' + v)
                .join('')}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
