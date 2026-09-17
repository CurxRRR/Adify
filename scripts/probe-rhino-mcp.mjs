import { connectRhinoMcp, mcpText, mcpFailure } from '../bridge/rhino-mcp.mjs';
const client = await connectRhinoMcp();
try {
  console.log(JSON.stringify({ tools: client.tools.length, createObject: client.tools.some((tool) => tool.name === 'create_object') }));
  const result = await client.call('get_document_summary', {});
  console.log(mcpText(result));
  if (mcpFailure(result)) process.exitCode = 1;
} finally { await client.close(); }
