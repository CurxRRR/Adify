import { Group, MathUtils, Mesh, MeshStandardMaterial } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { createPrimitiveGeometry } from './primitive-geometry';
import { studioGeometry, finishes } from './primitive-studio';
import { resolveParts, type Model } from './primitive-model';

/** Export the evaluated geometry, independently of selection, camera or preview quality. */
export async function exportPrimitiveGlb(model: Model): Promise<void> {
  if (!model.parts.length) throw new Error('空模型没有可导出的几何。');
  const group = new Group();
  group.name = model.name;
  // Groups can overlap. Preserve their membership in glTF extras instead of
  // duplicating geometry or forcing a mesh to have two parents.
  if (model.groups?.length) group.userData.groups = model.groups;
  const world = resolveParts(model.parts);
  const shapes = studioGeometry(world);
  const primitives = new Map<
    string,
    ReturnType<typeof createPrimitiveGeometry>
  >();
  const materials = new Map<string, MeshStandardMaterial>();
  const meshes = world.map((part) => {
    let shape = shapes.get(part.id) ?? primitives.get(part.kind);
    if (!shape) {
      shape = createPrimitiveGeometry(part.kind);
      primitives.set(part.kind, shape);
    }
    const finish = part.surface?.finish ?? 'satin';
    const key = part.color + ':' + finish;
    const [metalness, roughness] = finishes[finish];
    if (!materials.has(key))
      materials.set(
        key,
        new MeshStandardMaterial({ color: part.color, metalness, roughness }),
      );
    const mesh = new Mesh(shape, materials.get(key)!);
    mesh.name = part.name;
    mesh.userData = {
      partId: part.id,
      kind: part.kind,
      surface: part.surface,
      relation: part.relation,
      groupIds: (model.groups || [])
        .filter((item) => item.partIds.includes(part.id))
        .map((item) => item.id),
    };
    mesh.position.fromArray(part.position);
    mesh.rotation.set(
      ...(part.rotation.map(MathUtils.degToRad) as [number, number, number]),
    );
    mesh.scale.fromArray(part.size);
    group.add(mesh);
    return mesh;
  });
  try {
    const data = await new GLTFExporter().parseAsync(group, { binary: true });
    if (!(data instanceof ArrayBuffer)) throw new Error('未生成二进制模型。');
    const url = URL.createObjectURL(
      new Blob([data], { type: 'model/gltf-binary' }),
    );
    const link = document.createElement('a');
    link.href = url;
    const fileStem = model.name.replace(/[<>:"/\\|?*]/g, '_').trim();
    link.download = (fileStem.slice(0, 100).trim() || '模型') + '.glb';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } finally {
    for (const shape of new Set(meshes.map((m) => m.geometry))) shape.dispose();
    for (const material of materials.values()) material.dispose();
  }
}
