import test from 'node:test';
import assert from 'node:assert/strict';
import { designAgentDefinitions, prepareDesignAgent, resolveDesignAgent, validateFloorPlanParameters } from './design-agent.mjs';
import { floorPlanFixture, passingVisualReview } from './fixtures/floor-plan.mjs';

const image = { name: 'plan.png', kind: 'image', intent: 'form', imageUrl: 'data:image/png;base64,YQ==' };
const config = { apiKey: 'test', baseUrl: 'https://example.invalid/v1', model: 'agent-model', reasoningEffort: 'low', maxRetries: 0, requestTimeoutMs: 5000, totalTimeoutMs: 5000 };
const plan = {
  sourceUnit: 'mm',
  orientation: { rotationDegrees: 90, originDescription: 'lower-left outer wall', north: 'image left' },
  scale: { status: 'confirmed', overallWidth: 13.55, overallDepth: 12.5, evidence: ['13550 and 12500 dimension strings'] },
  axes: {
    x: [
      { id: 'X1', coordinate: 0, spacingFromPrevious: null, confidence: 'confirmed', evidence: 'outer wall' },
      { id: 'X2', coordinate: 5.85, spacingFromPrevious: 5.85, confidence: 'confirmed', evidence: 'dimension chain' },
      { id: 'X3', coordinate: 13.55, spacingFromPrevious: 7.7, confidence: 'estimated', evidence: 'overall width' },
    ],
    y: [
      { id: 'Y1', coordinate: 0, spacingFromPrevious: null, confidence: 'confirmed', evidence: 'outer wall' },
      { id: 'Y2', coordinate: 6.2, spacingFromPrevious: 6.2, confidence: 'estimated', evidence: 'room division' },
      { id: 'Y3', coordinate: 12.5, spacingFromPrevious: 6.3, confidence: 'confirmed', evidence: 'overall depth' },
    ],
  },
  walls: [
    { id: 'W1', role: 'exterior', start: [0, 0], end: [13.55, 0], thickness: 0.2, confidence: 'confirmed', evidence: 'bold wall line' },
    { id: 'W2', role: 'interior', start: [5.85, 0], end: [5.85, 12.5], thickness: 0.2, confidence: 'estimated', evidence: 'interior divider' },
  ],
  openings: [
    { id: 'D1', type: 'door', hostWallId: 'W2', width: 0.9, offsetFromWallStart: 2.1, swing: 'clockwise', confidence: 'review', evidence: 'door arc' },
  ],
  drawingSteps: [
    { phase: 'setup', instruction: 'Set world XY and meters', objectPrefix: 'SETUP_', prerequisites: [] },
    { phase: 'axes', instruction: 'Draw X and Y axes with verified spacing', objectPrefix: 'AXIS_', prerequisites: ['setup'] },
    { phase: 'walls', instruction: 'Offset wall faces from axes', objectPrefix: 'WALL_', prerequisites: ['axes'] },
    { phase: 'openings', instruction: 'Attach openings to host walls', objectPrefix: 'DOOR_', prerequisites: ['walls'] },
    { phase: 'verification', instruction: 'Check duplicates and endpoints', objectPrefix: 'REVIEW_', prerequisites: ['openings'] },
  ],
  assumptions: ['unreadable local sizes remain review items'],
  reviewItems: ['verify interior axis X2'],
};

await test('design agent registry routes an architectural image floor plan without changing other design types', () => {
  assert.equal(Object.keys(designAgentDefinitions).length, 7);
  assert.equal(resolveDesignAgent({ designMode: 'architecture', prompt: '按户型图绘制 CAD 平面图', references: [image] }).id, 'architecture-floor-plan');
  assert.equal(resolveDesignAgent({ designMode: 'architecture', prompt: '设计建筑立面', references: [image] }).id, 'architecture-general');
  assert.equal(resolveDesignAgent({ designMode: 'industrial', prompt: 'draw', references: [image] }).id, 'industrial-general');
});

