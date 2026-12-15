/* global Vision */
// Classic worker: MediaPipe's WASM loader uses importScripts internally.
let recognizer;
self.onmessage = async event => {
  const { type, base, frame, timestamp } = event.data;
  try {
    if (type === 'init') {
      importScripts(`${base}vision_bundle.js`);
      const files = await Vision.FilesetResolver.forVisionTasks(`${base}wasm`);
      recognizer = await Vision.GestureRecognizer.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${base}gesture_recognizer.task`, delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 1,
        minHandDetectionConfidence: 0.6, minTrackingConfidence: 0.6,
      });
      self.postMessage({ type: 'ready' });
    } else if (type === 'frame' && recognizer) {
      const result = recognizer.recognizeForVideo(frame, timestamp);
      const category = result.gestures[0]?.[0];
      const landmarks = result.landmarks[0];
      self.postMessage({ type: 'result', landmarks, sample: category && landmarks ? {
        name: category.categoryName, score: category.score, x: landmarks[9].x, y: landmarks[9].y,
      } : undefined });
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  } finally { frame?.close(); }
};
