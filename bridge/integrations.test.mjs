import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectBlenderMcp } from './blender-mcp.mjs';
import { rhinoRuntimePaths } from './rhino-mcp.mjs';
import { pythonExecutable } from './platform.mjs';
import { brepTools } from './brep-session.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

await test('Rhino service, contracts and plugin ship together beside the desktop app', async () => {
  const { server, python } = rhinoRuntimePaths({});
  assert.equal(server, path.join(root, 'rhinomcp', 'server'));
  assert.equal(python, pythonExecutable(server));
  const external = rhinoRuntimePaths({ RHINO_MCP_SERVER_DIRECTORY: 'custom', RHINO_MCP_PYTHON: 'python3' });
  assert.deepEqual(external, { server: path.resolve('custom'), python: 'python3' });
  const license = await readFile(path.join(root, 'rhinomcp', 'LICENSE'), 'utf8');
  assert.match(license, /Jingcheng Chen/);
  for (const name of ['get_document_summary', 'create_object', 'modify_object']) {
    const schema = JSON.parse(await readFile(path.join(root, 'rhinomcp', 'contracts', 'commands', name + '.json'), 'utf8'));
    assert.equal(schema.$id, name + '.json');
  }
  for (const file of ['plugin/rhinomcp.csproj', 'server/src/rhinomcp/server.py', 'server/uv.lock']) {
    assert.ok((await readFile(path.join(root, 'rhinomcp', file))).length);
  }
});

await test('Blender and BRep implement the shared modeling toolset without external applications', async () => {
  const blender = await connectBlenderMcp();
  try {
    for (const tools of [blender.tools, brepTools]) {
      const names = new Set(tools.map(tool => tool.name));
      for (const name of ['get_document_summary', 'get_object_info', 'create_object', 'modify_object', 'save_document']) {
        assert.ok(names.has(name), name);
      }
    }
    assert.ok(blender.tools.some(tool => tool.name === 'get_scene_info'));
    assert.ok(!blender.tools.some(tool => tool.name === 'execute_blender_code'));
    assert.match(await readFile(path.join(root, 'licenses', 'blender-mcp', 'LICENSE'), 'utf8'), /Siddharth Ahuja/);
  } finally { await blender.close(); }
});
