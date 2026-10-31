'use client';

import { useEffect, useRef, useState } from 'react';
import { cancelCanvas, generateCanvas, getCanvasCapabilities, loadCanvasContent, saveCanvasContent, MAX_CANVAS_CARDS, type CanvasContent } from '@/lib/canvas-content';
import { imageReference, referenceBytes, type ModelingReference } from '@/lib/reference-media';

export function useCanvasContent(sessionId: string, designMode?: string, designPreset?: DesignPresetOverrides) {
  const [cards, setCards] = useState<CanvasContent[]>([]);
  const current = useRef(cards);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [capabilities, setCapabilities] = useState<CanvasCapabilities>();
  const [selected, setSelected] = useState<string[]>([]);
  const [running, setRunning] = useState<Record<string, string>>({});
  const active = useRef(new Map<string, string>());
  const mounted = useRef(false);
  const loaded = useRef(false);
  const saveSequence = useRef(0);
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    mounted.current = true;
    void loadCanvasContent(sessionId).then(value => {
      if (!mounted.current) return;
      current.current = value; setCards(value); loaded.current = true; setReady(true);
    }).catch(reason => { if (mounted.current) setError(reason.message); });
    void getCanvasCapabilities().then(value => { if (mounted.current) setCapabilities(value); }).catch(() => {});
    const activeRequests = active.current;
    const preserve = () => {
      if (loaded.current) void saveCanvasContent(sessionId, current.current).catch(() => {});
      for (const requestId of activeRequests.values()) void cancelCanvas(requestId).catch(() => {});
    };
    window.addEventListener('pagehide', preserve);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', preserve);
      preserve();
    };
  }, [sessionId]);

  useEffect(() => {
    if (!ready) return;
    const sequence = ++saveSequence.current;
    const timer = setTimeout(() => {
      void saveCanvasContent(sessionId, cards).then(() => {
        if (mounted.current && sequence === saveSequence.current) setError('');
      }).catch(reason => { if (mounted.current) setError(reason.message); });
    }, 250);
    return () => clearTimeout(timer);
  }, [cards, ready, sessionId]);

  const replace = (value: CanvasContent[]) => { current.current = value; setCards(value); };
  const update = (id: string, patch: Partial<CanvasContent>) => replace(current.current.map(card => card.id === id ? { ...card, ...patch } : card));
  const add = (card: CanvasContent) => {
    if (!ready) throw new Error('画布尚未加载 / Canvas is still loading');
    if (current.current.length >= MAX_CANVAS_CARDS) throw new Error(`每个画布最多 ${MAX_CANVAS_CARDS} 个内容卡片 / Canvas card limit reached`);
    replace([...current.current, card]);
    return card;
  };
  const remove = (id: string) => {
    if (active.current.has(id)) return;
    replace(current.current.filter(card => card.id !== id).map(card => ({ ...card, sourceIds: card.sourceIds.filter(source => source !== id) })));
    setSelected(value => value.filter(source => source !== id));
  };
  const toggle = (id: string) => setSelected(value => value.includes(id) ? value.filter(source => source !== id) : [...value, id]);
  const run = async (id: string) => {
    const card = current.current.find(item => item.id === id);
    if (!card?.operation || active.current.has(id)) return;
    const requestId = crypto.randomUUID();
    active.current.set(id, requestId); setRunning(Object.fromEntries(active.current));
    setCardErrors(value => ({ ...value, [id]: '' }));
    try {
      if (!card.prompt.trim()) throw new Error('请输入生成指令 / Enter a prompt');
      const sources = current.current.filter(source => card.sourceIds.includes(source.id));
      const references: ModelingReference[] = [];
      const sourceText: string[] = [];
      for (const source of sources) {
        if (source.kind === 'video') references.push(...(source.frames || []).map(frame => ({ ...frame, id: crypto.randomUUID() })));
        else if (source.imageUrl) {
          const [header, base64] = source.imageUrl.split(',');
          const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
          references.push(await imageReference(new File([bytes], source.title.slice(0, 120), { type: header.slice(5, header.indexOf(';')) })));
        } else if (source.text) sourceText.push(`${source.title}\n${source.text}`);
      }
      if (references.length > 16 || references.reduce((sum, reference) => sum + referenceBytes(reference), 0) > 16 * 1024 * 1024) throw new Error('参考最多 16 张图片或视频帧，总计 16 MB / Too many references');
      if (active.current.get(id) !== requestId || !mounted.current) return;
      const result = await generateCanvas({ requestId, kind: card.operation, prompt: card.prompt, references, sourceText: sourceText.join('\n\n'), designMode, designPreset });
      if (mounted.current && active.current.get(id) === requestId) {
        update(id, { text: result.text, imageUrl: result.imageUrl, model: result.model });
        // Persist large generated outputs immediately; typing remains debounced.
        await saveCanvasContent(sessionId, current.current).catch(reason => { if (mounted.current) setError(reason.message); });
      }
    } catch (reason) {
      if (mounted.current && active.current.get(id) === requestId) setCardErrors(value => ({ ...value, [id]: reason instanceof Error ? reason.message : '生成失败 / Generation failed' }));
    } finally {
      if (active.current.get(id) === requestId) active.current.delete(id);
      if (mounted.current) setRunning(Object.fromEntries(active.current));
    }
  };
  const stop = async (id: string) => {
    const requestId = active.current.get(id);
    if (!requestId) return;
    // Also handles cancellation while local reference images are being prepared.
    active.current.delete(id); setRunning(Object.fromEntries(active.current));
    setCardErrors(value => ({ ...value, [id]: '已停止 / Stopped' }));
    await cancelCanvas(requestId).catch(() => {});
  };
  return { cards, ready, error, setError, capabilities, selected, running, cardErrors, add, update, remove, toggle, run, stop };
}