await test('floor plan parameters require consistent axes before walls and valid host-wall references', () => {
  const validated = validateFloorPlanParameters(plan);
  assert.equal(validated.documentUnit, 'm');
  assert.equal(validated.axes.x[1].spacingFromPrevious, 5.85);
  assert.equal(validated.drawingSteps[1].phase, 'axes');
  assert.throws(() => validateFloorPlanParameters({ ...plan, axes: { ...plan.axes, x: [plan.axes.x[0], { ...plan.axes.x[1], spacingFromPrevious: 6 }] } }), /轴距/);
  assert.throws(() => validateFloorPlanParameters({ ...plan, openings: [{ ...plan.openings[0], hostWallId: 'missing' }] }), /引用/);
  assert.deepEqual(validateFloorPlanParameters({ ...plan, drawingSteps: [...plan.drawingSteps].reverse() }).drawingSteps.map(step => step.phase), ['setup', 'axes', 'walls', 'openings', 'verification']);
  assert.deepEqual(validateFloorPlanParameters({ ...plan, drawingSteps: [{ phase: 'walls', instruction: 'Draw walls' }] }).drawingSteps.map(step => step.phase), ['setup', 'axes', 'walls', 'openings', 'verification']);
  assert.throws(() => validateFloorPlanParameters({ ...plan, walls: [], openings: [] }), /未识别到可绘制墙体/);
});

await test('architecture floor plan agent sends the original image and recognition data, then appends executable axis-first drawing data', async () => {
  const events = [];
  const requests = [];
  const result = await prepareDesignAgent({
    prompt: 'Design mode: Architecture Design.\n按户型图绘制 CAD 平面图',
    originalPrompt: '按户型图绘制 CAD 平面图',
    designMode: 'architecture',
    references: [image],
    referenceAnalysis: 'The photo is rotated and shows a 13550 dimension.',
  }, {
    config,
    emit: event => events.push(event),
    request: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json({ status: 'completed', output: [{ type: 'message', status: 'completed', content: [{ type: 'output_text', text: JSON.stringify(requests.length === 1 ? floorPlanFixture() : passingVisualReview()) }] }] });
    },
  });
  assert.equal(result.agent.id, 'architecture-floor-plan');
  assert.equal(result.agent.plan.axes.x.length, 2);
  assert.equal(requests.length, 2);
  const requestBody = requests[0];
  assert.equal(requestBody.input[0].content.at(-1).type, 'input_image');
  assert.equal(requestBody.input[0].content.at(-1).image_url, image.imageUrl);
  assert.equal(requestBody.input[0].content.at(-1).detail, 'high');
  assert.equal(requests[1].input[0].content.at(-1).image_url, image.imageUrl);
  assert.match(requests[1].input[0].content[0].text, /Do not trust its confidence/);
  assert.match(requestBody.input[0].content[0].text, /photo is rotated/);
  assert.match(result.prompt, /AXIS_X_/);
  assert.ok(result.prompt.indexOf('First create') < result.prompt.indexOf('Then create WALL'));
  assert.deepEqual(events.map(event => event.phase), ['design-agent', 'design-agent-review', 'design-agent-ready']);
});

await test('invalid dimensions and missing balcony boundaries are repaired before handing a plan to Rhino', async () => {
  const wrong = floorPlanFixture();
  wrong.dimensions[0].value = 4.2;
  const review = passingVisualReview();
  review.checks.regions = 'fail';
  review.issues = ['Right balcony boundary is missing; inspect the right edge.'];
  const replies = [wrong, floorPlanFixture(), review, floorPlanFixture(), passingVisualReview()];
  const requests = [];
  const result = await prepareDesignAgent({ prompt: '按户型图绘制', designMode: 'architecture', references: [image] }, {
    config,
    request: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(replies.shift()) }] }] });
    },
  });
  assert.equal(result.agent.plan.version, 2);
  assert.equal(requests.length, 5);
  assert.match(requests[1].input[0].content[0].text, /尺寸端点距离/);
  assert.match(requests[3].input[0].content[0].text, /balcony boundary is missing/);
});

await test('persistent visual mismatch never becomes a confirmed drawing or a manual fallback', async () => {
  let calls = 0;
  await assert.rejects(prepareDesignAgent({ prompt: '按户型图绘制', designMode: 'architecture', references: [image] }, {
    config,
    request: async () => {
      const review = passingVisualReview();
      review.checks.openings = 'fail';
      review.issues = ['Entrance is on the wrong host wall'];
      const value = calls++ % 2 === 0 ? floorPlanFixture() : review;
      return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }] });
    },
  }), /wrong host wall/);
  assert.equal(calls, 6);
});

await test('non-floor-plan design agents pass the modeling prompt through without another AI request', async () => {
  let calls = 0;
  const result = await prepareDesignAgent({ prompt: 'Create a product shell', originalPrompt: 'Create a product shell', designMode: 'industrial', references: [image] }, { request: async () => { calls++; } });
  assert.equal(calls, 0);
  assert.equal(result.prompt, 'Create a product shell');
  assert.equal(result.agent.id, 'industrial-general');
});
