import { randomUUID } from 'node:crypto';
import { validateFloorPlanParameters } from './design-agent.mjs';
import { compileFloorPlan, floorPlanLayers } from './floor-plan-geometry.mjs';
import { mcpFailure, mcpText } from './rhino-mcp.mjs';
import { toolPayload } from './agent-loop.mjs';

const unitsPerMeter = { Millimeters: 1000, Centimeters: 100, Meters: 1, Inches: 1 / 0.0254, Feet: 1 / 0.3048 };

// This is a fixed, application-owned renderer, not model-generated Python.
// All variable content is JSON data. It only adds task-owned objects/layers and
// reads them back; it never deletes or modifies existing user geometry/styles.
export function floorPlanDrawingScript(drawing, { namespace, units, offset = [0, 0], documentPath = '', documentName = '' }) {
  const data = JSON.stringify(JSON.stringify({ drawing, namespace, units, offset, documentPath, documentName, layers: floorPlanLayers }));
  return `import json
import math
import rhinoscriptsyntax as rs
import scriptcontext as sc

data = json.loads(${data})
drawing = data['drawing']
if (sc.doc.Path or '') != data['documentPath'] or (sc.doc.Name or '') != data['documentName']:
    raise Exception('Active Rhino document changed before drawing; nothing created')
factor = rs.UnitScale(rs.UnitSystem(), 4)
if not factor or abs(factor - data['units']) > 1e-7 * data['units']:
    raise Exception('Rhino document units changed or are unsupported; nothing created')
prefix = data['namespace']
offset = data['offset']
created = []
max_error = 0.0

def pt(point):
    return ((point[0] + offset[0]) * factor, (point[1] + offset[1]) * factor, 0.0)

def check_point(actual, expected):
    global max_error
    if actual is None: raise Exception('Geometry readback returned no point')
    error = math.sqrt(sum((actual[i] - expected[i]) ** 2 for i in range(3))) / factor
    max_error = max(max_error, error)
    if error > 0.000001: raise Exception('Geometry readback differs from validated plan')

layers = {}
for key, color in data['layers'].items():
    name = prefix + '_' + key.upper()
    layer = rs.AddLayer(name, tuple(color))
    if not layer: raise Exception('Cannot create task layer ' + name)
    layers[key] = layer

def tag(object_id, item):
    if not object_id: raise Exception('Failed to create ' + item['name'])
    created.append(str(object_id))
    rs.ObjectLayer(object_id, layers[item['layer']])
    rs.ObjectName(object_id, prefix + '_' + item['name'])
    if rs.ObjectLayer(object_id) != layers[item['layer']]: raise Exception('Object layer readback mismatch')
    return object_id

redraw = rs.EnableRedraw(False)
try:
    for item in drawing['lines']:
        object_id = tag(rs.AddLine(pt(item['start']), pt(item['end'])), item)
        check_point(rs.CurveStartPoint(object_id), pt(item['start']))
        check_point(rs.CurveEndPoint(object_id), pt(item['end']))
    for item in drawing['arcs']:
        object_id = tag(rs.AddArc3Pt(pt(item['start']), pt(item['end']), pt(item['middle'])), item)
        check_point(rs.CurveStartPoint(object_id), pt(item['start']))
        check_point(rs.CurveEndPoint(object_id), pt(item['end']))
        check_point(rs.ArcMidPoint(object_id), pt(item['middle']))
    if drawing['dimensions']:
        style = rs.AddDimStyle(prefix + '_MM')
        if not style: raise Exception('Cannot create isolated dimension style')
        rs.DimStyleScale(style, 1.0)
        rs.DimStyleLengthFactor(style, 1000.0 / factor)
        rs.DimStyleNumberFormat(style, 0)
        rs.DimStylePrefix(style, '')
        rs.DimStyleSuffix(style, '')
        rs.DimStyleLinearPrecision(style, 0)
        rs.DimStyleTextHeight(style, 0.12 * factor)
        rs.DimStyleArrowSize(style, 0.06 * factor)
        rs.DimStyleTextGap(style, 0.04 * factor)
        rs.DimStyleOffset(style, 0.03 * factor)
        rs.DimStyleExtension(style, 0.04 * factor)
        if abs(rs.DimStyleLengthFactor(style) - 1000.0 / factor) > 1e-8: raise Exception('Dimension unit factor mismatch')
        for item in drawing['dimensions']:
            object_id = tag(rs.AddAlignedDimension(pt(item['start']), pt(item['end']), pt(item['location']), style), item)
            value = rs.DimensionValue(object_id)
            if value is None or abs(value / factor - item['value']) > 0.000001:
                raise Exception('Dimension readback differs from source endpoints: ' + item['name'])
    rs.LayerVisible(layers['axes'], False)
finally:
    rs.EnableRedraw(redraw)
print(json.dumps({'kind': 'adify-floor-plan-verification', 'verified': True, 'objectIds': created, 'objectCount': len(created), 'maxErrorMeters': max_error, 'dimensionCount': len(drawing['dimensions']), 'offsetMeters': offset}))
`;
}

