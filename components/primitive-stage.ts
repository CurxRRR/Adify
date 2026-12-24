import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createPrimitiveGeometry } from '@/lib/primitive-geometry';
import { StudioLight, studioGeometry } from '@/lib/primitive-studio';
import type { StudyOverlay } from '@/lib/design-study';
import { paintStudy } from './design-annotations';
import { resolveParts, type Part, type PrimitiveKind } from '@/lib/primitive-model';
import { assemblyBounds, fitInspectionCamera, gridStep, paintCpuScene, paper, placePart, prepareCpuMeshes, screenPoint } from './primitive-projection';

export type StageProps = {
  parts: Part[]; selectedIds: string[]; onSelect: (ids: string[]) => void;
  frameParts?: Part[]; mode?: 'orbit' | 'select' | 'box'; showNames?: boolean; showRelations?: boolean;
  fitKey?: string | number; language?: 'zh' | 'en'; className?: string;
  fitChanges?: boolean;
  studio?: boolean; onGraphicsChange?: (available: boolean) => void;
  study?: StudyOverlay;
  viewDirection?: [number,number,number];
};

type Solid = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
type Bounds2D = { left: number; top: number; right: number; bottom: number };
const accent = '#667b45';
const unitCorners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new THREE.Vector3(x, y, z))));
const styleLayer = (canvas: HTMLCanvasElement) => Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });

