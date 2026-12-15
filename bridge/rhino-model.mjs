import rhino3dm from 'rhino3dm';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

let library;

async function createRhinoDocument() {
  const rhino = await (library ??= rhino3dm());
  const doc = new rhino.File3dm();
  doc.settings().modelUnitSystem = rhino.UnitSystem.Meters;
  return doc;
}

export async function writeEmptyRhinoModel(directory, id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new Error('无效 Rhino 会话编号');
  const doc = await createRhinoDocument();
  try {
    const modelFile = `Rhino-SESSION-${id.toUpperCase()}.3dm`;
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, modelFile), doc.toByteArray(), { flag: 'wx' });
    return { modelFile, objectCount: 0, layerCount: doc.layers().count };
  } finally {
    doc.delete();
  }
}

export function validateGeometry(plan) {
  if (!plan || !Array.isArray(plan.objects) || plan.objects.length < 1 || plan.objects.length > 180) throw new Error('AI 构件数量必须在 1 到 180 之间');
  const vector = (v, positive = false) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1000 && (!positive || n > 0));
  for (const item of plan.objects) {
    if (!item || !['box', 'sphere', 'cylinder'].includes(item.type) || !vector(item.origin) || !vector(item.size, true)) throw new Error('AI 返回了无效的构件类型或尺寸');
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 120 || typeof item.layer !== 'string' || !/^[\p{L}\p{N}_ -]{1,60}$/u.test(item.layer)) throw new Error('AI 构件名称或图层无效');
    if (!Array.isArray(item.color) || item.color.length !== 3 || !item.color.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) throw new Error('AI 构件颜色无效');
  }
  return plan;
}

export async function writeRhinoModel(plan, directory, id) {
  validateGeometry(plan);
  if (!/^JOB-[A-F0-9]{8}$/.test(id)) throw new Error('无效任务编号');
  const rhino = await (library ??= rhino3dm());
  const doc = await createRhinoDocument();
  try {
    const layers = new Map();
    for (const item of plan.objects) {
      const color = { r: item.color[0], g: item.color[1], b: item.color[2], a: 255 };
      if (!layers.has(item.layer)) {
        const layer = new rhino.Layer();
        layer.name = item.layer;
        layer.color = color;
        layers.set(item.layer, doc.layers().add(layer));
        layer.delete();
      }
      const attributes = new rhino.ObjectAttributes();
      attributes.name = item.name;
      attributes.layerIndex = layers.get(item.layer);
      attributes.objectColor = color;
      attributes.colorSource = rhino.ObjectColorSource.ColorFromObject;
      let source;
      let circle;
      let brep;
      try {
        if (item.type === 'box') {
          source = new rhino.BoundingBox(item.origin, item.origin.map((n, i) => n + item.size[i]));
          brep = source.toBrep();
        } else if (item.type === 'sphere') {
          source = new rhino.Sphere(item.origin, item.size[0]);
          brep = source.toBrep();
        } else {
          circle = new rhino.Circle(item.origin, item.size[0]);
          source = new rhino.Cylinder(circle, item.size[2]);
          brep = source.toBrep(true, true);
        }
        if (!brep?.isValid) throw new Error(`构件生成失败：${item.name}`);
        doc.objects().addBrep(brep, attributes);
      } finally {
        brep?.delete();
        source?.delete();
        circle?.delete();
        attributes.delete();
      }
    }
    const modelFile = `Rhino-${id}.3dm`;
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, modelFile), doc.toByteArray(), { flag: 'wx' });
    return { modelFile, objectCount: doc.objects().count, layerCount: layers.size };
  } finally {
    doc.delete();
  }
}
