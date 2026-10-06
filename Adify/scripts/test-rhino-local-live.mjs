import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import rhino3dm from 'rhino3dm';
import { writeEmptyRhinoModel } from '../bridge/rhino-model.mjs';
import { saveRhinoFile, waitForRhinoDocument } from '../bridge/rhino-files.mjs';
import { findModelingApplication, modelingLaunchCommand } from '../bridge/platform.mjs';
import { connectRhinoMcp, mcpFailure, mcpText } from '../bridge/rhino-mcp.mjs';
import { runRhinoAgent } from '../bridge/rhino-agent.mjs';
import { toolPayload } from '../bridge/agent-loop.mjs';
import { closeRhinoSnapshot, getRhinoSnapshot } from '../bridge/rhino-snapshot.mjs';

// Prepare a unique disposable file first, then explicitly open it in Rhino.
// No paid model requests and no implicit switch away from a user's document.
if (process.argv[2] === '--prepare') {
  const directory = path.resolve('outputs', `rhino-local-live-${Date.now()}`);
  const { modelFile } = await writeEmptyRhinoModel(directory, randomUUID());
  const file = path.join(directory, modelFile);
  await writeFile(path.join(directory, 'fixture.json'), JSON.stringify({ kind: 'adify-rhino-live', file }));
  console.log(JSON.stringify({ file, next: 'Open this file in Rhino, run mcpstart, then pass this file to this script.' }));
} else {
  if (!process.argv[2]) throw new Error('Use --prepare, then pass the resulting test .3dm path');
  const file = path.resolve(process.argv[2]);
  const directory = path.dirname(file);
  const fixture = JSON.parse(await readFile(path.join(directory, 'fixture.json'), 'utf8'));
  assert.equal(fixture.kind, 'adify-rhino-live');
  assert.equal(file, fixture.file);
  const client = await connectRhinoMcp();
  const events = [];
  const payload = result => {
    if (mcpFailure(result)) throw new Error(mcpText(result));
    return toolPayload(result);
  };
  const checkDocument = async () => {
    const summary = payload(await client.call('get_document_summary', {}));
    assert.equal(path.resolve(summary.meta_data.path || ''), file, 'Activate the prepared test file in Rhino first');
    return summary;
  };
  try {
    assert.equal((await checkDocument()).object_count, 0, 'Test document must be empty; create a fresh fixture after an interrupted run');
    let turn = 0;
    const result = await runRhinoAgent({ prompt: 'Create one verification box.', safeMode: true }, {
      config: { apiKey: 'fixture', baseUrl: 'https://example.invalid', model: 'fixture' },
      connect: async () => ({ ...client, close: async () => {}, call: async (name, args, options) => {
        await checkDocument();
        return client.call(name, args, options);
      } }),
      emit: event => events.push(event),
      request: async () => Response.json({ status: 'completed', output: turn++ === 0 ? [{
        type: 'function_call', name: 'create_object', call_id: 'box-1',
        arguments: JSON.stringify({ type: 'BOX', name: 'Adify_Mac_Verification_Box', params: { width: 2, length: 3, height: 4 }, color: [80, 150, 230] }),
      }] : [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Verification box created.' }] }] }),
    });
    assert.equal(result.executedCount, 1);
    assert.equal((await checkDocument()).object_count, 1);
    const snapshot = await getRhinoSnapshot();
    assert.equal(snapshot.objects.length, 1);
    assert.ok(snapshot.objects[0].positions.length >= 24);
    assert.equal(snapshot.skipped.length, 0);
    await checkDocument();
    // run_command returns captured text, while geometry tools return JSON.
    await saveRhinoFile(file, async () => payload(await client.call('run_command', { command: '_-Save\n_Enter\n', echo: false })));
    assert.equal((await checkDocument()).object_count, 1, 'Saved document must remain active');
    // Saving an unchanged document must also finish without timing out.
    await saveRhinoFile(file, async () => payload(await client.call('run_command', { command: '_-Save\n_Enter\n', echo: false })));
    const rhino = await rhino3dm();
    const document = rhino.File3dm.fromByteArray(await readFile(file));
    assert.ok(document, 'Saved file must be readable by an independent 3DM reader');
    try {
      assert.equal(document.objects().count, 1);
      const object = document.objects().get(0);
      assert.equal(object.attributes().name, 'Adify_Mac_Verification_Box');
      const geometry = object.geometry();
      assert.equal(geometry.isValid, true);
      assert.equal(geometry.isSolid, true);
      const bounds = geometry.getBoundingBox();
      const dimensions = bounds.max.map((value, index) => value - bounds.min[index]);
      dimensions.forEach((value, index) => assert.ok(Math.abs(value - [2, 3, 4][index]) < 1e-8));
    } finally { document.delete(); }
    const alternate = path.join(directory, (await writeEmptyRhinoModel(directory, randomUUID())).modelFile);
    for (const [target, count] of [[alternate, 0], [file, 1]]) {
      if (process.platform === 'darwin') {
        const launch = modelingLaunchCommand('rhino', await findModelingApplication('rhino'), { modelFile: target });
        await promisify(execFile)(launch.command, launch.args);
      } else {
        payload(await client.call('run_command', { command: `_-Open\n"${target}"\n`, echo: false }));
      }
      await waitForRhinoDocument(async () => payload(await client.call('get_document_summary', {})).meta_data.path === target);
      assert.equal(payload(await client.call('get_document_summary', {})).object_count, count);
    }
    const report = { passed: true, file, objectCount: 1, dimensions: [2, 3, 4], previewObjects: snapshot.objects.length, savedFileVerified: true, documentSwitchVerified: true };
    await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await writeFile(path.join(directory, 'events.json'), JSON.stringify(events, null, 2));
    await closeRhinoSnapshot();
    await client.close();
  }
}