function draftingGrid(groundColor = paper, gridColor = '#a8a696') {
  const positions: number[] = [], colors: number[] = [];
  const ground = new THREE.Color(groundColor), line = new THREE.Color(gridColor), shade = new THREE.Color();
  for (let i = -36; i <= 36; i++) {
    for (let j = -36; j < 36; j += 3) {
      for (const alongZ of [true, false]) {
        for (const end of [j, j + 3]) {
          positions.push(alongZ ? i : end, 0, alongZ ? end : i);
          const fade = 1 - THREE.MathUtils.smoothstep(Math.hypot(i, end), 4, 34);
          shade.copy(ground).lerp(line, fade * (i % 5 === 0 ? 0.50 : 0.29));
          colors.push(shade.r, shade.g, shade.b);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, depthWrite: false }));
}

export class PrimitiveStage {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly controls: OrbitControls;
  private readonly gl: THREE.WebGLRenderer | null;
  private contextLost = false;
  private readonly overlay = document.createElement('canvas');
  private readonly ink = this.overlay.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  private readonly observer: ResizeObserver;
  private readonly geometry = new Map<PrimitiveKind, THREE.BufferGeometry>();
  private readonly solids: Solid[] = [];
  private readonly baseMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly highlight = new THREE.MeshStandardMaterial({color:0xc3ef39,emissive:0x324a00,roughness:.45,metalness:.18});
  private readonly linked = new THREE.MeshStandardMaterial({color:0x4fd1e5,emissive:0x003948,roughness:.43,metalness:.23});
  private readonly ambient = new THREE.HemisphereLight(0xfffbf1, 0xb7bac1, 1.9);
  private readonly rim = new THREE.DirectionalLight(0xc2dcff, 1.5);
  private studio?: StudioLight;
  private studioShapes = new Map<string, THREE.BufferGeometry>();
  private readonly keyLight = new THREE.DirectionalLight(0xfff6e6, 2.15);
  private grid = draftingGrid();
  private groundColor = paper;
  private readonly floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16, depthWrite: false }));
  private readonly raycaster = new THREE.Raycaster();
  private parts: Part[] = [];
  private props?: StageProps;
  private bounds = assemblyBounds([]);
  private framing = this.bounds;
  private cpuMeshes: ReturnType<typeof prepareCpuMeshes> | null = null;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private pending = 0;
  private resizeFrame = 0;
  private drag: { id: number; start: THREE.Vector2; end: THREE.Vector2; box: boolean; shifted: boolean } | null = null;

  constructor(private host: HTMLDivElement) {
    const surface = document.createElement('canvas');
    // Do not instantiate a WebGLRenderer when WebGL is disabled in the desktop shell.
    const options = { antialias: true, alpha: false, powerPreference: 'high-performance' as const };
    let renderer: THREE.WebGLRenderer | null = null;
    try {
      const context = surface.getContext('webgl2', options) as WebGL2RenderingContext | null;
      if (context) renderer = new THREE.WebGLRenderer({ canvas: surface, context, ...options });
    } catch { /* A lost GPU or driver policy should not prevent editing. */ }
    this.gl = renderer;
    if (renderer) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      this.scene.background = new THREE.Color(paper);
      this.scene.add(this.ambient);
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.scene.add(this.keyLight, this.keyLight.target);
      this.floor.rotation.x = -Math.PI / 2;
      this.floor.receiveShadow = true;
      this.scene.add(this.grid, this.floor);
      styleLayer(surface);
      this.host.appendChild(surface);
      surface.addEventListener('webglcontextlost', this.onContextLost);
      surface.addEventListener('webglcontextrestored', this.onContextRestored);
    }
    this.host.dataset.renderer = renderer ? 'webgl' : 'cpu';
    styleLayer(this.overlay);
    this.host.appendChild(this.overlay);
    this.controls = new OrbitControls(this.camera, host);
    this.controls.minZoom = 0.075;
    this.controls.maxZoom = 30;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.rotateSpeed = 0.8;
    this.controls.addEventListener('change', this.requestDraw);
    host.addEventListener('pointerdown', this.down, true);
    host.addEventListener('pointermove', this.move, true);
    host.addEventListener('pointerup', this.up, true);
    host.addEventListener('pointercancel', this.cancel, true);
    host.addEventListener('lostpointercapture', this.cancel, true);
    host.addEventListener('keydown', this.key);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(host);
    this.resize();
  }

  update(props: StageProps) {
    const previous = this.props;
    this.props = props;
    if (props.onGraphicsChange !== previous?.onGraphicsChange) props.onGraphicsChange?.(!!this.gl && !this.contextLost);
    const palette = getComputedStyle(this.host);
    const ground = palette.getPropertyValue('--pc-stage-ground').trim() || paper;
    const restyle = this.groundColor !== ground;
    if (restyle) {
      this.groundColor = ground;
      this.host.style.background = props.studio ? '#000' : ground;
      this.scene.background = new THREE.Color(ground);
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
      this.grid = draftingGrid(ground,palette.getPropertyValue('--pc-stage-grid').trim() || '#a8a696');
      if (this.gl) this.scene.add(this.grid);
    }
    const studio = !!(this.gl && props.studio);
    const changeMode = !!previous?.studio !== !!props.studio;
    if (!previous || changeMode) this.host.style.background = props.studio ? '#000' : ground;
    if (this.gl && (!previous || changeMode || restyle)) {
      if (studio) this.studio ??= new StudioLight();
      this.scene.environment = studio ? this.studio!.environment : null;
      this.scene.background = studio ? this.studio!.background : new THREE.Color(ground);
      this.ambient.intensity = studio ? .33 : 1.9;
      this.keyLight.intensity = studio ? 2.7 : 2.15;
      this.grid.visible = this.floor.visible = !studio;
      if (studio) this.scene.add(this.rim, this.rim.target);
      else this.scene.remove(this.rim, this.rim.target);
      this.gl.toneMapping = studio ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      this.gl.toneMappingExposure = studio ? 1.08 : 1;
      this.host.dataset.shading = studio ? 'studio' : 'edit';
    }
    const contentChanged = previous?.parts !== props.parts || changeMode;
    if (contentChanged) {
      this.parts = resolveParts(props.parts);
      this.bounds = assemblyBounds(this.parts);
      this.clearSolids();
      if (studio) this.studioShapes = studioGeometry(this.parts);
      else this.studioShapes = studioGeometry(this.parts.filter(p=>p.surface?.bore || p.surface?.half));
      const materials = new Map<string, THREE.MeshStandardMaterial>();
      for (const part of this.parts) {
        let geometry = this.studioShapes.get(part.id) ?? this.geometry.get(part.kind);
        if (!geometry) {
          geometry = createPrimitiveGeometry(part.kind);
          this.geometry.set(part.kind, geometry);
        }
        const key = part.color + ':' + (part.surface?.finish ?? 'satin');
        let material = materials.get(key);
        if (!material) {
          material = studio ? this.studio!.material(part)
            : new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.73, metalness: 0.05 });
          materials.set(key, material);
        }
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.id = part.id;
        placePart(mesh, part);
        this.solids.push(mesh);
        this.baseMaterials.push(material);
        this.scene.add(mesh);
      }
      this.cpuMeshes = null;
    }
    if (contentChanged || previous?.study !== props.study) {
      this.solids.forEach((mesh,i) => {
        const id=this.parts[i].id;
        mesh.visible = !props.study?.visible || props.study.visible.has(id);
        mesh.material = props.study?.focus?.has(id) ? this.highlight :
          props.study?.changed?.has(id) ? this.linked : this.baseMaterials[i];
      });
      if (!this.gl || this.contextLost) this.cpuMeshes = null;
    }
    if (contentChanged || previous?.frameParts !== props.frameParts || restyle || previous?.study?.cameraFrame !== props.study?.cameraFrame) {
      this.framing = props.frameParts?.length ? assemblyBounds(resolveParts(props.frameParts)) : this.bounds;
      const frame = props.study?.cameraFrame;
      if (frame) this.framing = new THREE.Box3(new THREE.Vector3(...frame.min), new THREE.Vector3(...frame.max));
      this.arrangeFloor();
    }
    const playbackFrame = !!props.frameParts?.length && previous?.frameParts !== props.frameParts;
    if (!previous || previous.fitKey !== props.fitKey || playbackFrame || (!previous.parts.length && props.parts.length)) this.fit();
    else if (previous.study?.viewKey !== props.study?.viewKey) this.fit(true);
    else if (props.fitChanges && contentChanged) this.fit(true);
    else if (props.study && contentChanged) this.keepPreviewInFrame();
    if (previous?.mode !== props.mode) this.drag = null;
    this.host.style.cursor = props.mode === 'box' ? 'crosshair' : props.mode === 'orbit' ? 'grab' : 'default';
    this.requestDraw();
  }

  private clearSolids() {
    for (const mesh of this.solids) this.scene.remove(mesh);
    for (const mat of new Set(this.baseMaterials)) mat.dispose();
    this.baseMaterials.length = 0;
    for (const geo of new Set(this.studioShapes.values())) geo.dispose();
    this.studioShapes.clear();
    this.solids.length = 0;
  }

  private fit(preserveAngle=false) {
    const direction = preserveAngle ? this.camera.position.clone().sub(this.controls.target).normalize()
      : this.props?.viewDirection ? new THREE.Vector3(...this.props.viewDirection).normalize() : undefined;
    const margin=this.props?.study ? (this.height<370?1.57:1.31) : this.props?.studio ? 1.10 : 1.22;
    this.controls.target.copy(fitInspectionCamera(this.camera, this.framing, this.width / this.height, margin, direction));
    this.controls.update();
    this.requestDraw();
  }

  // Keep the initial scale until the driven geometry reaches a viewport edge.
  // Zoom out just enough without resetting the user's inspection angle.
  private keepPreviewInFrame() {
    const size = this.framing.getSize(new THREE.Vector3());
    const center = this.framing.getCenter(new THREE.Vector3());
    this.camera.updateMatrixWorld();
    const edge = Math.max(...unitCorners.map(c => {
      const p = c.clone().multiply(size).add(center).project(this.camera);
      return Math.max(Math.abs(p.x),Math.abs(p.y));
    }));
    if (edge > .89 && Number.isFinite(edge)) {
      this.camera.zoom = Math.max(this.controls.minZoom,this.camera.zoom * .89 / edge);
      this.camera.updateProjectionMatrix();
    }
  }

  private arrangeFloor() {
    const bounds = this.framing.clone().union(this.bounds);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 0.001);
    const step = gridStep(span);
    const floorY = bounds.min.y - span * 0.002;
    this.grid.scale.set(step, 1, step);
    this.grid.position.set(Math.round(center.x / step) * step, floorY, Math.round(center.z / step) * step);
    this.floor.position.set(center.x, floorY - span * 0.0001, center.z);
    this.floor.scale.setScalar(span * 16);
    this.keyLight.target.position.copy(center);
    this.keyLight.position.copy(center).addScaledVector(new THREE.Vector3(-1, 2.5, 1.6), span);
    this.rim.target.position.copy(center);
    this.rim.position.copy(center).addScaledVector(new THREE.Vector3(2, 1.4, -1.1), span);
    const shadowCamera = this.keyLight.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -span * 1.25;
    shadowCamera.right = shadowCamera.top = span * 1.25;
    shadowCamera.near = span * 0.02;
    shadowCamera.far = span * 7;
    shadowCamera.updateProjectionMatrix();
    this.keyLight.shadow.normalBias = span * 0.001;
    this.keyLight.shadow.bias = -0.00013;
    this.scene.fog = this.props?.studio ? null : new THREE.Fog(new THREE.Color(this.groundColor), span * 3.8, span * 9);
  }

  private resize = () => {
    // The node canvas zooms its world with a CSS transform. Render in local
    // units so changing canvas zoom does not offset ray picks or the marquee.
    const width = this.host.clientWidth, height = this.host.clientHeight;
    if (!width || !height) return;
    const lastAspect = this.width / this.height;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.gl?.setPixelRatio(this.dpr);
    this.gl?.setSize(width, height, false);
    this.overlay.width = Math.round(width * this.dpr);
    this.overlay.height = Math.round(height * this.dpr);
    // Maintain the zoom and viewing direction. Narrower splits must not crop the model.
    const aspect = width / height;
    const newHeight = this.camera.top * Math.min(1, lastAspect) / Math.min(1, aspect);
    this.camera.top = newHeight;
    this.camera.bottom = -newHeight;
    this.camera.right = newHeight * aspect;
    this.camera.left = -this.camera.right;
    this.camera.updateProjectionMatrix();
    this.requestDraw();
    // In an on-demand renderer Chromium may replace its compositor surface
    // after the ResizeObserver's first frame (notably when changing split panes).
    // Present once more after layout settles, without a permanent animation loop.
    cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => {
      this.resizeFrame = requestAnimationFrame(this.requestDraw);
    });
  };

  private onContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    if (this.gl) this.gl.domElement.style.visibility = 'hidden';
    this.host.dataset.renderer = 'cpu';
    this.props?.onGraphicsChange?.(false);
    this.requestDraw();
  };
  private onContextRestored = () => {
    this.contextLost = false;
    if (this.gl) this.gl.domElement.style.visibility = 'visible';
    this.host.dataset.renderer = 'webgl';
    this.props?.onGraphicsChange?.(true);
    this.requestDraw();
  };
  private requestDraw = () => {
    if (!this.pending) this.pending = requestAnimationFrame(this.draw);
  };

  private project = (p: THREE.Vector3) => screenPoint(p, this.camera, this.width, this.height);

  private draw = () => {
    this.pending = 0;
    this.camera.updateMatrixWorld();
    const ctx = this.ink;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (this.gl && !this.contextLost) this.gl.render(this.scene, this.camera);
    else {
      this.cpuMeshes ??= prepareCpuMeshes(this.parts.flatMap((p,i) => {
        if (!this.solids[i].visible) return [];
        const material=this.solids[i].material;
        return [material===this.baseMaterials[i]?p:{...p,color:'#'+material.color.getHexString()}];
      }));
      paintCpuScene(ctx, this.cpuMeshes, this.camera, this.framing.clone().union(this.bounds), this.width, this.height, !this.props?.studio);
    }
    this.annotations();
    if (this.props?.study) paintStudy(ctx,this.props.study,this.project,this.width,this.height);
    if (this.drag?.box) {
      const { start, end } = this.drag;
      ctx.fillStyle = 'rgba(96,126,59,0.13)';
      ctx.fillRect(start.x, start.y, end.x - start.x, end.y - start.y);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
    }
    if (!this.props?.studio || !this.gl || this.contextLost) this.drawAxes();
  };

  /** Include intentional study annotations, never selection handles or toolbar UI. */
  async renderPng(): Promise<Blob> {
    const gl = this.gl;
    if (!gl || (!this.props?.studio && !this.props?.study) || this.contextLost) throw new Error('当前设备没有可用的 WebGL 渲染环境。');
    const maxAxis = Math.max(this.width, this.height);
    const ratio = THREE.MathUtils.clamp(this.dpr, 2048 / maxAxis, 3072 / maxAxis);
    const prior = gl.getPixelRatio();
    try {
      gl.setPixelRatio(ratio);
      gl.render(this.scene, this.camera);
      let image = gl.domElement;
      if (this.props.study) {
        image=document.createElement('canvas');
        image.width=gl.domElement.width; image.height=gl.domElement.height;
        const ctx=image.getContext('2d')!;
        ctx.drawImage(gl.domElement,0,0);
        ctx.scale(ratio,ratio);
        paintStudy(ctx,this.props.study,this.project,this.width,this.height);
      }
      return new Promise<Blob>((resolve, reject) => image.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('未能保存渲染图。')), 'image/png',
      ));
    } finally {
      gl.setPixelRatio(prior);
      this.requestDraw();
    }
  }

  private screenBounds(mesh: Solid): Bounds2D {
    const points = unitCorners.map(p => this.project(p.clone().applyMatrix4(mesh.matrixWorld)));
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
      top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y)) };
  }

  private annotations() {
    if (!this.props || (!this.props.showRelations && !this.props.showNames && !this.props.selectedIds.length)) return;
    const ctx = this.ink;
    const { selectedIds, showNames, showRelations } = this.props;
    const centers = new Map(this.solids.filter(mesh=>mesh.visible).map(mesh => [mesh.userData.id as string, this.project(mesh.position)]));
    if (showRelations) {
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      for (const part of this.parts) {
        if (!part.relation || !centers.has(part.id) || !centers.has(part.relation.parentId)) continue;
        const p = centers.get(part.id)!, q = centers.get(part.relation.parentId)!;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        for (const point of [p, q]) {
          ctx.beginPath(); ctx.arc(point.x, point.y, 2.4, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.setLineDash([]);
    }
    ctx.font = '500 11px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    const occupied: Bounds2D[] = [];
    for (let i = 0; i < this.parts.length; i++) {
      const part = this.parts[i];
      if (!this.solids[i].visible) continue;
      const selected = selectedIds.includes(part.id);
      if (!selected && !showNames) continue;
      const b = this.screenBounds(this.solids[i]);
      if (b.right < 0 || b.left > this.width || b.bottom < 0 || b.top > this.height) continue;
      if (selected) {
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.55;
        ctx.beginPath();
        const len = Math.min(9, (b.right - b.left) / 3 + 2, (b.bottom - b.top) / 3 + 2);
        for (const [x, dx] of [[b.left - 3, 1], [b.right + 3, -1]]) {
          for (const [y, dy] of [[b.top - 3, 1], [b.bottom + 3, -1]]) {
            ctx.moveTo(x + dx * len, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * len);
          }
        }
        ctx.stroke();
      }
      if (!showNames) continue;
      const p = centers.get(part.id)!;
      const name = part.name.length > 17 ? part.name.slice(0, 16) + '…' : part.name;
      const w = ctx.measureText(name).width + 14;
      const x = Math.max(4, Math.min(this.width - w - 4, p.x - w / 2));
      let y = Math.max(4, Math.min(this.height - 25, b.top - 23));
      while (y < this.height - 45 && occupied.some(tag => x < tag.right && x + w > tag.left && y < tag.bottom && y + 19 > tag.top)) y += 22;
      occupied.push({ left: x, right: x + w, top: y, bottom: y + 19 });
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = selected ? accent : '#7a8177';
      ctx.beginPath(); ctx.moveTo(x + w / 2, y + 9); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.fillStyle = selected ? '#566836' : 'rgba(250,250,245,0.96)';
      ctx.fillRect(x, y, w, 19);
      ctx.strokeRect(x, y, w, 19);
      ctx.fillStyle = selected ? '#ffffff' : '#434c43';
      ctx.fillText(name, x + 7, y + 10);
    }
  }

  private drawAxes() {
    const ctx = this.ink;
    const x = 35, y = this.height - 33;
    ctx.lineWidth = 1.8;
    ctx.font = '9px monospace';
    ctx.textBaseline = 'middle';
    for (const [i, label, color] of [[0, 'X', '#ad665b'], [1, 'Y', '#57816d'], [2, 'Z', '#638297']] as const) {
      const dir = new THREE.Vector3().setComponent(i, 1).transformDirection(this.camera.matrixWorldInverse);
      ctx.beginPath();
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.moveTo(x, y); ctx.lineTo(x + dir.x * 17, y - dir.y * 17); ctx.stroke();
      ctx.fillText(label, x - 2 + dir.x * 24, y - dir.y * 24);
    }
  }

  private point(event: PointerEvent) {
    const b = this.host.getBoundingClientRect();
    return new THREE.Vector2((event.clientX - b.left) * this.width / b.width, (event.clientY - b.top) * this.height / b.height);
  }

  private touchesBox(mesh: Solid, min: THREE.Vector2, max: THREE.Vector2) {
    const b = this.screenBounds(mesh);
    if (b.left > max.x || b.right < min.x || b.top > max.y || b.bottom < min.y) return false;
    if (b.left >= min.x && b.right <= max.x && b.top >= min.y && b.bottom <= max.y) return true;
    // An intersection with the solid itself, not just the square around a ring or tilted rod.
    const volume = new THREE.Box3(new THREE.Vector3(min.x, min.y, -1), new THREE.Vector3(max.x, max.y, 1));
    const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    const points = Array.from({ length: pos.count }, (_, i) => this.project(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)));
    const tri = new THREE.Triangle();
    for (let i = 0; i < (index?.count ?? pos.count); i += 3) {
      tri.set(points[index?.getX(i) ?? i], points[index?.getX(i + 1) ?? i + 1], points[index?.getX(i + 2) ?? i + 2]);
      if (volume.intersectsTriangle(tri)) return true;
    }
    return false;
  }
  private down = (event: PointerEvent) => {
    if (!event.isPrimary) { this.drag = null; return; }
    if (event.button !== 0) return;
    this.host.focus({ preventScroll: true });
    const point = this.point(event);
    const box = this.props?.mode === 'box';
    this.drag = { id: event.pointerId, start: point, end: point, box, shifted: event.shiftKey };
    if (box) {
      event.stopImmediatePropagation();
      this.host.setPointerCapture(event.pointerId);
    }
  };
  private move = (event: PointerEvent) => {
    if (this.drag?.id !== event.pointerId || !this.drag.box) return;
    this.drag.end = this.point(event);
    event.stopImmediatePropagation();
    this.requestDraw();
  };
  private up = (event: PointerEvent) => {
    const drag = this.drag;
    const props = this.props;
    if (!drag || !props || drag.id !== event.pointerId) return;
    this.drag = null;
    const end = this.point(event);
    const click = end.distanceTo(drag.start) < 5;
    let ids: string[] = [];
    if (drag.box) {
      event.stopImmediatePropagation();
      if (this.host.hasPointerCapture(event.pointerId)) this.host.releasePointerCapture(event.pointerId);
      const min = end.clone().min(drag.start), max = end.clone().max(drag.start);
      if (!click) ids = this.solids.filter(mesh => mesh.visible && this.touchesBox(mesh, min, max)).map(mesh => mesh.userData.id);
    } else if (!click || props.mode === 'orbit') return;
    if (click) {
      this.raycaster.setFromCamera(new THREE.Vector2(end.x / this.width * 2 - 1, 1 - end.y / this.height * 2), this.camera);
      const hit = this.raycaster.intersectObjects(this.solids.filter(mesh=>mesh.visible), false)[0];
      ids = hit ? [hit.object.userData.id] : [];
    }
    if (drag.shifted || event.shiftKey) {
      const selection = new Set(props.selectedIds);
      for (const id of ids) {
        if (click && selection.has(id)) selection.delete(id);
        else selection.add(id);
      }
      ids = [...selection];
    }
    props.onSelect(ids);
    this.requestDraw();
  };
  private cancel = (event: PointerEvent) => {
    if (this.drag?.id === event.pointerId) { this.drag = null; this.requestDraw(); }
  };
  private key = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case 'Escape': this.drag = null; break;
      case 'f': case 'F': this.fit(); break;
      case '+': case '=': case '-':
        this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * (event.key === '-' ? 0.8 : 1.25), this.controls.minZoom, this.controls.maxZoom);
        this.camera.updateProjectionMatrix();
        break;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        const orbit = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
        if (event.key === 'ArrowLeft') orbit.theta -= 0.12;
        if (event.key === 'ArrowRight') orbit.theta += 0.12;
        if (event.key === 'ArrowUp') orbit.phi -= 0.1;
        if (event.key === 'ArrowDown') orbit.phi += 0.1;
        orbit.phi = THREE.MathUtils.clamp(orbit.phi, 0.03, this.controls.maxPolarAngle);
        this.camera.position.setFromSpherical(orbit).add(this.controls.target);
        this.controls.update();
        break;
      }
      default: return;
    }
    event.preventDefault();
    this.requestDraw();
  };

  dispose() {
    this.observer.disconnect();
    this.controls.removeEventListener('change', this.requestDraw);
    this.controls.dispose();
    this.host.removeEventListener('pointerdown', this.down, true);
    this.host.removeEventListener('pointermove', this.move, true);
    this.host.removeEventListener('pointerup', this.up, true);
    this.host.removeEventListener('pointercancel', this.cancel, true);
    this.host.removeEventListener('lostpointercapture', this.cancel, true);
    this.host.removeEventListener('keydown', this.key);
    cancelAnimationFrame(this.pending);
    cancelAnimationFrame(this.resizeFrame);
    this.clearSolids();
    for (const geometry of this.geometry.values()) geometry.dispose();
    this.grid.geometry.dispose(); this.grid.material.dispose();
    this.floor.geometry.dispose(); this.floor.material.dispose();
    this.keyLight.shadow.dispose();
    this.highlight.dispose();
    this.linked.dispose();
    this.studio?.dispose();
    this.gl?.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.gl?.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.gl?.dispose();
    this.gl?.forceContextLoss();
    this.gl?.domElement.remove();
    this.overlay.remove();
  }
}
