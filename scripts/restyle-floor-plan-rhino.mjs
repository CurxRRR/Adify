import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connectRhinoMcp, mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';

const modelFile = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !/[.]3dm$/i.test(modelFile)) {
  throw new Error('用法：node scripts/restyle-floor-plan-rhino.mjs <已在 Rhino 中打开的 3dm 文件>');
}
const previewFile = modelFile.replace(/[.]3dm$/i, '-预览.png');
const planFile = process.argv[3] ? path.resolve(process.argv[3]) : undefined;
const planSource = planFile ? JSON.parse(await readFile(planFile, 'utf8')) : undefined;
const plan = planSource?.plan || planSource;

function resultPayload(result) {
  if (mcpFailure(result)) throw new Error(mcpText(result));
  const structured = result?.structuredContent?.result;
  if (structured !== undefined) {
    if (typeof structured !== 'string') return structured;
    try { return JSON.parse(structured); } catch { return structured; }
  }
  const source = mcpText(result);
  try { return JSON.parse(source); } catch { return source; }
}

const serializedPlan = JSON.stringify(JSON.stringify(plan || null));
const code = `import json
import rhinoscriptsyntax as rs

plan = json.loads(${serializedPlan})

style = rs.CurrentDimStyle()
before = {
    'scale': rs.DimStyleScale(style),
    'textHeight': rs.DimStyleTextHeight(style),
    'arrowSize': rs.DimStyleArrowSize(style),
}
rs.DimStyleScale(style, 1.0)
rs.DimStyleTextHeight(style, 0.15)
rs.DimStyleArrowSize(style, 0.08)
rs.DimStyleTextGap(style, 0.04)
rs.DimStyleOffset(style, 0.03)
rs.DimStyleExtension(style, 0.04)
rs.DimStyleLinearPrecision(style, 2)
dimension_count = 0
if plan:
    old_dimensions = rs.ObjectsByLayer('A-DIMS') or []
    if old_dimensions:
        rs.DeleteObjects(old_dimensions)
    xs = [point for wall in plan['walls'] for point in (wall['start'][0], wall['end'][0])]
    ys = [point for wall in plan['walls'] for point in (wall['start'][1], wall['end'][1])]
    minimum_x, maximum_x, minimum_y, maximum_y = min(xs), max(xs), min(ys), max(ys)
    def add_dimension(start, end, location, name):
        global dimension_count
        object_id = rs.AddAlignedDimension((start[0], start[1], 0), (end[0], end[1], 0), (location[0], location[1], 0), style)
        if not object_id: raise Exception('Unable to add aligned dimension ' + name)
        rs.ObjectLayer(object_id, 'A-DIMS')
        rs.ObjectName(object_id, name)
        dimension_count += 1
    add_dimension((minimum_x, minimum_y), (maximum_x, minimum_y), ((minimum_x + maximum_x) / 2, minimum_y - 1.25), 'DIM_OVERALL_WIDTH')
    add_dimension((minimum_x, minimum_y), (minimum_x, maximum_y), (minimum_x - 1.25, (minimum_y + maximum_y) / 2), 'DIM_OVERALL_DEPTH')
    for index in range(1, len(plan['axes']['x'])):
        left = plan['axes']['x'][index - 1]['coordinate']; right = plan['axes']['x'][index]['coordinate']
        add_dimension((left, minimum_y), (right, minimum_y), ((left + right) / 2, minimum_y - 0.65), 'DIM_X_%02d' % index)
    for index in range(1, len(plan['axes']['y'])):
        bottom = plan['axes']['y'][index - 1]['coordinate']; top = plan['axes']['y'][index]['coordinate']
        add_dimension((minimum_x, bottom), (minimum_x, top), (minimum_x - 0.65, (bottom + top) / 2), 'DIM_Y_%02d' % index)
if rs.IsLayer('A-AXIS'):
    rs.LayerVisible('A-AXIS', False)
rs.EnableRedraw(True)
rs.ZoomExtents()
print(json.dumps({'style': style, 'before': before, 'dimensionsRebuilt': dimension_count, 'axisLayerVisible': rs.LayerVisible('A-AXIS') if rs.IsLayer('A-AXIS') else None}))
`;

const client = await connectRhinoMcp();
try {
  const summary = resultPayload(await client.call('get_document_summary', {}));
  const activePath = summary?.meta_data?.path || '';
  if (path.resolve(activePath) !== modelFile && summary?.meta_data?.name !== path.basename(modelFile)) {
    throw new Error(`Rhino 当前文档不是目标文件：${activePath || summary?.meta_data?.name || '未知文档'}`);
  }
  resultPayload(await client.call('get_rhinoscript_docs', {
    topic: 'AddAlignedDimension DeleteObjects ObjectsByLayer CurrentDimStyle DimStyleScale DimStyleTextHeight DimStyleArrowSize DimStyleTextGap DimStyleOffset DimStyleExtension DimStyleLinearPrecision LayerVisible ZoomExtents',
    include_examples: true,
    max_functions: 12,
  }));
  const executed = resultPayload(await client.call('execute_rhinoscript_python_code', { code }, { timeout: 120000 }));
  if (executed?.success === false) throw new Error(executed.message || executed.output || '尺寸样式调整失败');
  const saved = resultPayload(await client.call('run_command', { command: '_-Save\n_Enter\n', echo: false }));
  if (saved?.success === false) throw new Error(saved.output || 'Rhino 保存失败');
  const capture = await client.call('capture_viewport', {
    viewport: 'top', width: 1800, height: 1400,
    show_grid: false, show_axes: false, show_cplane_axes: false, zoom_to_fit: true,
  });
  const image = capture.content?.find(item => item.type === 'image');
  if (!image?.data) throw new Error('Rhino 未返回预览图');
  await writeFile(previewFile, Buffer.from(image.data, 'base64'));
  console.log(JSON.stringify({ modelFile, previewFile, output: executed?.output }));
} finally {
  await client.close().catch(() => undefined);
}
