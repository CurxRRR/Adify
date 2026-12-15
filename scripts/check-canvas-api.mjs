import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { canvasCapabilities, generateCanvasContent } from '../bridge/canvas-ai.mjs';

console.log(JSON.stringify({ capabilities: canvasCapabilities() }));
if (!process.argv.includes('--request')) {
  console.log('Use --request --reference <synthetic PNG> for a live check: text, image/video-frame understanding, and one generated image.');
} else {
  const referenceFile = process.argv[process.argv.indexOf('--reference') + 1];
  if (!process.argv.includes('--reference') || !referenceFile) throw new Error('Supply a synthetic PNG reference');
  const data = await readFile(referenceFile);
  if (data.length > 2 * 1024 * 1024) throw new Error('Reference must be at most 2 MB');
  const reference = { name: 'synthetic-wearable.png', kind: 'image', intent: 'form', imageUrl: `data:image/png;base64,${data.toString('base64')}` };
  const directory = path.resolve('outputs', `canvas-api-${Date.now()}`);
  await mkdir(directory, { recursive: true });
  const checks = [
    { kind: 'text', prompt: '用中文写一段不超过60字的可穿戴设备概念说明。', designMode: 'wearable' },
    { kind: 'understand', prompt: '用中文简要描述可见形状和颜色；如为视频帧，说明仅能依据所给帧。', references: [reference, { ...reference, name: 'synthetic-frame.png', kind: 'video_frame', timeSeconds: 0 }] },
    { kind: 'image', prompt: 'A clean industrial design concept render of a wearable wrist band, pale ceramic shell, dark soft contact band, small lime yellow adjustable clasp, graphite studio background, one object, no text.' },
  ];
  const report = [];
  for (const [index, input] of checks.entries()) {
    const started = Date.now();
    try {
      const result = await generateCanvasContent(input);
      const file = result.imageUrl ? `generated-image.${result.imageUrl.startsWith('data:image/jpeg') ? 'jpg' : result.imageUrl.startsWith('data:image/webp') ? 'webp' : 'png'}` : `result-${index}.txt`;
      await writeFile(path.join(directory, file), result.imageUrl ? Buffer.from(result.imageUrl.split(',')[1], 'base64') : result.text);
      const record = { kind: input.kind, passed: true, model: result.model, elapsedMs: Date.now() - started, file };
      report.push(record); console.log(JSON.stringify(record));
    } catch (error) {
      const record = { kind: input.kind, passed: false, elapsedMs: Date.now() - started, message: error.message };
      report.push(record); console.log(JSON.stringify(record)); process.exitCode = 1;
    }
  }
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output: directory }));
}
