import test from 'node:test';
import assert from 'node:assert/strict';
import { canvasCapabilities, createCanvasService, generateCanvasContent, readCanvasConfig, understandReferences } from './canvas-ai.mjs';
import { createJob } from './server.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const image = { name: 'reference.png', kind: 'image', intent: 'form', imageUrl: `data:image/png;base64,${png}` };
const frame = { ...image, name: 'reference.webm', kind: 'video_frame', timeSeconds: 2.5 };
const environment = { LLM_BASE_URL: 'https://example.invalid/v1', LLM_API_KEY: 'test-secret', LLM_MODEL_GENERAL: 'writing-model', LLM_MODEL_GOOGLE: 'multimodal-model', IMAGE_MODEL: 'image-model' };
const reply = text => Response.json({ choices: [{ finish_reason: 'stop', message: { content: text } }] });

await test('portable model configuration selects existing image, general and multimodal models without exposing credentials', () => {
  assert.equal(readCanvasConfig('text', environment).model, 'writing-model');
  assert.equal(readCanvasConfig('image', environment).model, 'image-model');
  assert.equal(readCanvasConfig('vision', environment).model, 'multimodal-model');
  assert.equal(readCanvasConfig('video', { ...environment, VIDEO_MODEL: 'dedicated-video' }).model, 'dedicated-video');
  assert.equal(readCanvasConfig('vision', { ...environment, LLM_MODEL_VISION: 'dedicated-vision' }).model, 'dedicated-vision');
  const capabilities = canvasCapabilities(environment);
  assert.equal(capabilities.image.configured, true);
  assert.equal(JSON.stringify(capabilities).includes('test-secret'), false);
  for (const url of ['file:///tmp/key', 'https://test-secret@example.invalid/v1', 'https://example.invalid/?key=test-secret']) {
    assert.throws(() => readCanvasConfig('image', { ...environment, IMAGE_GENERATIONS_URL: url }), error => !error.message.includes('test-secret'));
  }
});

await test('image and video understanding route independently and keep frame timestamps and source names', async () => {
  const calls = [];
  const result = await understandReferences([image, frame], 'Compare these forms', { environment: { ...environment, VISION_MODEL: 'vision', VIDEO_MODEL: 'video' }, request: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, body }); return reply(`${body.model} observations`);
  } });
  assert.deepEqual(calls.map(call => call.body.model), ['vision', 'video']);
  assert.match(calls[1].body.messages[1].content[1].text, /2.5 seconds.*no audio/);
  assert.equal(calls[0].body.messages[1].content[2].image_url.url, image.imageUrl);
  assert.deepEqual(result.models, ['vision', 'video']);
});

await test('text generation receives reference observations, source text and active design preset', async () => {
  const calls = [];
  const result = await generateCanvasContent({ kind: 'text', prompt: 'Design a wearable clasp', references: [image], sourceText: 'Use recycled aluminum', designMode: 'wearable', designPreset: { units: 'cm' } }, { environment, request: async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body); return reply(body.model === 'multimodal-model' ? 'Curved shape' : 'A modular wearable clasp.');
  } });
  assert.deepEqual(calls.map(body => body.model), ['multimodal-model', 'writing-model']);
  const request = calls[1].messages[1].content[0].text;
  assert.match(request, /Wearable Design/); assert.match(request, /cm/);
  assert.match(request, /recycled aluminum/); assert.match(request, /Curved shape/);
  assert.equal(result.text, 'A modular wearable clasp.');
});

await test('image generation uses the configured Images endpoint and base64, with reference analysis before generation', async () => {
  const calls = [];
  const result = await generateCanvasContent({ kind: 'image', prompt: 'A clasp concept', references: [frame] }, { environment, request: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, body });
    return body.model === 'image-model' ? Response.json({ data: [{ b64_json: png }] }) : reply('A hinged clasp');
  } });
  assert.ok(calls[1].url.endsWith('/images/generations'));
  assert.equal(calls[1].body.response_format, 'b64_json'); assert.equal(calls[1].body.n, 1);
  assert.match(calls[1].body.prompt, /hinged clasp/);
  assert.equal(result.imageUrl, image.imageUrl);
});

await test('image generation can use the native Gemini generateContent protocol and inline image parts', async () => {
  const gemini = { ...environment, IMAGE_API_PROTOCOL: 'gemini', IMAGE_GEMINI_GENERATE_URL: 'https://example.invalid/v1beta/models/gemini-3.1-flash-image:generateContent', IMAGE_MODEL: 'gemini-3.1-flash-image', IMAGE_SIZE: '1792x1024' };
  const config = readCanvasConfig('image', gemini);
  assert.equal(config.protocol, 'gemini');
  assert.equal(config.aspectRatio, '16:9');
  const calls = [];
  const result = await generateCanvasContent({ kind: 'image', prompt: 'A clasp concept' }, { environment: gemini, request: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, body });
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Done' }, { inlineData: { mimeType: 'image/png', data: png } }] } }] });
  } });
  assert.ok(calls[0].url.endsWith(':generateContent'));
  assert.deepEqual(calls[0].body.generationConfig.responseModalities, ['TEXT', 'IMAGE']);
  assert.equal(calls[0].body.generationConfig.imageConfig.aspectRatio, '16:9');
  assert.equal(result.imageUrl, image.imageUrl);
  assert.equal(result.model, 'gemini-3.1-flash-image');
});

