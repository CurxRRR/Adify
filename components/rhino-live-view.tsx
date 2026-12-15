'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { fitModelCamera } from '@/lib/model-framing';
import { bindGestureControls } from '@/lib/gesture-control';

type RhinoObject = {
  id: string; revision: string; name: string; kind: 'mesh' | 'curve' | 'point';
  positions: number[]; indices: number[]; color: [number, number, number]; normals?: number[];
};
export type RhinoSnapshot = {
  documentId: string; name: string; units: string; revision: string;
  objects: RhinoObject[]; skipped: { id: string; reason: string }[]; vertexCount: number;
};

export function useRhinoLive(enabled: boolean, continuous = true) {
  const [snapshot, setSnapshot] = useState<RhinoSnapshot>();
  const [status, setStatus] = useState('连接 Rhino…');
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let revision: string | undefined;
    const poll = async () => {
      try {
        const result = window.modelingDesktop
          ? await window.modelingDesktop.getRhinoSnapshot(revision)
          : await fetch(`http://127.0.0.1:8765/api/rhino/snapshot?revision=${revision || ''}`, { signal: AbortSignal.timeout(50000) }).then(async response => {
            if (!response.ok) throw new Error('Rhino MCP 未连接');
            return response.json() as Promise<RhinoSnapshot | { unchanged: true; revision: string }>;
          });
        if (disposed) return;
        revision = result.revision;
        if (!('unchanged' in result)) setSnapshot(result);
        setStatus('实时同步 · Rhino');
      } catch {
        if (!disposed) setStatus('同步中断 · 请在 Rhino 运行 mcpstart');
      } finally {
        if (!disposed && continuous) timer = setTimeout(poll, 1000);
      }
    };
    void poll();
    return () => { disposed = true; clearTimeout(timer); };
  }, [continuous, enabled]);
  return { snapshot, status };
}

type Props = { snapshot?: RhinoSnapshot; theme: string; cameraView: string; interactive?: boolean; source?: 'rhino' | 'blender' | 'brep'; language?: 'zh' | 'en' };
type RenderObject = THREE.Mesh | THREE.Line | THREE.LineSegments | THREE.Points;

export function RhinoLiveView({ snapshot, theme, cameraView, interactive = true, source = 'rhino', language = 'zh' }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const engine = useRef<{ update: (data?: RhinoSnapshot) => void; view: (direction: string) => void; fit: () => void } | null>(null);
  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { host.textContent = '无法启动三维视窗'; return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    root.rotation.x = -Math.PI / 2;
    scene.add(root);
    if (source !== 'blender') {
      scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.8));
      const light = new THREE.DirectionalLight(0xffffff, 2.5);
      light.position.set(2, 4, 3);
      scene.add(light);
    }
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1e7);
    camera.position.set(15, 12, 15);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enabled = interactive;
    controls.enablePan = true;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    const unbindGestures = interactive ? bindGestureControls(camera, controls) : undefined;
    controls.enableDamping = true;
    const objects = new Map<string, { revision: string; object: RenderObject }>();
    let documentId = '';
    let fitted = false;
    const fittedBounds = new THREE.Box3();
    const bounds = () => new THREE.Box3().setFromObject(root);
    const fit = () => {
      const box = bounds();
      if (box.isEmpty()) return;
      const vector = camera.position.clone().sub(controls.target).normalize();
      const framing = fitModelCamera(camera, box, vector, interactive ? 1.2 : 1.35);
      if (!framing) return;
      controls.target.copy(framing.center);
      controls.update();
      fitted = true;
      fittedBounds.copy(box).expandByScalar(framing.radius * 0.3);
    };
    const view = (value: string) => {
      const vectors: Record<string, number[]> = { perspective: [1, 0.8, 1], top: [0, 1, 0.001], bottom: [0, -1, 0.001], front: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0] };
      const v = vectors[value] || vectors.perspective;
      const distance = Math.max(camera.position.distanceTo(controls.target), 1);
      camera.position.copy(controls.target).addScaledVector(new THREE.Vector3(...v).normalize(), distance);
      controls.update();
      fit();
    };
    const disposeObject = (object: RenderObject) => {
      root.remove(object);
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => material.dispose());
    };
    const update = (data?: RhinoSnapshot) => {
      if (!data) return;
      if (documentId !== data.documentId) {
        objects.forEach(entry => disposeObject(entry.object)); objects.clear();
        documentId = data.documentId; fitted = false;
      }
      const ids = new Set(data.objects.map(object => object.id));
      objects.forEach((entry, id) => { if (!ids.has(id)) { disposeObject(entry.object); objects.delete(id); } });
      if (!ids.size) fitted = false;
      for (const item of data.objects) {
        if (objects.get(item.id)?.revision === item.revision) continue;
        const previous = objects.get(item.id);
        if (previous) disposeObject(previous.object);
        let geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(item.positions, 3));
        const color = source === 'blender'
          ? new THREE.Color(theme === 'dark' ? 0xd8dedb : 0x354b48)
          : new THREE.Color().setRGB(...item.color.map(value => value / 255) as [number, number, number], THREE.SRGBColorSpace);
        let object: RenderObject;
        if (item.kind === 'mesh') {
          geometry.setIndex(item.indices);
          if (source === 'blender') {
            // Omit coplanar triangulation diagonals while retaining curved mesh edges.
            const edges = new THREE.EdgesGeometry(geometry, 1);
            geometry.dispose();
            object = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color, toneMapped: false }));
          } else {
            if (item.normals?.length === item.indices.length * 3) {
              const indexed = geometry;
              geometry = indexed.toNonIndexed();
              indexed.dispose();
              geometry.setAttribute('normal', new THREE.Float32BufferAttribute(item.normals, 3));
            } else geometry.computeVertexNormals();
            object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
          }
        } else if (item.kind === 'curve') {
          object = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color }));
        } else {
          object = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size: 5, sizeAttenuation: false }));
        }
        object.name = item.name; root.add(object); objects.set(item.id, { object, revision: item.revision });
      }
      if (objects.size && (!interactive || !fitted || !fittedBounds.containsBox(bounds()))) fit();
    };
    engine.current = { update, view, fit };
    const observer = new ResizeObserver(() => {
      const width = Math.max(host.clientWidth, 1), height = Math.max(host.clientHeight, 1);
      renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix();
      fit();
    });
    observer.observe(host);
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    return () => {
      engine.current = null; observer.disconnect(); renderer.setAnimationLoop(null);
      unbindGestures?.();
      objects.forEach(entry => disposeObject(entry.object)); controls.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [interactive, source, theme]);
  useEffect(() => { engine.current?.view(cameraView); }, [cameraView, interactive, source, theme]);
  useEffect(() => { engine.current?.update(snapshot); }, [snapshot, interactive, source, theme]);
  return <div className="relative size-full" data-live-source={source} data-display-mode={source === 'blender' ? 'wireframe' : 'shaded'} data-camera-view={cameraView} data-object-count={snapshot?.objects.length ?? 0} data-theme={theme}>
    <div ref={mount} className="size-full" />
    {interactive && <button type="button" onClick={() => engine.current?.fit()} className="model-fit-view">{language === 'zh' ? '适合窗口' : 'Fit view'}</button>}
  </div>;
}
