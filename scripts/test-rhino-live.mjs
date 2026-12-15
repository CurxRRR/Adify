import { writeFile, mkdir } from 'node:fs/promises';
import { runRhinoAgent } from '../bridge/rhino-agent.mjs';

const events = [];
try {
  const result = await runRhinoAgent({ safeMode: true, prompt: '验证现代别墅逐步建模闭环。保留场景中已有的MCP_别墅地基，不重复创建。只新增两个对象：名为 MCP_别墅墙体 的10米×0.2米×3米白色BOX，最小角在[0米,0米,0.2米]；随后创建名为 MCP_别墅立柱 的0.2米×0.2米×3米白色BOX，最小角在[9.8米,7.8米,0.2米]。按当前文档单位换算。必须逐个调用create_object，收到墙体结果后才创建立柱；创建完后用get_object_info读取立柱验证，再结束。仅创建这两个对象，不创建其他构件、不保存文件。' }, {
    maxTurns: 10,
    emit(event) { events.push(event); console.log(JSON.stringify(event)); },
  });
  console.log(JSON.stringify({ status: result.status, executedCount: result.executedCount, objectIds: result.objectIds, message: result.message }));
} finally {
  await mkdir('work', { recursive: true });
  await writeFile('work/rhino-mcp-live-trace.json', JSON.stringify(events, null, 2));
}