function payload(result) {
  const value = toolPayload(result);
  if (mcpFailure(result) || value?.success === false || value?.error) throw new Error(value?.message || value?.error || mcpText(result) || 'Rhino 平面图工具失败');
  return value;
}

export async function runRhinoFloorPlan(input, { connect, signal, emit = () => {} }) {
  const plan = validateFloorPlanParameters(input.floorPlan, { requireEvidence: true });
  const drawing = compileFloorPlan(plan);
  const checkStopped = () => { if (signal?.aborted) throw new Error('平面绘制已停止；已创建的对象保留'); };
  checkStopped();
  const client = await connect({ signal });
  try {
    const names = new Set(client.tools.map(item => item.name));
    for (const name of ['get_document_summary', 'get_rhinoscript_docs', 'execute_rhinoscript_python_code']) {
      if (!names.has(name)) throw new Error(`RhinoMCP 缺少 ${name}，不能执行已校核的平面绘图器`);
    }
    const scene = payload(await client.call('get_document_summary', {}, { signal }));
    const units = unitsPerMeter[scene?.meta_data?.units];
    if (!units) throw new Error('Rhino 文档单位不明确，尚未绘制');
    let offset = [0, 0];
    if (scene.object_count > 0) {
      const bbox = scene.model_bounding_box;
      if (!Array.isArray(bbox?.[1]) || !bbox[1].every(Number.isFinite)) throw new Error('现有模型范围不明确，无法安全放置新平面');
      const minimumX = Math.min(drawing.bounds.min[0], ...drawing.lines.flatMap(item => [item.start[0], item.end[0]]), ...drawing.arcs.flatMap(item => [item.start[0], item.end[0], item.middle[0]]), ...drawing.dimensions.map(item => item.location[0] - 0.3));
      offset = [bbox[1][0] / units - minimumX + 1, 0];
    }
    // Retrieve the exact local API docs before executing the fixed renderer.
    for (const topic of [
      'AddLine AddArc3Pt AddAlignedDimension AddLayer ObjectLayer ObjectName CurveStartPoint CurveEndPoint ArcMidPoint',
      'AddDimStyle DimStyleLengthFactor DimStyleLinearPrecision DimStyleNumberFormat DimStylePrefix DimStyleSuffix DimStyleTextHeight DimStyleArrowSize DimStyleTextGap DimStyleOffset DimStyleExtension DimStyleScale DimensionValue UnitScale UnitSystem LayerVisible EnableRedraw',
    ]) {
      checkStopped();
      payload(await client.call('get_rhinoscript_docs', { topic, include_examples: false, max_functions: 20 }, { signal }));
    }
    checkStopped();
    const namespace = `ADIFY_PLAN_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const code = floorPlanDrawingScript(drawing, { namespace, units, offset, documentPath: scene.meta_data.path || '', documentName: scene.meta_data.name || '' });
    emit({ phase: 'floor-plan-drawing', text: `正在按已校核坐标绘制墙线、门窗、虚线构件和 ${drawing.dimensions.length} 个尺寸…` });
    let executed;
    try { executed = payload(await client.call('execute_rhinoscript_python_code', { code }, { signal, timeout: 120000 })); }
    catch (error) { throw new Error(`平面绘图未确认完成，不会自动重放；请检查 Rhino：${error.message}`); }
    checkStopped();
    const reportLine = String(executed?.output || '').split('\n').find(line => line.trim().startsWith('{') && line.includes('adify-floor-plan-verification'));
    let report;
    try { report = JSON.parse(reportLine); } catch { throw new Error('Rhino 未返回几何回读报告，不能确认平面绘制完成'); }
    const expectedCount = drawing.lines.length + drawing.arcs.length + drawing.dimensions.length;
    if (report.verified !== true || report.objectCount !== expectedCount || report.dimensionCount !== drawing.dimensions.length
      || !Number.isFinite(report.maxErrorMeters) || report.maxErrorMeters < 0 || report.maxErrorMeters > 0.000001
      || !Array.isArray(report.objectIds) || report.objectIds.length !== expectedCount || report.objectIds.some(id => typeof id !== 'string' || !id.trim()) || new Set(report.objectIds).size !== expectedCount) {
      throw new Error('Rhino 几何回读结果与绘图清单不一致，不能确认完成');
    }
    payload(await client.call('get_document_summary', {}, { signal }));
    emit({ phase: 'floor-plan-verified', text: `已回读核对 ${report.objectCount} 个对象的几何与尺寸；${drawing.reviewItems.length} 项待核对。` });
    return { status: 'executed', executedCount: report.objectCount, objectIds: report.objectIds, verification: report,
      reviewItems: drawing.reviewItems, message: `已按原图校核参数绘制平面并完成几何回读${drawing.reviewItems.length ? `，保留 ${drawing.reviewItems.length} 项待核对` : ''}。` };
  } finally { await client.close().catch(() => undefined); }
}
