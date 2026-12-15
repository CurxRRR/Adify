'use client';

import { useEffect, useRef, useState } from 'react';
import { createInterfaceOutputs, createInterfaceTaskOutput, readInterfaceSettings, type InterfaceSettings } from '@/lib/interface-design';
import type { CanvasContent } from '@/lib/canvas-content';
import { imageReference } from '@/lib/reference-media';
import type { useCanvasContent } from './use-canvas-content';
import type { InterfaceBatch } from './interface-design-card';

export function useInterfaceGeneration(content: ReturnType<typeof useCanvasContent>, language: 'zh' | 'en', onOutputs: (cards: CanvasContent[]) => void) {
  const settings = readInterfaceSettings(content.cards.find(card => card.templateRole === 'preview')?.interfaceSettings);
  const [batch, setBatch] = useState<InterfaceBatch | null>(null);
  const [importing, setImporting] = useState(false);
  const importActive = useRef(false);
  const active = useRef<{ cancelled: boolean; currentId?: string } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (active.current) active.current.cancelled = true; };
  }, []);
  const change = (patch: Partial<InterfaceSettings>) => content.update('interface-preview', card => ({ interfaceSettings: readInterfaceSettings({ ...readInterfaceSettings(card.interfaceSettings), ...patch }) }));
  const importStyles = async (files: File[]) => {
    if (!files.length || importActive.current || active.current || !content.ready) return;
    importActive.current = true; setImporting(true);
    try {
      if (files.length + settings.styleReferences.length > 4) throw new Error(language === 'zh' ? '最多添加 4 张风格参考图' : 'Use up to 4 style references');
      if (files.some(file => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) throw new Error(language === 'zh' ? '请选择 PNG、JPG 或 WebP 图片' : 'Use PNG, JPG or WebP images');
      const references = await Promise.all(files.map(file => imageReference(file)));
      if (mounted.current) change({ styleReferences: [...settings.styleReferences, ...references] });
    } catch (reason) {
      if (mounted.current) content.setError(reason instanceof Error ? reason.message : 'Import failed');
    } finally {
      importActive.current = false;
      if (mounted.current) setImporting(false);
    }
  };
  const execute = async (cards: CanvasContent[], taskId?: string) => {
    if (active.current || importActive.current || !content.ready) return;
    if (!cards.length) return;
    try { content.addMany(cards); }
    catch (reason) { content.setError(reason instanceof Error ? reason.message : 'Cannot add cards'); return; }
    onOutputs(cards);
    const run = { cancelled: false, currentId: undefined as string | undefined };
    active.current = run;
    let completed = 0;
    let status: InterfaceBatch['status'] = 'complete';
    setBatch({ completed, total: cards.length, status: 'running', taskId });
    try {
      for (const card of cards) {
        if (run.cancelled || !mounted.current) { status = 'stopped'; break; }
        run.currentId = card.id;
        const succeeded = await content.run(card.id);
        if (succeeded) completed++;
        if (run.cancelled || !mounted.current) { status = 'stopped'; break; }
        if (!succeeded) { status = 'error'; break; }
        setBatch({ completed, total: cards.length, status: 'running', taskId });
      }
    } finally {
      active.current = null;
      if (mounted.current) setBatch({ completed, total: cards.length, status, taskId });
    }
  };
  const generate = () => execute(createInterfaceOutputs(settings, language, () => crypto.randomUUID(), content.selected));
  const runTask = async (task: CanvasContent) => {
    if (active.current || importActive.current || !content.ready) return;
    try { await execute([createInterfaceTaskOutput(task, settings, content.cards, language, crypto.randomUUID())], task.id); }
    catch (reason) { content.setError(reason instanceof Error ? reason.message : 'Cannot start creative task'); }
  };
  const stop = async () => {
    const run = active.current;
    if (!run) return;
    run.cancelled = true;
    if (run.currentId) await content.stop(run.currentId);
  };
  return { settings, change, importStyles, importing, generate, runTask, stop, batch, busy: batch?.status === 'running' };
}
