'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { GeometryDepth } from './types';

type ThreeSceneProps = {
  selectedObjectId: string;
  onSelect: (id: string) => void;
  showGrid: boolean;
  showAxes: boolean;
  complexity: number;
  depth: GeometryDepth;
  displayQuality: 'standard' | 'high';
  previewActive: boolean;
};

type Segment = {
  id: string;
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
};

const mainBranches = [
  { id: 'branch-east', end: new THREE.Vector3(4.3, 3.7, 0.8), tips: [[6.5, 2.5, 2.2], [6.8, 2.1, -0.2], [5.6, 2.7, -2.1]] },
  { id: 'branch-north', end: new THREE.Vector3(0.5, 4.0, -4.0), tips: [[2.0, 2.5, -6.0], [-1.4, 2.1, -6.4], [0.3, 2.7, -6.8]] },
  { id: 'branch-west', end: new THREE.Vector3(-4.2, 3.5, 0.2), tips: [[-6.3, 2.4, 2.1], [-6.8, 2.2, -0.2], [-5.5, 2.6, -2.1]] },
  { id: 'assembly', end: new THREE.Vector3(-0.4, 3.4, 4.2), tips: [[-2.0, 2.2, 6.1], [0.2, 2.0, 6.8], [2.1, 2.5, 5.8]] },
  { id: 'assembly', end: new THREE.Vector3(3.0, 3.8, -2.4), tips: [[4.8, 2.3, -4.3], [5.8, 2.6, -2.8], [3.8, 2.4, -5.4]] },
] as const;

function cylinderBetween(segment: Segment, radialSegments: number, selected: boolean, preview: boolean) {
  const direction = segment.end.clone().sub(segment.start);
  const length = direction.length();
  const geometry = new THREE.CylinderGeometry(segment.radius * 0.72, segment.radius, length, radialSegments, 1, false);
  const material = new THREE.MeshStandardMaterial({
    color: selected ? 0x2563eb : preview ? 0xc95b3d : 0x9aa9ad,
    roughness: 0.72,
    metalness: 0.04,
    transparent: preview,
    opacity: preview ? 0.62 : 1,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(segment.start).add(segment.end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.userData.objectId = segment.id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry, 24),
    new THREE.LineBasicMaterial({ color: selected ? 0x1d4ed8 : preview ? 0x8d3f2b : 0x3e5960, transparent: true, opacity: preview ? 0.48 : 0.68 }),
  );
  mesh.add(outline);
  return mesh;
}

export function ThreeScene(props: ThreeSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(props.onSelect);
  const { selectedObjectId, showGrid, showAxes, complexity, depth, displayQuality, previewActive } = props;
  const smokeTest = typeof window !== 'undefined' && window.modelingDesktop?.smokeTest;

  useEffect(() => {
    onSelectRef.current = props.onSelect;
  }, [props.onSelect]);

  useEffect(() => {
    if (smokeTest) return;
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xedf2f2);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(12, 10, 15);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, displayQuality === 'high' ? 2 : 1.4));
    renderer.shadowMap.enabled = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 2.2, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 7;
    controls.maxDistance = 34;
    controls.maxPolarAngle = Math.PI * 0.48;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd2d9, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 3.5);
    key.position.set(8, 14, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: 0xe9eeee, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    if (showGrid) {
      const grid = new THREE.GridHelper(28, 28, 0x769096, 0xcad7d8);
      grid.material.transparent = true;
      grid.material.opacity = 0.38;
      scene.add(grid);
    }

    const boundaryPoints = Array.from({ length: 65 }, (_, index) => {
      const angle = (index / 64) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(angle) * 8.2, 0.025, Math.sin(angle) * 8.2);
    });
    const boundary = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(boundaryPoints),
      new THREE.LineBasicMaterial({ color: 0xc95b3d, transparent: true, opacity: 0.58 }),
    );
    scene.add(boundary);
    if (showAxes) {
      const axes = new THREE.AxesHelper(2.2);
      axes.position.set(-7.5, 0.02, 6.5);
      scene.add(axes);
    }

    const structure = new THREE.Group();
    structure.rotation.y = -0.15;
    scene.add(structure);

    const core = new THREE.Vector3(0, 3.2, 0);
    const segments: Segment[] = [
      { id: 'core', start: new THREE.Vector3(0, 0.15, 0), end: core, radius: 0.48 },
    ];
    const secondaryCount = depth === 'concept' ? 1 : Math.max(2, Math.round(complexity / 34));
    mainBranches.forEach((branch) => {
      segments.push({ id: branch.id, start: core, end: branch.end, radius: 0.34 });
      branch.tips.slice(0, secondaryCount).forEach((tip) => {
        segments.push({ id: branch.id === 'assembly' ? 'supports' : branch.id, start: branch.end, end: new THREE.Vector3(...tip), radius: 0.19 });
      });
    });

    if (depth === 'detail') {
      const ringGeometry = new THREE.TorusGeometry(0.72, 0.08, 10, 42);
      const ring = new THREE.Mesh(ringGeometry, new THREE.MeshStandardMaterial({ color: 0x667483, metalness: 0.22, roughness: 0.5 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.copy(core);
      ring.userData.objectId = 'core';
      structure.add(ring);
    }

    const selectable: THREE.Object3D[] = [];
    const radialSegments = displayQuality === 'high' ? 24 : 12;
    segments.forEach((segment) => {
      const selected = segment.id === selectedObjectId;
      const mesh = cylinderBetween(segment, radialSegments, selected, previewActive && segment.id === 'assembly');
      structure.add(mesh);
      selectable.push(mesh);
    });

    const nodeMaterial = new THREE.MeshStandardMaterial({ color: 0x6f7b88, roughness: 0.6 });
    const nodePoints = [core, ...mainBranches.map((branch) => branch.end)];
    nodePoints.forEach((point, index) => {
      const node = new THREE.Mesh(new THREE.SphereGeometry(index === 0 ? 0.58 : 0.3, radialSegments, radialSegments), nodeMaterial.clone());
      node.position.copy(point);
      node.userData.objectId = index === 0 ? 'core' : mainBranches[index - 1].id;
      node.castShadow = true;
      structure.add(node);
      selectable.push(node);
    });

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerStart = { x: 0, y: 0 };
    const onPointerDown = (event: PointerEvent) => {
      pointerStart = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 5) return;
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(selectable, false)[0];
      const id = hit?.object.userData.objectId as string | undefined;
      if (id) onSelectRef.current(id);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let animation = 0;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      animation = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelAnimationFrame(animation);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [complexity, depth, displayQuality, previewActive, selectedObjectId, showAxes, showGrid, smokeTest]);

  if (smokeTest) {
    return <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">三维渲染器冒烟测试占位</div>;
  }

  return <div ref={containerRef} className="absolute inset-0" aria-label="可旋转和缩放的三维分支结构视图" />;
}
