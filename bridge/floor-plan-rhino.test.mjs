import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { floorPlanFixture } from './fixtures/floor-plan.mjs';
import { validateFloorPlanParameters } from './design-agent.mjs';
import { compileFloorPlan } from './floor-plan-geometry.mjs';
import { floorPlanDrawingScript, runRhinoFloorPlan } from './floor-plan-rhino.mjs';
import { runRhinoAgent } from './rhino-agent.mjs';

const python = process.env.BREP_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const prepared = () => compileFloorPlan(validateFloorPlanParameters(floorPlanFixture(), { requireEvidence: true }));
const textResult = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: { result: value } });
function fixture(overrides = {}) {
  const calls = [], drawing = prepared();
  const count = drawing.lines.length + drawing.arcs.length + drawing.dimensions.length;
  let closed = false;
  const report = { kind: 'adify-floor-plan-verification', verified: true, objectCount: count, objectIds: Array.from({ length: count }, (_, i) => `id-${i}`), maxErrorMeters: 0, dimensionCount: drawing.dimensions.length };
  const options = {
    config: {}, request: async () => { throw new Error('No model improvisation during execution'); },
    connect: async () => ({
      tools: ['get_document_summary', 'get_rhinoscript_docs', 'execute_rhinoscript_python_code'].map(name => ({ name })),
      call: async (name, args) => {
        calls.push({ name, args });
        if (overrides.call) return overrides.call(name, args, report);
        return textResult(name === 'get_document_summary' ? { meta_data: { units: 'Millimeters', path: '', name: '' }, object_count: 0 }
          : name === 'execute_rhinoscript_python_code' ? { success: true, output: JSON.stringify({ ...report, ...overrides.report }) } : { documentation: true });
      }, close: async () => { closed = true; },
    }),
  };
  return { calls, options, closed: () => closed };
}

await test('specialized Rhino entry draws the checked manifest once, after docs, with native mm dimension scaling', async () => {
  const f = fixture();
  const result = await runRhinoAgent({ floorPlan: floorPlanFixture() }, f.options);
  assert.equal(result.status, 'executed');
  assert.equal(result.verification.maxErrorMeters, 0);
  assert.deepEqual(f.calls.map(item => item.name), ['get_document_summary', 'get_rhinoscript_docs', 'get_rhinoscript_docs', 'execute_rhinoscript_python_code', 'get_document_summary']);
  const code = f.calls[3].args.code;
  assert.match(code, /DimStyleLengthFactor\(style, 1000.0 \/ factor\)/);
  assert.doesNotMatch(code, /DeleteObjects|run_command|eval\(/);
  assert.ok(f.closed());
});

await test('missing or inconsistent readback reports cannot claim completion', async () => {
  for (const report of [{ verified: false }, { maxErrorMeters: 0.01 }, { objectCount: 1 }, { objectIds: [] }, { dimensionCount: 0 }]) {
    const f = fixture({ report });
    await assert.rejects(runRhinoFloorPlan({ floorPlan: floorPlanFixture() }, f.options), /回读结果/);
    assert.equal(f.calls.filter(item => item.name === 'execute_rhinoscript_python_code').length, 1);
    assert.ok(f.closed());
  }
});

await test('unknown document units fail before a single mutation', async () => {
  const f = fixture({ call: async () => textResult({ meta_data: { units: 'None' }, object_count: 0 }) });
  await assert.rejects(runRhinoFloorPlan({ floorPlan: floorPlanFixture() }, f.options), /单位不明确/);
  assert.deepEqual(f.calls.map(item => item.name), ['get_document_summary']);
});

await test('an unknown write outcome is never replayed', async () => {
  const f = fixture({ call: async name => {
    if (name === 'execute_rhinoscript_python_code') throw new Error('connection closed');
    return textResult({ meta_data: { units: 'Meters' }, object_count: 0 });
  } });
  await assert.rejects(runRhinoFloorPlan({ floorPlan: floorPlanFixture() }, f.options), /不会自动重放/);
  assert.equal(f.calls.filter(item => item.name === 'execute_rhinoscript_python_code').length, 1);
  assert.ok(f.closed());
});

await test('the fixed Python renderer executes and verifies points/dimensions in m, mm and inches', t => {
  for (const factor of [1, 1000, 1 / 0.0254]) {
    const code = floorPlanDrawingScript(prepared(), { namespace: 'TEST', units: factor, offset: [8, -2] });
    const result = spawnSync(python, [fileURLToPath(new URL('./fixtures/floor-plan-rhino-harness.py', import.meta.url))], { encoding: 'utf8', input: JSON.stringify({ code, factor }) });
    if (result.error?.code === 'ENOENT') { t.skip('Python unavailable'); return; }
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.verified, true);
    assert.equal(report.dimensionCount, 2);
    assert.deepEqual(report.offsetMeters, [8, -2]);
    assert.ok(report.maxErrorMeters < 1e-8);
  }
});

await test('the Python readback stops on altered geometry and on a changed document', t => {
  const code = floorPlanDrawingScript(prepared(), { namespace: 'TEST', units: 1 });
  for (const options of [{ distort: true }, { path: '/different-document.3dm' }, { factor: 1000 }]) {
    const result = spawnSync(python, [fileURLToPath(new URL('./fixtures/floor-plan-rhino-harness.py', import.meta.url))], { encoding: 'utf8', input: JSON.stringify({ code, ...options }) });
    if (result.error?.code === 'ENOENT') { t.skip('Python unavailable'); return; }
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /readback differs|document changed|units changed/);
    assert.doesNotMatch(result.stdout, /"verified": true/);
  }
});
