'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  attachCanvasDocument,
  loadCanvasDocument,
  saveDocument,
  type StudioDocument,
} from '@/lib/primitive-library';

export function useCanvasPrimitives(key: string, enabled: boolean) {
  const [bound, setBound] = useState<{
    key: string;
    doc: StudioDocument | null;
  } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const active = useRef<string | null>(null);
  const current = useRef<StudioDocument | null>(null);
  useEffect(() => {
    function cleared(event: Event) {
      const prefix = (event as CustomEvent<string>).detail;
      if (enabled && key.startsWith(prefix)) setRetry(n => n + 1);
    }
    window.addEventListener('adify:primitive-session-cleared', cleared);
    return () => window.removeEventListener('adify:primitive-session-cleared', cleared);
  }, [enabled, key]);
  useEffect(() => {
    if (!enabled) return;
    active.current = key;
    current.current = null;
    let cancelled = false;
    loadCanvasDocument(key)
      .then((doc) => {
        if (cancelled) return;
        setError('');
        current.current = doc;
        setBound({ key, doc });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
      active.current = null;
    };
  }, [key, enabled, retry]);

  const attach = useCallback(
    async (doc: StudioDocument) => {
      if (active.current !== key) throw new Error('画布已经切换。');
      await attachCanvasDocument(key, doc, true);
      if (active.current !== key) return;
      current.current = doc;
      setBound({ key, doc });
    },
    [key],
  );
  const update = useCallback(
    async (doc: StudioDocument) => {
      const previous = current.current?.project;
      if (!previous || active.current !== key || previous.id !== doc.project.id)
        throw new Error('模型已经切换，请重新选择。');
      if (
        doc.project.snapshots.length !== previous.snapshots.length + 1 ||
        doc.project.snapshots.at(-2)?.id !== previous.snapshots.at(-1)?.id
      )
        throw new Error('基准快照已更新，请重新选择后再修改。');
      await saveDocument(doc, previous.snapshots.at(-1)!.id);
      if (
        active.current === key &&
        current.current?.project.id === doc.project.id
      ) {
        current.current = doc;
        setBound({ key, doc });
      }
    },
    [key],
  );
  return {
    doc: enabled && bound?.key === key ? bound.doc : null,
    ready: enabled && bound?.key === key,
    attach,
    update,
    error,
    reload: () => setRetry((n) => n + 1),
  };
}
