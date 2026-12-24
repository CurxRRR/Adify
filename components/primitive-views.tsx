'use client';

import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { ModelViewLayout, type CameraView } from './model-view-layout';
import {
  assemblyBounds,
  fitInspectionCamera,
  paintCpuScene,
  placePart,
  prepareCpuMeshes,
} from './primitive-projection';
import { resolveParts, type Part, type Vec3 } from '@/lib/primitive-model';
import { previewShape, previewShapeKey } from '@/lib/primitive-geometry';
import type { StudyOverlay } from '@/lib/design-study';

const axes: Record<CameraView, Vec3> = {
  perspective: [1.25, 0.88, 1.75],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  front: [0, 0, 1],
};
type ProjectionData = { items: Part[]; bounds: THREE.Box3 };

// All four engineering views share one scene and WebGL context. They differ
// only in projection; instance indices map back to the same editable part IDs.
export class Projections {
  private renderer?: THREE.WebGLRenderer | null;
  private scene = new THREE.Scene();
  private material = new THREE.MeshStandardMaterial({
    roughness: 0.61,
    metalness: 0.18,
  });
  private meshes: THREE.InstancedMesh[] = [];
  private current?: ProjectionData;
  private cpu?: ReturnType<typeof prepareCpuMeshes>;
  constructor() {
    const key = new THREE.DirectionalLight(0xfff8e8, 2.15);
    key.position.set(-3, 6, 5);
    const fill = new THREE.DirectionalLight(0xc6deff, 1.1);
    fill.position.set(3, -2, -4);
    this.scene.add(
      new THREE.HemisphereLight(0xffffff, 0xbfcbd3, 1.7),
      key,
      fill,
    );
  }
  clear() {
    for (const mesh of this.meshes) {
      this.scene.remove(mesh);
      mesh.dispose();
      mesh.geometry.dispose();
    }
    this.meshes = [];
    this.current = undefined;
    this.cpu = undefined;
  }
  dispose() {
    this.clear();
    this.material.dispose();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = undefined;
  }
  load(data: ProjectionData) {
    if (this.current === data) return;
    this.clear();
    this.current = data;
    const buckets = new Map<string, Part[]>();
    for (const part of data.items) {
      const key = previewShapeKey(part);
      const list = buckets.get(key) ?? [];
      list.push(part);
      buckets.set(key, list);
    }
    const pose = new THREE.Object3D();
    for (const parts of buckets.values()) {
      const mesh = new THREE.InstancedMesh(
        previewShape(parts[0]),
        this.material,
        parts.length,
      );
      mesh.userData.parts = parts;
      parts.forEach((part, i) => {
        placePart(pose, part);
        mesh.setMatrixAt(i, pose.matrixWorld);
        mesh.setColorAt(i, new THREE.Color(part.color));
      });
      this.meshes.push(mesh);
      this.scene.add(mesh);
    }
  }
  draw(
    canvas: HTMLCanvasElement,
    camera: THREE.OrthographicCamera,
    data: ProjectionData,
    direction: CameraView,
  ) {
    const ctx = canvas.getContext('2d');
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!ctx || w < 1 || h < 1) return;
    this.load(data);
    camera.up.set(0, 1, 0);
    if (direction === 'top' || direction === 'bottom')
      camera.up.set(0, 0, direction === 'top' ? -1 : 1);
    fitInspectionCamera(
      camera,
      data.bounds,
      w / h,
      1.14,
      new THREE.Vector3(...axes[direction]).normalize(),
    );
    if (this.renderer === undefined) {
      const surface = document.createElement('canvas');
      try {
        const context = surface.getContext('webgl2', {
          alpha: true,
          antialias: true,
        });
        this.renderer = context
          ? new THREE.WebGLRenderer({
              canvas: surface,
              context,
              alpha: true,
              antialias: true,
            })
          : null;
      } catch {
        this.renderer = null;
      }
    }
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (this.renderer && !this.renderer.getContext().isContextLost()) {
      const r = this.renderer;
      if (
        r.domElement.width !== canvas.width ||
        r.domElement.height !== canvas.height
      )
        r.setSize(canvas.width, canvas.height, false);
      r.render(this.scene, camera);
      ctx.drawImage(r.domElement, 0, 0);
    } else {
      this.cpu ??= prepareCpuMeshes(data.items);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintCpuScene(ctx, this.cpu, camera, data.bounds, w, h, false);
    }
  }
  pick(camera: THREE.OrthographicCamera, x: number, y: number) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(2 * x - 1, 1 - 2 * y), camera);
    const hit = ray.intersectObjects(this.meshes, false)[0];
    return hit?.instanceId === undefined
      ? undefined
      : (hit.object.userData.parts[hit.instanceId] as Part).id;
  }
}

