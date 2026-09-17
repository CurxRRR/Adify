'use client';

import { useEffect, useState } from 'react';
import type { RhinoSnapshot } from './rhino-live-view';

export function useBlenderLive(file?: string) {
  const [state, setState] = useState<{ file?: string; snapshot?: RhinoSnapshot; status: string }>({ status: '等待 Blender 模型' });
  useEffect(() => {
    if (!file) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let revision: string | undefined;
    const poll = async () => {
      try {
        if (!window.modelingDesktop?.getBlenderSnapshot) throw new Error('请重启桌面版以连接 Blender 预览');
        const data = await window.modelingDesktop.getBlenderSnapshot(file, revision);
        if (disposed) return;
        revision = data.revision;
        setState(current => ({ file, snapshot: 'unchanged' in data ? current.snapshot : data, status: 'Blender · 已同步保存的几何' }));
      } catch (error) {
        if (!disposed) setState(current => ({ file, snapshot: current.file === file ? current.snapshot : undefined, status: error instanceof Error && error.message.includes('重启') ? error.message : '等待 Blender 几何预览…' }));
      } finally {
        if (!disposed) timer = setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [file]);
  return state.file === file ? state : { snapshot: undefined, status: '正在读取 Blender 模型…' };
}
