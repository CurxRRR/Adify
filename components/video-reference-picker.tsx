'use client';

import { useEffect, useRef, useState } from 'react';
import { openReferenceVideo, type ModelingReference, type VideoCandidate } from '@/lib/reference-media';
import { selectFrames, type SelectionMode } from '@/lib/video-selection';

type Props = {
  file: File; capacity: number; language: 'zh' | 'en';
  onConfirm: (frames: ModelingReference[]) => void; onCancel: () => void;
};
type VideoSource = Awaited<ReturnType<typeof openReferenceVideo>>;

export function VideoReferencePicker({ file, capacity, language, onConfirm, onCancel }: Props) {
  const zh = language === 'zh';
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const source = useRef<VideoSource | null>(null);
  const cancellation = useRef<AbortController | null>(null);
  const [media, setMedia] = useState<VideoSource | null>(null);
  const [candidates, setCandidates] = useState<VideoCandidate[]>([]);
  const [selected, setSelected] = useState<VideoCandidate[]>([]);
  const [mode, setMode] = useState<SelectionMode>('form');
  const [target, setTarget] = useState(10);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController(); cancellation.current = controller;
    dialog.current?.showModal();
    void (async () => {
      const opened = await openReferenceVideo(file, controller.signal);
      source.current = opened; setMedia(opened);
      const frames = await opened.scan(setProgress);
      controller.signal.throwIfAborted();
      const count = opened.duration <= 15 ? 8 : opened.duration <= 60 ? 10 : 12;
      setTarget(count); setCandidates(frames);
      setSelected(selectFrames(frames, Math.min(capacity, count), 'form'));
      setReady(true);
    })().catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Video processing failed'); });
    return () => { controller.abort(); source.current?.dispose(); source.current = null; };
  }, [file, capacity]);

  const reselect = (nextMode: SelectionMode, count: number) => {
    setMode(nextMode); setTarget(count); setError('');
    setSelected(selectFrames(candidates, Math.min(capacity, count), nextMode));
  };
  const toggle = (frame: VideoCandidate) => {
    if (selected.includes(frame)) setSelected(selected.filter(item => item !== frame));
    else if (selected.length < capacity) { setSelected([...selected, frame]); setError(''); }
    else setError(zh ? `当前会话还可加入 ${capacity} 张，请先取消部分选择。` : `Only ${capacity} slots remain. Deselect a frame first.`);
  };
  const jump = (value: number) => {
    if (!media || !Number.isFinite(value)) return;
    const clamped = Math.min(Math.max(value, 0), Math.max(0, media.duration - 0.01));
    setTime(clamped);
    if (preview.current) { preview.current.pause(); preview.current.currentTime = clamped; }
  };
  const addCurrent = async () => {
    if (!media || busy || !ready) return;
    if (selected.length >= capacity) { setError(zh ? '参考图名额已满，请先取消部分选择。' : 'No slots left. Deselect a frame first.'); return; }
    setBusy(true); setError(''); preview.current?.pause();
    try {
      const currentTime = preview.current?.currentTime ?? time;
      const existing = candidates.find(frame => Math.abs(frame.time - currentTime) < 0.03);
      const frame = existing || await media.candidate(currentTime);
      cancellation.current?.signal.throwIfAborted();
      if (!existing) setCandidates(items => [...items, frame].sort((a, b) => a.time - b.time));
      setSelected(items => items.includes(frame) ? items : [...items, frame]);
    } catch (reason) { if (!cancellation.current?.signal.aborted) setError(String(reason)); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!media || !ready || busy || !selected.length) return;
    setBusy(true); setError(''); preview.current?.pause();
    try {
      const references: ModelingReference[] = [];
      for (const frame of [...selected].sort((a, b) => a.time - b.time)) references.push(await media.reference(frame.time, mode));
      cancellation.current?.signal.throwIfAborted();
      onConfirm(references);
    } catch (reason) { if (!cancellation.current?.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const button = 'border border-[var(--line)] px-3 py-2 text-xs disabled:opacity-40';
  return (
    <dialog ref={dialog} onCancel={event => { event.preventDefault(); onCancel(); }}
      aria-labelledby="video-picker-title" className="fixed inset-0 m-auto max-h-[92vh] w-[760px] max-w-[94vw] overflow-auto border border-[var(--line)] bg-[var(--panel)] p-4 text-[var(--text)] backdrop:bg-black/60">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="video-picker-title" className="text-sm font-medium">{zh ? '选择视频参考帧' : 'Choose video reference frames'}</h2>
          <p className="truncate text-xs text-[var(--muted-text)]">{file.name}</p>
        </div>
        <button type="button" className={button} onClick={onCancel}>{zh ? '取消' : 'Cancel'}</button>
      </div>
      {media && <video ref={preview} src={media.url} controls muted playsInline preload="auto"
        onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
        className="mx-auto h-[24vh] min-h-28 w-full bg-black object-contain" />}
      {!ready && !error && <output className="my-3 block text-xs">{zh ? '正在分析画面…' : 'Analyzing frames…'} {Math.round(progress * 100)}%</output>}
      {ready && <>
        <div className="my-3 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs">{zh ? '参考重点' : 'Reference focus'}
            <select value={mode} disabled={busy} onChange={event => reselect(event.target.value as SelectionMode, target)} className="bg-[var(--raised)] p-2" aria-label={zh ? '参考重点' : 'Reference focus'}>
              <option value="form">{zh ? '外形与不同视角' : 'Form and viewpoints'}</option>
              <option value="motion">{zh ? '姿态与运动变化' : 'Pose and motion'}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs">{zh ? '自动选帧上限' : 'Auto-selection limit'}
            <select value={target} disabled={busy} onChange={event => reselect(mode, Number(event.target.value))} className="bg-[var(--raised)] p-2" aria-label={zh ? '自动选帧上限' : 'Auto-selection limit'}>
              {[8, 10, 12].map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          <button type="button" disabled={busy} className={button} onClick={() => reselect(mode, target)}>{zh ? '重新自动选择' : 'Select automatically'}</button>
        </div>
        <p className="mb-2 text-xs text-[var(--muted-text)]">{zh ? `已选 ${selected.length} 张 · 最多可加入 ${capacity} 张。已过滤相似或模糊画面；有效画面不足时保留更少。点击缩略图可增减选择。` : `${selected.length} selected · ${capacity} slots available. Similar or blurry frames are filtered; fewer may remain. Click thumbnails to adjust.`}</p>
        <div className="grid max-h-[26vh] grid-cols-4 gap-2 overflow-auto sm:grid-cols-6" aria-label={zh ? '候选参考帧' : 'Candidate frames'}>
          {candidates.map(frame => <button key={frame.time} type="button" disabled={busy} aria-pressed={selected.includes(frame)}
            aria-label={`${zh ? '参考帧' : 'Frame'} ${frame.time.toFixed(2)}s`} onClick={() => toggle(frame)}
            className={`border-2 p-0.5 text-xs ${selected.includes(frame) ? 'border-[var(--primary)] bg-[var(--signal-soft)]' : 'border-transparent'}`}>
            {/* oxlint-disable-next-line next/no-img-element -- Local frame previews. */}
            <img src={frame.thumbnail} alt="" className="aspect-video w-full object-contain" />
            <span>{selected.includes(frame) ? '✓ ' : ''}{frame.time.toFixed(2)}s</span>
          </button>)}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input type="range" min={0} max={Math.max(0, (media?.duration || 0) - 0.01)} step="0.01" value={time} disabled={busy}
            onChange={event => jump(Number(event.target.value))} aria-label={zh ? '视频时间轴' : 'Video timeline'} className="min-w-40 flex-1 accent-[var(--primary)]" />
          <label className="text-xs">{zh ? '秒' : 'Seconds'} <input type="number" min={0} max={media?.duration} step="0.01" value={Number(time.toFixed(2))} disabled={busy}
            onChange={event => jump(Number(event.target.value))} aria-label={zh ? '补选时间（秒）' : 'Frame time (seconds)'} className="w-20 border border-[var(--line)] bg-[var(--raised)] p-2" /></label>
          <button type="button" disabled={busy} onClick={() => void addCurrent()} className={button}>{zh ? '补选当前画面' : 'Add current frame'}</button>
        </div>
      </>}
      {error && <p role="alert" className="my-3 text-xs text-[var(--danger)]">{error}</p>}
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[10px] text-[var(--muted-text)]">{zh ? '在本地处理视频，提交建模时仅发送选中的图片。' : 'Video is processed locally. Only selected images are sent when you submit.'}</p>
        <button type="button" disabled={!ready || busy || !selected.length || selected.length > capacity} onClick={() => void confirm()}
          className="shrink-0 bg-[var(--primary)] px-4 py-2 text-xs text-[var(--primary-foreground)] disabled:opacity-40">
          {busy ? zh ? '处理中…' : 'Processing…' : zh ? `加入 ${selected.length} 张参考帧` : `Add ${selected.length} reference frames`}
        </button>
      </div>
    </dialog>
  );
}
