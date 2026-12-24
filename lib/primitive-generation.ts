import {
  createProject,
  commitSnapshot,
  validateModel,
  makePart,
  type Model,
  type Part,
} from './primitive-model';

export const assemblyInstructions = [
  '把设计抽象为具名几何部件、部件之间的构成关系、以及有名称的功能群组。只返回 JSON，不返回程序。',
  '当信息足以建一个初稿：{"name":"模型名","parts":[{"id":"base","name":"底座","kind":"cylinder","size":[2,0.2,2],"position":[0,0.1,0],"rotation":[0,0,0],"color":"#718064","parametric":false,"relation":null}],"groups":[{"id":"support","name":"支撑组件","partIds":["base"]}]}。数值用标准 JSON 小数。',
  '每个可辨识部件独立建模。群组是具有功能联系的部件集合，不是几何父件；多部件模型请按实际功能分组。kind 可选 box、cylinder、sphere、cone、torus。默认单位一致，Y 轴向上。size 为本地宽、高、深。没有父件时 position 是中心位置。有父件时关系为 {"type":"stack|side|attach","parentId":"父部件ID"}，分别对应上叠、右侧接、随附，position 是相对于连接基准的偏移。旋转为 XYZ 度数。不要编造循环关系。',
  '确实缺少决定构成的关键信息时只返回 {"question":"一个简短问题"}，否则生成可编辑初稿。',
].join('\n');

export function generatedAssembly(text: string, brief: string) {
  const reply = JSON.parse(
    text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ''),
  );
  if (typeof reply?.question === 'string' && reply.question.trim())
    return { question: reply.question.trim() } as const;
  if (
    !Array.isArray(reply?.parts) ||
    !reply.parts.length ||
    !Array.isArray(reply.groups)
  )
    throw new Error('生成结果没有有效的部件和群组，请重试或调整描述。');
  const model: Model = {
    name: reply.name,
    groups: reply.groups,
    parts: reply.parts.map((part: Part) => {
      if (!part?.id || !part.name || !Array.isArray(part.size))
        throw new Error('生成结果中有部件缺少标识、名称或尺寸。');
      return makePart(part.kind, part);
    }),
  };
  validateModel(model);
  const root = createProject(model.name);
  return {
    project: commitSnapshot(
      root,
      root.snapshots[0].id,
      model,
      '按描述生成素体',
      '根据「' +
        brief +
        '」生成 ' +
        model.parts.length +
        ' 个具名部件、' +
        (model.groups?.length || 0) +
        ' 个群组。',
    ),
  } as const;
}
