import type { Object3D } from 'three';
import type { GeometrySource } from '@/components/primitive-generator';
import type { RhinoSnapshot } from '@/components/rhino-live-view';

export function geometrySources(
  files: string[],
  liveRhino: boolean,
  snapshot: RhinoSnapshot | undefined,
  read3dm: (file: string) => Promise<Object3D>,
): GeometrySource[] {
  const sources: GeometrySource[] = files
    .filter((f) => /\.(3dm|blend|adbrep)$/i.test(f))
    .map((file) => ({
      id: file,
      name: file,
      generate: async () => {
        const { fromRhinoScene, fromLiveSnapshot } =
          await import('./primitive-import');
        if (/\.3dm$/i.test(file))
          return fromRhinoScene(await read3dm(file), file);
        if (!window.modelingDesktop)
          throw new Error('请在桌面版读取本机模型。');
        const data = /\.blend$/i.test(file)
          ? await window.modelingDesktop.getBlenderSnapshot(file)
          : await window.modelingDesktop.getBrepSnapshot(file);
        if ('unchanged' in data) throw new Error('没有可读取的几何，请重试。');
        return fromLiveSnapshot(data, file);
      },
    }));
  if (liveRhino && snapshot)
    sources.unshift({
      id: 'live-rhino',
      name: snapshot.name || '当前 Rhino 文档',
      generate: async () => {
        const { fromLiveSnapshot } = await import('./primitive-import');
        return fromLiveSnapshot(snapshot);
      },
    });
  return sources;
}
