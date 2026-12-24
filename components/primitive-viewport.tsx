'use client';

import { memo, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { OrthographicCamera } from 'three';
import { resolveParts, type Part } from '@/lib/primitive-model';
import { assemblyBounds, fitInspectionCamera, paintCpuScene, paper, prepareCpuMeshes } from './primitive-projection';
import { PrimitiveStage, type StageProps } from './primitive-stage';

export type ViewportCapture = Pick<PrimitiveStage, 'renderPng'>;
export function PrimitiveViewport({ ref, ...props }: StageProps & { ref?: Ref<ViewportCapture> }) {
  const container = useRef<HTMLDivElement>(null);
  const stage = useRef<PrimitiveStage | null>(null);
  useImperativeHandle(ref, () => ({
    renderPng: async () => {
      if (!stage.current) throw new Error('三维视图尚未就绪。');
      return stage.current.renderPng();
    },
  }), []);
  useEffect(() => {
    if (!container.current) return;
    const instance = new PrimitiveStage(container.current);
    stage.current = instance;
    return () => { instance.dispose(); stage.current = null; };
  }, []);
  useEffect(() => { stage.current?.update(props); }, [props]);
  // The 3D surface itself handles the arrow, zoom, and fit keys.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  return <div ref={container} data-primitive-viewport="" className={props.className} role="application" tabIndex={0} aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - F"
    aria-label={props.language === 'en' ? '3D primitive viewport. Drag to orbit, scroll to zoom; F to fit.' : '素体三维视图；拖动旋转，滚轮缩放，F 适配视图。'}
    style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', touchAction: 'none', background: paper }} />;
}

/** Real timeline previews without allocating one GPU context per version. */
export const PrimitiveThumbnail = memo(function PrimitiveThumbnail({ parts, className }: { parts: Part[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (!ctx) return;
    let scene: { bounds: ReturnType<typeof assemblyBounds>; meshes: ReturnType<typeof prepareCpuMeshes> } | undefined;
    let visible = false;
    let lastWidth = 0, lastHeight = 0;
    const camera = new OrthographicCamera();
    function paint() {
      if (!canvas || !ctx || !visible) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
      if (lastWidth === pixelWidth && lastHeight === pixelHeight) return;
      lastWidth = canvas.width = pixelWidth;
      lastHeight = canvas.height = pixelHeight;
      if (!scene) {
        const world = resolveParts(parts);
        scene = { bounds: assemblyBounds(world), meshes: prepareCpuMeshes(world) };
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fitInspectionCamera(camera, scene.bounds, width / height, 1.16);
      paintCpuScene(ctx, scene.meshes, camera, scene.bounds, width, height, false);
    }
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    // Resizing and scrolling the active step into view can queue multiple
    // crossings in a single frame. Only the final one describes this tile.
    const visibility = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      paint();
    }, { root: canvas.closest('.pc-track'), rootMargin: '160px' });
    visibility.observe(canvas);
    return () => { observer.disconnect(); visibility.disconnect(); };
  }, [parts]);
  return <canvas ref={ref} className={className} aria-hidden="true" style={{ display: 'block', width: '100%', height: '100%' }} />;
});