await test('Gemini image generation surfaces policy blocks, missing images and missing endpoint configuration', async () => {
  const gemini = { ...environment, IMAGE_API_PROTOCOL: 'gemini', IMAGE_GEMINI_GENERATE_URL: 'https://example.invalid/v1beta/models/gemini-3.1-flash-image:generateContent', IMAGE_MODEL: 'gemini-3.1-flash-image' };
  assert.throws(() => readCanvasConfig('image', { ...environment, IMAGE_API_PROTOCOL: 'gemini' }), /IMAGE_GEMINI_GENERATE_URL/);
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment: gemini, request: async () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }) }), /Blocked by model policy/);
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment: gemini, request: async () => Response.json({ candidates: [{ content: { parts: [{ text: 'No image' }] } }] }) }), /Gemini returned no image/);
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment: gemini, request: async () => Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/gif', data: png } }] } }] }) }), /Unsupported image format/);
});

await test('errors, unsupported image responses and invalid inputs fail without exposing provider response bodies', async () => {
  let requests = 0;
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment, request: async () => { requests++; return new Response('test-secret', { status: 401 }); } }), error => /HTTP 401/.test(error.message) && !error.message.includes('test-secret'));
  assert.equal(requests, 1, 'A paid image request is never retried automatically');
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment, request: async () => Response.json({ data: [{ url: 'https://untrusted.invalid/a.png' }] }) }), /b64_json/);
  await assert.rejects(generateCanvasContent({ kind: 'text', prompt: '' }, { environment }), /8000/);
  await assert.rejects(generateCanvasContent({ kind: 'understand', prompt: 'test' }, { environment }), /Select images/);
  await assert.rejects(generateCanvasContent({ kind: 'text', prompt: 'test', references: [{ ...image, imageUrl: 'https://example.invalid/a.png' }] }, { environment }), /格式/);
  await assert.rejects(generateCanvasContent({ kind: 'image', prompt: 'test' }, { environment: {} }), /IMAGE_MODEL/);
});

await test('Responses protocol can be selected explicitly for a compatible text/vision provider', async () => {
  const result = await generateCanvasContent({ kind: 'understand', prompt: 'describe', references: [image] }, { environment: { ...environment, VISION_API_PROTOCOL: 'responses' }, request: async (url, options) => {
    assert.ok(url.endsWith('/responses'));
    assert.equal(JSON.parse(options.body).input[0].content[2].type, 'input_image');
    return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: 'A pale form.' }] }] });
  } });
  assert.match(result.text, /A pale form/);
});

await test('UI reviews and revision analysis receive suite specifications and distinguish style from original content', async () => {
  const sourceText = 'UI suite: 山河入卷\nUI layout: Desktop, 1920 × 1080 px\nUI style: ink landscape';
  const references = [{ ...image, intent: 'all', name: 'Original screen' }, { ...image, intent: 'material', name: 'Style reference' }];
  const calls = [];
  const request = async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    return body.model === 'image-model' ? Response.json({ data: [{ b64_json: png }] }) : reply('The original has a left task panel.');
  };
  await generateCanvasContent({ kind: 'understand', prompt: 'Review against the suite', references, sourceText, designMode: 'interface' }, { environment, request });
  assert.match(calls[0].messages[1].content[0].text, /山河入卷/);
  assert.match(calls[0].messages[1].content[0].text, /1920 × 1080/);
  await generateCanvasContent({ kind: 'image', prompt: 'Move the task panel right', references, sourceText, designMode: 'interface' }, { environment, request });
  const analysis = calls[1].messages[1].content;
  assert.match(analysis[0].text, /purpose: material are style references only/);
  assert.match(analysis[0].text, /purpose: all are original content references/);
  assert.match(analysis[0].text, /ink landscape/);
  assert.match(analysis[1].text, /Original screen; purpose: all/);
  assert.match(analysis[3].text, /Style reference; purpose: material/);
  assert.match(calls[2].prompt, /original has a left task panel/);
});

await test('canvas requests deduplicate and cancellation cannot return a late success', async () => {
  let calls = 0, finish;
  const service = createCanvasService(async () => { calls++; return new Promise(resolve => { finish = resolve; }); });
  const input = { requestId: 'canvas-request-000001', kind: 'text', prompt: 'test' };
  const first = service.generate(input);
  assert.equal(first, service.generate(input));
  await assert.rejects(service.generate({ ...input, prompt: 'different' }), /不同内容/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(service.cancel(input.requestId).cancelled, true);
  finish({ text: 'late output' });
  await assert.rejects(first, /Stopped/); assert.equal(calls, 1);
});

await test('reference understanding is shared by modeling jobs before the geometry agent runs', async () => {
  let received;
  const job = await createJob({ prompt: 'Model this form', targets: ['rhino'], references: [image] }, {
    referenceAnalyzer: async references => { assert.equal(references[0].imageUrl, image.imageUrl); return { text: 'A curved band', models: ['vision'] }; },
    rhinoAgent: async input => { received = input; return { status: 'executed', message: 'done' }; },
  });
  assert.equal(job.status, 'executed'); assert.equal(job.referenceCount, 1);
  assert.match(received.prompt, /A curved band/); assert.deepEqual(received.references, [image]);
});