function Projection({
  renderer,
  data,
  direction,
  onPick,
}: {
  renderer: Projections;
  data: ProjectionData;
  direction: CameraView;
  onPick: (id: string | undefined, extend: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useMemo(() => new THREE.OrthographicCamera(), []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        renderer.draw(el, camera, data, direction),
      );
    };
    const observer = new ResizeObserver(redraw);
    observer.observe(el);
    redraw();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [renderer, camera, data, direction]);
  return (
    <button
      type="button"
      className="pw-projection"
      aria-label="选取此视图中的部件"
      onClick={(event) => {
        const bounds = canvas.current?.getBoundingClientRect();
        if (!bounds?.width || !bounds.height) return;
        const x = event.detail
          ? (event.clientX - bounds.left) / bounds.width
          : 0.5;
        const y = event.detail
          ? (event.clientY - bounds.top) / bounds.height
          : 0.5;
        onPick(renderer.pick(camera, x, y), event.shiftKey);
      }}
    >
      <canvas ref={canvas} data-visible-parts={data.items.length} />
    </button>
  );
}

export function PrimitiveViews({
  children,
  sessionId,
  language,
  parts,
  frameParts,
  selected,
  study,
  onSelect,
}: {
  children: ReactNode;
  sessionId: string;
  language: 'zh' | 'en';
  parts: Part[];
  frameParts?: Part[];
  selected: string[];
  study?: StudyOverlay;
  onSelect: (ids: string[]) => void;
}) {
  const shared = useMemo(() => new Projections(), []);
  useEffect(() => () => shared.dispose(), [shared]);
  const data = useMemo(() => {
    const scope = new Set(selected);
    const world = resolveParts(parts);
    const items = world
      .filter((p) => !study?.visible || study.visible.has(p.id))
      .map((p) => {
        const color =
          scope.has(p.id) || study?.focus?.has(p.id)
            ? '#cef20d'
            : study?.changed?.has(p.id)
              ? '#47c5e7'
              : p.color;
        return color === p.color ? p : { ...p, color };
      });
    const bounds = study?.cameraFrame
      ? new THREE.Box3(
          new THREE.Vector3(...study.cameraFrame.min),
          new THREE.Vector3(...study.cameraFrame.max),
        )
      : assemblyBounds(frameParts?.length ? resolveParts(frameParts) : world);
    return { items, bounds };
  }, [parts, frameParts, selected, study]);
  return (
    <ModelViewLayout
      key={sessionId}
      startWithFreeView={window.innerWidth < 700}
      sessionId={sessionId}
      language={language}
      renderView={(direction, interactive) =>
        interactive ? (
          children
        ) : (
          <Projection
            direction={direction}
            data={data}
            renderer={shared}
            onPick={(id, extend) => {
              if (!id) onSelect([]);
              else if (!extend) onSelect([id]);
              else
                onSelect(
                  selected.includes(id)
                    ? selected.filter((v) => v !== id)
                    : [...selected, id],
                );
            }}
          />
        )
      }
    />
  );
}
