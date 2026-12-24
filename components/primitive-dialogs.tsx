/* oxlint-disable next/no-img-element -- Local and clipboard images also render in the offline Electron shell. */
'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Box, X } from 'lucide-react';
import { primitiveCases, type PrimitiveCase } from '@/lib/primitive-cases';
import type { StudioDocument } from '@/lib/primitive-library';
import { categoryOf, profiles } from '@/lib/design-study';
import { designCategories, type Project } from '@/lib/primitive-model';
import './primitive-canvas-dialogs.css';

export function StudioDialog({
  title,
  onClose,
  wide,
  className = '',
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.setAttribute('closedby', 'any');
    element?.showModal();
    return () => {
      element?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={'ps-dialog' + (wide ? ' ps-dialog-wide' : '') + ' ' + className}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="ps-icon" aria-label="关闭" onClick={onClose}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function LibraryDialog({
  documents,
  error,
  onDocument,
  onCase,
  onVideo,
  onClose,
  onImport,
}: {
  documents: StudioDocument[];
  error?: string;
  onDocument: (d: StudioDocument) => void;
  onCase: (c: PrimitiveCase) => void;
  onVideo: (c: PrimitiveCase) => void;
  onClose: () => void;
  onImport: () => void;
}) {
  const [filter, setFilter] = useState('');
  const categories = useMemo(
    () =>
      new Map(
        [...primitiveCases, ...documents].map(({ project }) => [
          project,
          categoryOf(project.snapshots.at(-1)!.model),
        ]),
      ),
    [documents],
  );
  const matches = ({ project }: { project: Project }) =>
    !filter || categories.get(project) === filter;
  const examples = primitiveCases.filter(matches);
  const saved = documents.filter(matches);
  return (
    <StudioDialog title="建模案例与素体工程" onClose={onClose} wide>
      <section className="ps-gallery">
        {error && <p role="alert">{error}</p>}
        <div className="ps-library-head ps-category-filter">
          <h3>建模案例</h3>
          <select
            aria-label="按设计场景筛选"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            <option value="">全部设计场景 · {categories.size}</option>
            {designCategories.map((id) => (
              <option value={id} key={id}>
                {profiles[id].title} ·{' '}
                {[...categories.values()].filter((k) => k === id).length}
              </option>
            ))}
          </select>
        </div>
        {!examples.length && <p>此分类暂无内置案例，可导入自己的工程。</p>}
        <div className="ps-gallery-grid">
          {examples.map((c) => (
            <article key={c.id}>
              <button className="ps-poster" data-case={c.id} onClick={() => onCase(c)}>
                <img src={c.cover} alt={c.name} />
              </button>
              <div>
                <small>
                  {profiles[categories.get(c.project)!].title} ·{' '}
                  {c.project.snapshots.length - 1} 步 · {c.project.snapshots.at(-1)!.model.parts.length} 件
                </small>
                <h4>{c.name}</h4>
                <p>{c.subtitle}</p>
              </div>
              <footer>
                <button onClick={() => onCase(c)}>
                  打开案例
                  <ArrowUpRight />
                </button>
                <button onClick={() => onVideo(c)}>播放影片</button>
              </footer>
            </article>
          ))}
        </div>
        <div className="ps-library-head">
          <h3>我的工程</h3>
          <button className="ps-secondary" onClick={onImport}>
            导入工程
          </button>
        </div>
        {saved.length ? (
          <div className="ps-docs">
            {saved.map((d) => {
              const last = d.project.snapshots.at(-1)!;
              return (
                <button key={d.project.id} onClick={() => onDocument(d)}>
                  <span>
                    <Box />
                    {last.model.name}
                  </span>
                  <small>
                    {profiles[categories.get(d.project)!].title} ·{' '}
                    {d.project.snapshots.length} 个快照
                    <ArrowUpRight />
                  </small>
                </button>
              );
            })}
          </div>
        ) : (
          <p>
            {filter
              ? '此分类暂无已保存工程。'
              : '新建工程，或修改任一案例后，你的版本会保存在这里。'}
          </p>
        )}
      </section>
    </StudioDialog>
  );
}
